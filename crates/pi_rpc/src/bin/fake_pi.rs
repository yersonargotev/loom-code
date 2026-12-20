//! A stand-in for `pi --mode rpc` that plays a scripted run of each skill, so
//! Loom can be tried, tested and screenshotted without a model or API key.
//!
//! It speaks the same records as Pi with Loom's extension loaded: text
//! deltas, tool events, `loom_ask` as a `select` UI request, and
//! `loom_phase_done` as a tool call.
//!
//! Run Loom with `LOOM_PI=fake-pi loom <folder>`.

use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread::sleep;
use std::time::Duration;

use serde_json::{Value, json};

static IDS: AtomicU64 = AtomicU64::new(1);

fn emit(v: Value) {
    let mut out = std::io::stdout().lock();
    serde_json::to_writer(&mut out, &v).unwrap();
    out.write_all(b"\n").unwrap();
    out.flush().unwrap();
}

fn delay() -> Duration {
    let ms = std::env::var("FAKE_PI_DELAY_MS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(25);
    Duration::from_millis(ms)
}

struct Session<'a> {
    lines: &'a mut dyn Iterator<Item = String>,
}

impl Session<'_> {
    fn say(&mut self, text: &str) {
        emit(json!({"type": "message_start", "message": {"role": "assistant", "content": []}}));
        for word in text.split_inclusive(' ') {
            emit(
                json!({"type": "message_update", "assistantMessageEvent": {"type": "text_delta", "contentIndex": 0, "delta": word}}),
            );
            sleep(delay());
        }
        emit(
            json!({"type": "message_end", "message": {"role": "assistant", "content": [{"type": "text", "text": text}]}}),
        );
    }

    fn tool(&mut self, name: &str, args: Value, output: &str) {
        let id = format!("call-{}", IDS.fetch_add(1, Ordering::Relaxed));
        emit(
            json!({"type": "tool_execution_start", "toolCallId": id, "toolName": name, "args": args}),
        );
        sleep(delay() * 4);
        emit(
            json!({"type": "tool_execution_end", "toolCallId": id, "toolName": name,
            "result": {"content": [{"type": "text", "text": output}], "details": {}}, "isError": false, "durationMs": 40}),
        );
    }

    /// `loom_ask`: a select request; blocks until Loom answers it.
    fn ask(&mut self, question: &str, options: &[&str], recommended: usize) -> String {
        let id = format!("call-{}", IDS.fetch_add(1, Ordering::Relaxed));
        let opts: Vec<Value> = options.iter().map(|o| json!({"label": o})).collect();
        emit(
            json!({"type": "tool_execution_start", "toolCallId": id, "toolName": "loom_ask",
            "args": {"question": question, "options": opts, "recommended": recommended}}),
        );
        let mut labels: Vec<String> = options
            .iter()
            .enumerate()
            .map(|(i, o)| {
                if i == recommended {
                    format!("★ {o}")
                } else {
                    o.to_string()
                }
            })
            .collect();
        labels.push("✎ Otra respuesta".into());
        let ui = format!("ui-{}", IDS.fetch_add(1, Ordering::Relaxed));
        emit(
            json!({"type": "extension_ui_request", "id": ui, "method": "select", "title": question, "options": labels}),
        );
        let mut answer = self.wait_ui(&ui).unwrap_or_default();
        if answer == "✎ Otra respuesta" {
            let ui2 = format!("ui-{}", IDS.fetch_add(1, Ordering::Relaxed));
            emit(
                json!({"type": "extension_ui_request", "id": ui2, "method": "input", "title": question, "placeholder": "Tu respuesta"}),
            );
            answer = self.wait_ui(&ui2).unwrap_or_default();
        }
        let answer = answer.trim_start_matches("★ ").to_string();
        emit(
            json!({"type": "tool_execution_end", "toolCallId": id, "toolName": "loom_ask",
            "result": {"content": [{"type": "text", "text": format!("The user answered: {answer}")}], "details": {}}, "isError": false}),
        );
        answer
    }

    fn wait_ui(&mut self, ui: &str) -> Option<String> {
        for line in &mut *self.lines {
            let Ok(v) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            match v.get("type").and_then(Value::as_str) {
                Some("extension_ui_response")
                    if v.get("id").and_then(Value::as_str) == Some(ui) =>
                {
                    if v.get("cancelled").and_then(Value::as_bool) == Some(true) {
                        return None;
                    }
                    return v.get("value").and_then(Value::as_str).map(str::to_string);
                }
                Some("abort") => {
                    respond(&v, json!({}));
                    return None;
                }
                Some(_) => respond(&v, json!({})),
                None => {}
            }
        }
        None
    }

    fn phase_done(&mut self, args: Value) {
        self.tool("loom_phase_done", args, "Recorded. End your turn now.");
    }
}

fn respond(cmd: &Value, data: Value) {
    let mut r = json!({"type": "response", "command": cmd.get("type").cloned().unwrap_or(Value::Null), "success": true, "data": data});
    if let Some(id) = cmd.get("id") {
        r["id"] = id.clone();
    }
    emit(r);
}

fn run_prompt(s: &mut Session, message: &str) {
    emit(json!({"type": "agent_start"}));
    emit(json!({"type": "turn_start"}));
    emit(json!({"type": "message_start", "message": {"role": "user", "content": message}}));
    emit(json!({"type": "message_end", "message": {"role": "user", "content": message}}));

    let (skill, arg) = match message.strip_prefix("/skill:") {
        Some(rest) => {
            let first = rest.lines().next().unwrap_or("");
            let (name, arg) = first.split_once(' ').unwrap_or((first, ""));
            (name.to_string(), arg.to_string())
        }
        None => (String::new(), message.to_string()),
    };

    match skill.as_str() {
        "start" => {
            s.say("Revisé el terreno: falta crear el repositorio y configurar las skills. Lo arreglamos sobre la marcha.");
            let a = s.ask(
                "¿Ya sabes más o menos qué quieres construir, o prefieres descubrirlo primero?",
                &[
                    "Ya lo sé: entrevístame (grill-with-docs)",
                    "Quiero descubrirlo: hagamos un mapa (wayfinder)",
                ],
                0,
            );
            let next = if a.contains("wayfinder") {
                "wayfinder"
            } else {
                "grill-with-docs"
            };
            s.phase_done(json!({"phase": "start", "summary": format!("Empezamos con {next}"), "next": next, "next_argument": arg, "user_agreed": true}));
            s.say("Listo, arranco.");
        }
        "grill-with-docs" => {
            s.say("Antes de escribir código te entrevisto. Una pregunta a la vez.");
            s.ask(
                "¿Quién usa la app en el día a día?",
                &["Quien atiende el mostrador", "El dueño", "Los clientes"],
                0,
            );
            s.ask(
                "¿Cuándo se considera entregado un pedido?",
                &["Cuando el cliente lo recoge y paga", "Cuando está lavado"],
                0,
            );
            s.tool("write", json!({"path": "GLOSSARY.md"}), "Wrote GLOSSARY.md");
            s.say("Quedó claro: pedidos con estados recibido → lavando → listo → entregado. Anoté los términos en GLOSSARY.md.");
            s.phase_done(json!({"phase": "grill-with-docs", "summary": "Pedidos con 4 estados; entrega = recoge y paga", "next": "prototype", "alternatives": ["to-spec"]}));
        }
        "wayfinder" => {
            s.say("Dibujo el mapa de decisiones.");
            s.tool(
                "bash",
                json!({"command": "gh issue create --label wayfinder:map"}),
                "#1",
            );
            s.phase_done(json!({"phase": "wayfinder", "summary": "Mapa con 3 decisiones", "next": "wayfinder", "alternatives": ["to-spec"]}));
        }
        "prototype" => {
            s.say("Construí tres variantes desechables de la pantalla de pedidos: tablero, lista y mostrador.");
            s.tool(
                "bash",
                json!({"command": "npm run dev"}),
                "ready on http://localhost:5173",
            );
            s.ask(
                "¿Cuál variante te gusta más?",
                &["A: tablero", "B: lista", "C: mostrador"],
                0,
            );
            s.phase_done(json!({"phase": "prototype", "summary": "Tablero, con el botón grande de la variante C", "next": "to-spec"}));
        }
        "to-spec" => {
            s.tool(
                "bash",
                json!({"command": "gh issue create --title 'Spec: pantalla de pedidos'"}),
                "#1",
            );
            s.say("Publiqué la spec como el issue #1.");
            s.phase_done(json!({"phase": "to-spec", "summary": "Spec publicada: #1", "next": "to-tickets", "next_argument": "#1"}));
        }
        "to-tickets" => {
            s.tool(
                "bash",
                json!({"command": "gh issue create (x3)"}),
                "#2 #3 #4",
            );
            s.say("Partí la spec en tres tickets.");
            s.phase_done(json!({"phase": "to-tickets", "summary": "3 tickets: #2, #3, #4", "next": "implement", "next_argument": "#2",
                "tickets": [
                    {"id": "#2", "title": "Modelo de pedidos"},
                    {"id": "#3", "title": "Tablero de pedidos", "blocked_by": ["#2"]},
                    {"id": "#4", "title": "Entregar y cobrar", "blocked_by": ["#3"]}
                ]}));
        }
        "implement" => {
            s.say(&format!("Implemento {arg} con pruebas primero."));
            s.tool("bash", json!({"command": "npm test"}), "1 failing");
            s.tool("edit", json!({"path": "src/pedidos.ts"}), "ok");
            s.tool("bash", json!({"command": "npm test"}), "all passing");
            s.tool(
                "loom_subagents",
                json!({"tasks": [{"name": "standards"}, {"name": "spec"}]}),
                "## standards\n\nOK\n\n## spec\n\nOK",
            );
            s.phase_done(json!({"phase": "implement", "summary": format!("{arg} listo y revisado"), "ticket_done": arg}));
        }
        "retro" => {
            s.say("Repasamos la sesión y anoté qué cambiar la próxima vez.");
            s.phase_done(json!({"phase": "retro", "summary": "Retro escrita"}));
        }
        "" => s.say(&format!("Entendido: {arg}")),
        other => {
            s.say(&format!("Sigo la skill {other}."));
            s.phase_done(json!({"phase": other, "summary": format!("{other} listo")}));
        }
    }
    emit(json!({"type": "agent_end", "messages": [], "willRetry": false}));
    emit(json!({"type": "agent_settled", "aborted": false}));
}

fn main() {
    let stdin = std::io::stdin();
    let mut lines = stdin.lock().lines().map_while(Result::ok);
    while let Some(line) = lines.next() {
        let Ok(cmd) = serde_json::from_str::<Value>(&line) else {
            emit(
                json!({"type": "response", "command": "parse", "success": false, "error": "Failed to parse command"}),
            );
            continue;
        };
        match cmd.get("type").and_then(Value::as_str).unwrap_or("") {
            "prompt" => {
                respond(&cmd, json!({"disposition": "started"}));
                let message = cmd
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let mut s = Session { lines: &mut lines };
                run_prompt(&mut s, &message);
            }
            "get_state" => respond(
                &cmd,
                json!({"isStreaming": false, "model": {"id": "fake-pi", "provider": "loom"}, "sessionId": "fake"}),
            ),
            "new_session" => respond(&cmd, json!({"cancelled": false})),
            _ => respond(&cmd, json!({})),
        }
    }
}
