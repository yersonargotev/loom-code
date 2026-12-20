//! Typed view of the records Pi writes on stdout. Loom only needs part of
//! the protocol; anything else stays available as raw JSON.

use serde_json::Value;

#[derive(Debug, Clone, PartialEq)]
pub enum Incoming {
    Response {
        id: Option<String>,
        command: String,
        success: bool,
        data: Value,
        error: Option<String>,
    },
    Event(Event),
    Ui(UiRequest),
    /// A line on stderr: diagnostics, never protocol.
    Stderr(String),
    /// A stdout line that is not JSON.
    Garbage(String),
    Exited(Option<i32>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    User,
    Assistant,
    ToolResult,
    Other,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    AgentStart,
    AgentEnd,
    /// Pi will not continue on its own.
    AgentSettled {
        aborted: bool,
    },
    MessageStart {
        role: Role,
    },
    TextDelta {
        delta: String,
    },
    ThinkingDelta {
        delta: String,
    },
    /// The authoritative final message. `text` joins its text blocks.
    MessageEnd {
        role: Role,
        text: String,
        error: Option<String>,
    },
    ToolStart {
        id: String,
        name: String,
        args: Value,
    },
    ToolEnd {
        id: String,
        name: String,
        is_error: bool,
        output: String,
    },
    AutoRetry {
        attempt: u64,
        max: u64,
        error: String,
    },
    Compaction {
        started: bool,
    },
    Other(Value),
}

#[derive(Debug, Clone, PartialEq)]
pub struct UiRequest {
    pub id: String,
    pub method: UiMethod,
}

#[derive(Debug, Clone, PartialEq)]
pub enum UiMethod {
    Select {
        title: String,
        options: Vec<String>,
    },
    Confirm {
        title: String,
        message: String,
    },
    Input {
        title: String,
        placeholder: String,
    },
    Editor {
        title: String,
        prefill: String,
    },
    Notify {
        message: String,
        kind: String,
    },
    SetStatus {
        key: String,
        text: Option<String>,
    },
    /// `setWidget`, `setTitle`, `set_editor_text` and future methods.
    Other {
        method: String,
        raw: Value,
    },
}

impl UiMethod {
    /// Dialogs block the extension until Loom answers.
    pub fn is_dialog(&self) -> bool {
        matches!(
            self,
            UiMethod::Select { .. }
                | UiMethod::Confirm { .. }
                | UiMethod::Input { .. }
                | UiMethod::Editor { .. }
        )
    }
}

fn s(v: &Value, key: &str) -> String {
    v.get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string()
}

fn role(v: &Value) -> Role {
    match v.get("role").and_then(Value::as_str) {
        Some("user") => Role::User,
        Some("assistant") => Role::Assistant,
        Some("toolResult") => Role::ToolResult,
        _ => Role::Other,
    }
}

/// Join the text blocks of a message's `content`, which is a string for user
/// messages and an array of blocks otherwise.
pub fn content_text(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(blocks) => blocks
            .iter()
            .filter(|b| b.get("type").and_then(Value::as_str) == Some("text"))
            .filter_map(|b| b.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join(""),
        _ => String::new(),
    }
}

pub fn parse_record(line: &str) -> Incoming {
    let Ok(v) = serde_json::from_str::<Value>(line) else {
        return Incoming::Garbage(line.to_string());
    };
    let ty = v
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    match ty.as_str() {
        "response" => Incoming::Response {
            id: v.get("id").and_then(Value::as_str).map(str::to_string),
            command: s(&v, "command"),
            success: v.get("success").and_then(Value::as_bool).unwrap_or(false),
            data: v.get("data").cloned().unwrap_or(Value::Null),
            error: v.get("error").and_then(Value::as_str).map(str::to_string),
        },
        "extension_ui_request" => Incoming::Ui(parse_ui(&v)),
        _ => Incoming::Event(parse_event(&ty, v)),
    }
}

fn parse_ui(v: &Value) -> UiRequest {
    let method = s(v, "method");
    let m = match method.as_str() {
        "select" => UiMethod::Select {
            title: s(v, "title"),
            options: v
                .get("options")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|o| o.as_str().map(str::to_string))
                        .collect()
                })
                .unwrap_or_default(),
        },
        "confirm" => UiMethod::Confirm {
            title: s(v, "title"),
            message: s(v, "message"),
        },
        "input" => UiMethod::Input {
            title: s(v, "title"),
            placeholder: s(v, "placeholder"),
        },
        "editor" => UiMethod::Editor {
            title: s(v, "title"),
            prefill: s(v, "prefill"),
        },
        "notify" => UiMethod::Notify {
            message: s(v, "message"),
            kind: v
                .get("notifyType")
                .and_then(Value::as_str)
                .unwrap_or("info")
                .to_string(),
        },
        "setStatus" => UiMethod::SetStatus {
            key: s(v, "statusKey"),
            text: v
                .get("statusText")
                .and_then(Value::as_str)
                .map(str::to_string),
        },
        _ => UiMethod::Other {
            method: method.clone(),
            raw: v.clone(),
        },
    };
    UiRequest {
        id: s(v, "id"),
        method: m,
    }
}

fn parse_event(ty: &str, v: Value) -> Event {
    match ty {
        "agent_start" => Event::AgentStart,
        "agent_end" => Event::AgentEnd,
        "agent_settled" => Event::AgentSettled {
            aborted: v.get("aborted").and_then(Value::as_bool).unwrap_or(false),
        },
        "message_start" => Event::MessageStart {
            role: v.get("message").map(role).unwrap_or(Role::Other),
        },
        "message_update" => {
            let e = v
                .get("assistantMessageEvent")
                .cloned()
                .unwrap_or(Value::Null);
            match e.get("type").and_then(Value::as_str) {
                Some("text_delta") => Event::TextDelta {
                    delta: s(&e, "delta"),
                },
                Some("thinking_delta") => Event::ThinkingDelta {
                    delta: s(&e, "delta"),
                },
                _ => Event::Other(v),
            }
        }
        "message_end" => {
            let m = v.get("message").cloned().unwrap_or(Value::Null);
            Event::MessageEnd {
                role: role(&m),
                text: m.get("content").map(content_text).unwrap_or_default(),
                error: m
                    .get("errorMessage")
                    .and_then(Value::as_str)
                    .map(str::to_string),
            }
        }
        "tool_execution_start" => Event::ToolStart {
            id: s(&v, "toolCallId"),
            name: s(&v, "toolName"),
            args: v.get("args").cloned().unwrap_or(Value::Null),
        },
        "tool_execution_end" => Event::ToolEnd {
            id: s(&v, "toolCallId"),
            name: s(&v, "toolName"),
            is_error: v.get("isError").and_then(Value::as_bool).unwrap_or(false),
            output: v
                .get("result")
                .and_then(|r| r.get("content"))
                .map(content_text)
                .unwrap_or_default(),
        },
        "auto_retry_start" => Event::AutoRetry {
            attempt: v.get("attempt").and_then(Value::as_u64).unwrap_or(0),
            max: v.get("maxAttempts").and_then(Value::as_u64).unwrap_or(0),
            error: s(&v, "errorMessage"),
        },
        "compaction_start" => Event::Compaction { started: true },
        "compaction_end" => Event::Compaction { started: false },
        _ => Event::Other(v),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_documented_records() {
        assert!(matches!(
            parse_record(r#"{"id":"r1","type":"response","command":"prompt","success":true,"data":{"disposition":"started"}}"#),
            Incoming::Response { success: true, ref command, .. } if command == "prompt"
        ));
        assert_eq!(
            parse_record(
                r#"{"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"Hola"}}"#
            ),
            Incoming::Event(Event::TextDelta {
                delta: "Hola".into()
            })
        );
        assert_eq!(
            parse_record(
                r#"{"type":"message_end","message":{"role":"assistant","content":[{"type":"thinking","thinking":"x"},{"type":"text","text":"Listo"}]}}"#
            ),
            Incoming::Event(Event::MessageEnd {
                role: Role::Assistant,
                text: "Listo".into(),
                error: None
            })
        );
        assert_eq!(
            parse_record(r#"{"type":"message_end","message":{"role":"user","content":"hola"}}"#),
            Incoming::Event(Event::MessageEnd {
                role: Role::User,
                text: "hola".into(),
                error: None
            })
        );
        assert_eq!(
            parse_record(r#"{"type":"agent_settled","aborted":false}"#),
            Incoming::Event(Event::AgentSettled { aborted: false })
        );
        match parse_record(
            r#"{"type":"tool_execution_end","toolCallId":"c1","toolName":"bash","result":{"content":[{"type":"text","text":"ok"}],"details":{}},"isError":false}"#,
        ) {
            Incoming::Event(Event::ToolEnd {
                name,
                output,
                is_error,
                ..
            }) => {
                assert_eq!(
                    (name.as_str(), output.as_str(), is_error),
                    ("bash", "ok", false)
                )
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn parses_ui_requests() {
        let r = parse_record(
            r#"{"type":"extension_ui_request","id":"u1","method":"select","title":"¿Qué?","options":["A","B"],"timeout":1000}"#,
        );
        let Incoming::Ui(req) = r else { panic!() };
        assert_eq!(req.id, "u1");
        assert!(req.method.is_dialog());
        assert_eq!(
            req.method,
            UiMethod::Select {
                title: "¿Qué?".into(),
                options: vec!["A".into(), "B".into()]
            }
        );
        let Incoming::Ui(n) = parse_record(
            r#"{"type":"extension_ui_request","id":"u2","method":"notify","message":"hi"}"#,
        ) else {
            panic!()
        };
        assert!(!n.method.is_dialog());
    }

    #[test]
    fn garbage_is_kept() {
        assert_eq!(
            parse_record("not json"),
            Incoming::Garbage("not json".into())
        );
    }
}
