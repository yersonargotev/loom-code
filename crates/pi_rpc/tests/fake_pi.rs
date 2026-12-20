//! Drive `fake-pi` through the client: prompt, answer a card, see phase_done.

use pi_rpc::{Event, Incoming, Pi, PiConfig, UiMethod};

#[test]
fn start_skill_asks_and_reports_phase_done() {
    unsafe { std::env::set_var("FAKE_PI_DELAY_MS", "0") };
    let config = PiConfig {
        program: env!("CARGO_BIN_EXE_fake-pi").into(),
        args: vec![],
        cwd: std::env::temp_dir(),
    };
    let (pi, rx) = Pi::spawn(&config).unwrap();
    let id = pi
        .prompt("/skill:start quiero una app de lavandería", false)
        .unwrap();

    let mut accepted = false;
    let mut asked = false;
    let mut phase_done = None;
    let mut text = String::new();
    loop {
        match rx.recv_blocking().unwrap() {
            Incoming::Response {
                id: Some(rid),
                success,
                ..
            } if rid == id => accepted = success,
            Incoming::Ui(req) => {
                let UiMethod::Select { options, .. } = &req.method else {
                    panic!("{req:?}")
                };
                assert!(options[0].starts_with("★ "));
                pi.ui_value(&req.id, &options[0]).unwrap();
                asked = true;
            }
            Incoming::Event(Event::TextDelta { delta }) => text.push_str(&delta),
            Incoming::Event(Event::ToolStart { name, args, .. }) if name == "loom_phase_done" => {
                phase_done = Some(args)
            }
            Incoming::Event(Event::AgentSettled { .. }) => break,
            _ => {}
        }
    }
    assert!(accepted && asked);
    assert!(text.contains("terreno"));
    let done: flow::PhaseDone = serde_json::from_value(phase_done.unwrap()).unwrap();
    assert_eq!(done.next.as_deref(), Some("grill-with-docs"));
    assert!(done.user_agreed);
    pi.shutdown();
}
