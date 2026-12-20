//! A client for Pi's RPC mode (`pi --mode rpc`): JSONL commands on stdin,
//! responses, session events and extension UI requests on stdout.
//!
//! Protocol: <https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md>

use std::io::{BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use serde_json::{Value, json};

pub mod record;

pub use record::{Event, Incoming, Role, UiMethod, UiRequest, parse_record};

/// How to start Pi.
#[derive(Debug, Clone)]
pub struct PiConfig {
    /// The `pi` executable, or a stand-in such as `fake-pi`.
    pub program: PathBuf,
    /// Arguments after `--mode rpc`.
    pub args: Vec<String>,
    pub cwd: PathBuf,
}

/// A running Pi process.
pub struct Pi {
    child: Mutex<Child>,
    stdin: Mutex<Option<ChildStdin>>,
    next_id: AtomicU64,
}

impl Pi {
    /// Start Pi. Everything it says arrives on the returned channel, which
    /// closes after [`Incoming::Exited`].
    pub fn spawn(
        config: &PiConfig,
    ) -> anyhow::Result<(Arc<Pi>, async_channel::Receiver<Incoming>)> {
        let mut child = Command::new(&config.program)
            .arg("--mode")
            .arg("rpc")
            .args(&config.args)
            .current_dir(&config.cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| anyhow::anyhow!("no pude iniciar {}: {e}", config.program.display()))?;
        let stdout = child.stdout.take().expect("piped stdout");
        let stderr = child.stderr.take().expect("piped stderr");
        let stdin = child.stdin.take();
        let (tx, rx) = async_channel::unbounded();

        let pi = Arc::new(Pi {
            child: Mutex::new(child),
            stdin: Mutex::new(stdin),
            next_id: AtomicU64::new(1),
        });

        let err_tx = tx.clone();
        thread::spawn(move || {
            let mut buf = String::new();
            let mut reader = BufReader::new(stderr);
            let _ = reader.read_to_string(&mut buf).map(|_| ());
            for line in buf.lines().filter(|l| !l.trim().is_empty()) {
                let _ = err_tx.send_blocking(Incoming::Stderr(line.to_string()));
            }
        });

        let out_pi = pi.clone();
        thread::spawn(move || {
            read_jsonl(stdout, |line| {
                let incoming = parse_record(line);
                tx.send_blocking(incoming).is_ok()
            });
            let code = out_pi
                .child
                .lock()
                .ok()
                .and_then(|mut c| c.wait().ok())
                .and_then(|s| s.code());
            let _ = tx.send_blocking(Incoming::Exited(code));
        });

        Ok((pi, rx))
    }

    fn id(&self) -> String {
        format!("loom-{}", self.next_id.fetch_add(1, Ordering::Relaxed))
    }

    /// Write one command. Returns its id.
    pub fn send(&self, mut command: Value) -> anyhow::Result<String> {
        let id = match command.get("id").and_then(Value::as_str) {
            Some(id) => id.to_string(),
            None => {
                let id = self.id();
                command["id"] = json!(id);
                id
            }
        };
        self.write(&command)?;
        Ok(id)
    }

    fn write(&self, record: &Value) -> anyhow::Result<()> {
        let mut guard = self.stdin.lock().unwrap();
        let stdin = guard
            .as_mut()
            .ok_or_else(|| anyhow::anyhow!("Pi ya se cerró"))?;
        let mut line = serde_json::to_vec(record)?;
        line.push(b'\n');
        stdin.write_all(&line)?;
        stdin.flush()?;
        Ok(())
    }

    /// Send a prompt. While Pi is streaming, `steer` queues it for the next turn.
    pub fn prompt(&self, message: &str, streaming: bool) -> anyhow::Result<String> {
        let mut cmd = json!({"type": "prompt", "message": message});
        if streaming {
            cmd["streamingBehavior"] = json!("steer");
        }
        self.send(cmd)
    }

    pub fn abort(&self) -> anyhow::Result<String> {
        self.send(json!({"type": "abort"}))
    }

    pub fn new_session(&self) -> anyhow::Result<String> {
        self.send(json!({"type": "new_session"}))
    }

    pub fn get_state(&self) -> anyhow::Result<String> {
        self.send(json!({"type": "get_state"}))
    }

    pub fn set_session_name(&self, name: &str) -> anyhow::Result<String> {
        self.send(json!({"type": "set_session_name", "name": name}))
    }

    /// Answer a `select`, `input` or `editor` request.
    pub fn ui_value(&self, request_id: &str, value: &str) -> anyhow::Result<()> {
        self.write(&json!({"type": "extension_ui_response", "id": request_id, "value": value}))
    }

    /// Answer a `confirm` request.
    pub fn ui_confirm(&self, request_id: &str, confirmed: bool) -> anyhow::Result<()> {
        self.write(
            &json!({"type": "extension_ui_response", "id": request_id, "confirmed": confirmed}),
        )
    }

    pub fn ui_cancel(&self, request_id: &str) -> anyhow::Result<()> {
        self.write(&json!({"type": "extension_ui_response", "id": request_id, "cancelled": true}))
    }

    /// Close stdin so Pi shuts down in order; kill it if it is still there.
    pub fn shutdown(&self) {
        self.stdin.lock().unwrap().take();
        if let Ok(mut child) = self.child.lock() {
            for _ in 0..20 {
                if matches!(child.try_wait(), Ok(Some(_))) {
                    return;
                }
                thread::sleep(std::time::Duration::from_millis(100));
            }
            let _ = child.kill();
        }
    }
}

/// Split a byte stream on LF only (Pi's framing rule: U+2028 and U+2029 are
/// valid inside JSON strings), strip an optional CR, skip blank lines.
pub fn read_jsonl(mut reader: impl Read, mut on_line: impl FnMut(&str) -> bool) {
    let mut pending: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        let n = match reader.read(&mut chunk) {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        pending.extend_from_slice(&chunk[..n]);
        while let Some(pos) = pending.iter().position(|b| *b == b'\n') {
            let mut line: Vec<u8> = pending.drain(..=pos).collect();
            line.pop();
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            let text = String::from_utf8_lossy(&line);
            if !text.trim().is_empty() && !on_line(&text) {
                return;
            }
        }
    }
    let text = String::from_utf8_lossy(&pending);
    if !text.trim().is_empty() {
        on_line(&text);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_only_on_lf() {
        let input = "{\"a\":\"x\u{2028}y\"}\r\n\n{\"b\":1}\n{\"c\":2}";
        let mut lines = Vec::new();
        read_jsonl(input.as_bytes(), |l| {
            lines.push(l.to_string());
            true
        });
        assert_eq!(
            lines,
            vec!["{\"a\":\"x\u{2028}y\"}", "{\"b\":1}", "{\"c\":2}"]
        );
    }
}
