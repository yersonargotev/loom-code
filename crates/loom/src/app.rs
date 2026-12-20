//! Loom's window: the road on the left, the chat in the middle, cards for
//! questions and next steps above the input.

use std::path::PathBuf;
use std::sync::Arc;

use flow::{FlowState, Ground, Offer, Phase, PhaseDone, StepStatus};
use gpui::{
    AnyElement, App, ClickEvent, Context, Entity, FocusHandle, Focusable, Hsla, IntoElement,
    PathPromptOptions, ScrollHandle, SharedString, Window, div, prelude::*, px, rgb,
};
use pi_rpc::{Event, Incoming, Pi, Role, UiMethod, UiRequest};

use crate::setup;
use crate::text_input::{Submitted, TextInput};

// Colors.
const BG: u32 = 0x16181d;
const PANEL: u32 = 0x1d2027;
const CARD: u32 = 0x242833;
const BORDER: u32 = 0x2f3440;
const TEXT: u32 = 0xe6e8ee;
const MUTED: u32 = 0x8b93a7;
const ACCENT: u32 = 0x7aa2f7;
const GREEN: u32 = 0x9ece6a;
const YELLOW: u32 = 0xe0af68;
const RED: u32 = 0xf7768e;

const PLACEHOLDER: &str = "Cuéntame qué quieres construir o arreglar…";
const OTHER: &str = "✎ Otra respuesta";
const RECOMMENDED: &str = "★ ";

#[derive(Clone, Debug)]
enum Item {
    User(String),
    Assistant(String),
    Tool {
        id: String,
        label: String,
        state: ToolState,
    },
    Phase {
        title: String,
        explain: String,
    },
    Note(String),
    Error(String),
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum ToolState {
    Running,
    Ok,
    Failed,
}

#[derive(Clone, Debug, PartialEq)]
enum PiStatus {
    Starting,
    Idle,
    Working,
    Stopped(String),
}

pub struct LoomApp {
    project: PathBuf,
    extension: PathBuf,
    ground: Ground,
    flow: FlowState,
    pi: Option<Arc<Pi>>,
    status: PiStatus,
    transcript: Vec<Item>,
    /// The assistant message being streamed, as an index into `transcript`.
    streaming: Option<usize>,
    dialog: Option<UiRequest>,
    input: Entity<TextInput>,
    scroll: ScrollHandle,
    installing: bool,
    focus: FocusHandle,
    _tasks: Vec<gpui::Task<()>>,
}

impl LoomApp {
    pub fn new(
        project: PathBuf,
        extension: PathBuf,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let input = cx.new(|cx| TextInput::new(PLACEHOLDER, cx));
        cx.subscribe_in(
            &input,
            window,
            |this: &mut Self, _, ev: &Submitted, window, cx| {
                this.submit(ev.0.clone(), window, cx);
            },
        )
        .detach();
        window.focus(&input.focus_handle(cx), cx);
        let mut app = LoomApp {
            ground: flow::ground::survey(&project),
            flow: FlowState::load(&project),
            project,
            extension,
            pi: None,
            status: PiStatus::Starting,
            transcript: Vec::new(),
            streaming: None,
            dialog: None,
            input,
            scroll: ScrollHandle::new(),
            installing: false,
            focus: cx.focus_handle(),
            _tasks: Vec::new(),
        };
        app.welcome();
        app.start_pi(cx);
        app
    }

    fn welcome(&mut self) {
        let text = if self.flow.on_ramp.is_some() {
            "Retomamos donde quedaste. El camino está a la izquierda.".to_string()
        } else {
            "Hola. Soy Loom: te llevo por el flujo de las skills de Matt Pocock, desde la idea hasta el código revisado. \
             Cuéntame qué quieres construir o arreglar y empiezo por revisar el terreno."
                .to_string()
        };
        self.transcript.push(Item::Note(text));
    }

    // ---------------------------------------------------------------- Pi

    fn start_pi(&mut self, cx: &mut Context<Self>) {
        if let Some(pi) = self.pi.take() {
            std::thread::spawn(move || pi.shutdown());
        }
        self.status = PiStatus::Starting;
        let config = setup::pi_config(&self.project, &self.extension);
        match Pi::spawn(&config) {
            Ok((pi, rx)) => {
                let _ = pi.get_state();
                self.pi = Some(pi);
                let task = cx.spawn(async move |this, cx| {
                    while let Ok(msg) = rx.recv().await {
                        if this.update(cx, |app, cx| app.handle(msg, cx)).is_err() {
                            break;
                        }
                    }
                });
                self._tasks.push(task);
            }
            Err(e) => {
                self.status = PiStatus::Stopped(e.to_string());
                self.transcript.push(Item::Error(format!(
                    "No pude iniciar Pi: {e}. Instálalo con `npm i -g @earendil-works/pi-coding-agent` y configura un modelo con `pi` una vez."
                )));
            }
        }
        cx.notify();
    }

    fn handle(&mut self, msg: Incoming, cx: &mut Context<Self>) {
        match msg {
            Incoming::Response {
                command,
                success,
                error,
                ..
            } => {
                if command == "get_state" && success && self.status == PiStatus::Starting {
                    self.status = PiStatus::Idle;
                }
                if !success {
                    self.transcript.push(Item::Error(format!(
                        "Pi rechazó `{command}`: {}",
                        error.unwrap_or_default()
                    )));
                }
            }
            Incoming::Event(ev) => self.handle_event(ev, cx),
            Incoming::Ui(req) => self.handle_ui(req, cx),
            Incoming::Stderr(line) => {
                if line.to_lowercase().contains("error") {
                    self.transcript.push(Item::Error(line));
                }
            }
            Incoming::Garbage(_) => {}
            Incoming::Exited(code) => {
                self.pi = None;
                self.dialog = None;
                self.status = PiStatus::Stopped(format!(
                    "Pi se cerró (código {})",
                    code.map_or("?".into(), |c| c.to_string())
                ));
                self.transcript.push(Item::Error(
                    "Pi se cerró. Usa «Reiniciar Pi» arriba para seguir donde quedó el camino."
                        .into(),
                ));
            }
        }
        self.scroll.scroll_to_bottom();
        cx.notify();
    }

    fn handle_event(&mut self, ev: Event, cx: &mut Context<Self>) {
        match ev {
            Event::AgentStart => self.status = PiStatus::Working,
            Event::MessageStart {
                role: Role::Assistant,
            } => {
                self.transcript.push(Item::Assistant(String::new()));
                self.streaming = Some(self.transcript.len() - 1);
            }
            Event::TextDelta { delta } => {
                if let Some(Item::Assistant(text)) =
                    self.streaming.and_then(|i| self.transcript.get_mut(i))
                {
                    text.push_str(&delta);
                }
            }
            Event::MessageEnd {
                role: Role::Assistant,
                text,
                error,
            } => {
                if let Some(i) = self.streaming.take() {
                    if text.trim().is_empty() {
                        self.transcript.remove(i);
                    } else {
                        self.transcript[i] = Item::Assistant(text);
                    }
                }
                if let Some(e) = error {
                    self.transcript.push(Item::Error(e));
                }
            }
            Event::ToolStart { id, name, args } => {
                if name == "loom_phase_done"
                    && let Ok(report) = serde_json::from_value::<PhaseDone>(args.clone())
                {
                    self.flow.finish(report);
                    self.save_flow();
                }
                if name != "loom_ask" {
                    self.transcript.push(Item::Tool {
                        id,
                        label: tool_label(&name, &args),
                        state: ToolState::Running,
                    });
                }
            }
            Event::ToolEnd { id, is_error, .. } => {
                for item in self.transcript.iter_mut().rev() {
                    if let Item::Tool { id: tid, state, .. } = item
                        && *tid == id
                    {
                        *state = if is_error {
                            ToolState::Failed
                        } else {
                            ToolState::Ok
                        };
                        break;
                    }
                }
            }
            Event::AutoRetry {
                attempt,
                max,
                error,
            } => {
                self.transcript
                    .push(Item::Note(format!("Reintento {attempt}/{max}: {error}")));
            }
            Event::AgentSettled { .. } => {
                self.status = PiStatus::Idle;
                self.dialog = None;
                self.ground = flow::ground::survey(&self.project);
                match self.flow.offer() {
                    Some(offer) if offer.start_now => {
                        self.run_phase(offer.recommended.phase, offer.recommended.argument.clone(), cx);
                    }
                    None if self.flow.road_finished() => self.transcript.push(Item::Note(
                        "Camino completo. Para otra funcionalidad o un bug, usa «Empezar otro trabajo» a la izquierda.".into(),
                    )),
                    _ => {}
                }
            }
            _ => {}
        }
    }

    fn handle_ui(&mut self, req: UiRequest, cx: &mut Context<Self>) {
        match &req.method {
            m if m.is_dialog() => {
                if let UiMethod::Input { title, .. } | UiMethod::Editor { title, .. } = m {
                    self.transcript
                        .push(Item::Note(format!("Responde abajo: {title}")));
                    self.input.update(cx, |i, cx| {
                        i.set_placeholder("Escribe tu respuesta y pulsa Enter…", cx)
                    });
                }
                self.dialog = Some(req);
            }
            UiMethod::Notify { message, kind } => {
                let item = if kind == "error" {
                    Item::Error(message.clone())
                } else {
                    Item::Note(message.clone())
                };
                self.transcript.push(item);
            }
            _ => {}
        }
    }

    fn pi(&self) -> Option<&Arc<Pi>> {
        self.pi.as_ref()
    }

    fn save_flow(&mut self) {
        if let Err(e) = self.flow.save(&self.project) {
            self.transcript.push(Item::Error(format!(
                "No pude guardar el estado del flujo: {e}"
            )));
        }
    }

    // ---------------------------------------------------------------- actions

    fn submit(&mut self, text: String, window: &mut Window, cx: &mut Context<Self>) {
        let text = text.trim().to_string();
        if text.is_empty() {
            return;
        }
        // An open text dialog takes the answer.
        if let Some(req) = self.dialog.clone()
            && matches!(req.method, UiMethod::Input { .. } | UiMethod::Editor { .. })
        {
            if let Some(pi) = self.pi() {
                let _ = pi.ui_value(&req.id, &text);
            }
            self.transcript.push(Item::User(text));
            self.dialog = None;
            self.input
                .update(cx, |i, cx| i.set_placeholder(PLACEHOLDER, cx));
            cx.notify();
            return;
        }
        let Some(pi) = self.pi().cloned() else {
            self.transcript
                .push(Item::Error("Pi no está corriendo.".into()));
            cx.notify();
            return;
        };
        self.transcript.push(Item::User(text.clone()));
        let fresh =
            self.flow.on_ramp.is_none() && self.flow.active.is_none() && !self.started_start();
        if fresh {
            self.ground = flow::ground::survey(&self.project);
            self.flow.begin(Phase::Start, None);
            self.save_flow();
            self.transcript.push(phase_item(Phase::Start));
            let _ = pi.prompt(&flow::prompt::start_prompt(&text, &self.ground), false);
        } else {
            let _ = pi.prompt(&text, self.status == PiStatus::Working);
        }
        self.scroll.scroll_to_bottom();
        window.focus(&self.input.focus_handle(cx), cx);
        cx.notify();
    }

    fn started_start(&self) -> bool {
        self.flow.last_report.is_some()
            || self
                .transcript
                .iter()
                .any(|i| matches!(i, Item::Phase { .. }))
    }

    fn run_phase(&mut self, phase: Phase, argument: Option<String>, cx: &mut Context<Self>) {
        let Some(pi) = self.pi().cloned() else { return };
        if phase.fresh_session() {
            let _ = pi.new_session();
            self.transcript.push(Item::Note(
                "Sesión nueva para esta fase, como pide el flujo.".into(),
            ));
        }
        // The user's last words go with an on-ramp started by hand.
        let argument = argument.or_else(|| {
            let typed = self.input.read(cx).text().trim().to_string();
            (!typed.is_empty()).then_some(typed)
        });
        self.flow.begin(phase, argument.clone());
        self.save_flow();
        let mut item = phase_item(phase);
        if let (Item::Phase { title, .. }, Some(arg)) = (&mut item, &argument) {
            title.push_str(&format!(" · {arg}"));
        }
        self.transcript.push(item);
        let _ = pi.set_session_name(&format!("loom: {}", phase.skill()));
        let _ = pi.prompt(
            &flow::prompt::phase_prompt(phase, argument.as_deref()),
            self.status == PiStatus::Working,
        );
        self.status = PiStatus::Working;
        self.scroll.scroll_to_bottom();
        cx.notify();
    }

    fn answer_select(&mut self, value: String, cx: &mut Context<Self>) {
        let Some(req) = self.dialog.take() else {
            return;
        };
        if let Some(pi) = self.pi() {
            let _ = pi.ui_value(&req.id, &value);
        }
        if value != OTHER {
            self.transcript.push(Item::User(clean_option(&value)));
        }
        cx.notify();
    }

    fn answer_confirm(&mut self, yes: bool, cx: &mut Context<Self>) {
        let Some(req) = self.dialog.take() else {
            return;
        };
        if let Some(pi) = self.pi() {
            let _ = pi.ui_confirm(&req.id, yes);
        }
        self.transcript
            .push(Item::User(if yes { "Sí".into() } else { "No".into() }));
        cx.notify();
    }

    fn stop(&mut self, cx: &mut Context<Self>) {
        if let Some(pi) = self.pi() {
            let _ = pi.abort();
        }
        if let Some(req) = self.dialog.take()
            && let Some(pi) = self.pi()
        {
            let _ = pi.ui_cancel(&req.id);
        }
        cx.notify();
    }

    fn install_skills(&mut self, cx: &mut Context<Self>) {
        if self.installing {
            return;
        }
        self.installing = true;
        self.transcript.push(Item::Note(format!(
            "Descargo las skills de Matt Pocock desde {}…",
            setup::MATT_SKILLS_REPO
        )));
        let task = cx.spawn(async move |this, cx| {
            let result = cx
                .background_executor()
                .spawn(async { setup::fetch_matt_skills() })
                .await;
            let _ = this.update(cx, |app, cx| {
                app.installing = false;
                match result {
                    Ok(()) => {
                        app.transcript.push(Item::Note(
                            "Skills instaladas. Reinicio Pi para que las vea.".into(),
                        ));
                        app.ground = flow::ground::survey(&app.project);
                        app.start_pi(cx);
                    }
                    Err(e) => app
                        .transcript
                        .push(Item::Error(format!("No pude descargar las skills: {e}"))),
                }
                cx.notify();
            });
        });
        self._tasks.push(task);
        cx.notify();
    }

    fn open_folder(&mut self, cx: &mut Context<Self>) {
        let rx = cx.prompt_for_paths(PathPromptOptions {
            files: false,
            directories: true,
            multiple: false,
            prompt: Some("Abrir proyecto".into()),
        });
        let task = cx.spawn(async move |this, cx| {
            if let Ok(Ok(Some(paths))) = rx.await
                && let Some(path) = paths.into_iter().next()
            {
                let _ = this.update(cx, |app, cx| app.switch_project(path, cx));
            }
        });
        self._tasks.push(task);
    }

    fn switch_project(&mut self, project: PathBuf, cx: &mut Context<Self>) {
        self.project = project;
        self.ground = flow::ground::survey(&self.project);
        self.flow = FlowState::load(&self.project);
        self.transcript.clear();
        self.dialog = None;
        self.welcome();
        self.start_pi(cx);
    }

    fn reset_flow(&mut self, cx: &mut Context<Self>) {
        self.flow = FlowState::default();
        self.save_flow();
        self.transcript.clear();
        self.welcome();
        if let Some(pi) = self.pi() {
            let _ = pi.new_session();
        }
        cx.notify();
    }

    // ---------------------------------------------------------------- views

    fn top_bar(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let (label, color) = match &self.status {
            PiStatus::Starting => ("Iniciando Pi…".to_string(), YELLOW),
            PiStatus::Idle => ("Pi listo".to_string(), GREEN),
            PiStatus::Working => ("Pi trabajando…".to_string(), ACCENT),
            PiStatus::Stopped(why) => (why.clone(), RED),
        };
        let stopped = matches!(self.status, PiStatus::Stopped(_));
        div()
            .flex()
            .items_center()
            .gap_3()
            .px_4()
            .h(px(44.))
            .bg(rgb(PANEL))
            .border_b_1()
            .border_color(rgb(BORDER))
            .child(
                div()
                    .text_color(rgb(TEXT))
                    .font_weight(gpui::FontWeight::BOLD)
                    .child("Loom"),
            )
            .child(
                div()
                    .text_color(rgb(MUTED))
                    .text_sm()
                    .child(self.project.display().to_string()),
            )
            .child(div().flex_1())
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2()
                    .child(div().size(px(8.)).rounded_full().bg(rgb(color)))
                    .child(div().text_sm().text_color(rgb(MUTED)).child(label)),
            )
            .when(self.status == PiStatus::Working, |d| {
                d.child(
                    button("stop", "Detener", false)
                        .on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.stop(cx))),
                )
            })
            .when(stopped, |d| {
                d.child(
                    button("restart", "Reiniciar Pi", true)
                        .on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.start_pi(cx))),
                )
            })
            .child(
                button("open", "Abrir carpeta", false)
                    .on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.open_folder(cx))),
            )
    }

    fn sidebar(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let g = &self.ground;
        let check = |ok: bool, label: String| {
            div()
                .flex()
                .gap_2()
                .text_sm()
                .child(
                    div()
                        .w(px(14.))
                        .text_color(rgb(if ok { GREEN } else { YELLOW }))
                        .child(if ok { "✓" } else { "•" }),
                )
                .child(
                    div()
                        .text_color(rgb(if ok { TEXT } else { MUTED }))
                        .child(label),
                )
        };
        let skills_label = if g.skills_ok() {
            "Skills de Matt Pocock".to_string()
        } else {
            format!("Faltan {} skills", g.missing_skills.len())
        };
        let mut ground = section("Terreno")
            .child(check(
                g.repo,
                if g.repo {
                    "Repositorio git".into()
                } else {
                    "Sin repositorio todavía".into()
                },
            ))
            .child(check(
                g.remote.is_some(),
                g.remote
                    .clone()
                    .map(short_remote)
                    .unwrap_or_else(|| "Sin remoto".into()),
            ))
            .child(check(g.skills_ok(), skills_label))
            .child(check(
                g.setup,
                if g.setup {
                    "Setup hecho".into()
                } else {
                    "Setup pendiente".into()
                },
            ));
        for w in &g.in_flight {
            ground = ground.child(check(false, format!("En curso: {}", w.title)));
        }
        if !g.skills_ok() {
            ground = ground.child(
                button(
                    "install",
                    if self.installing {
                        "Descargando…"
                    } else {
                        "Instalar skills"
                    },
                    true,
                )
                .mt_1()
                .on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.install_skills(cx))),
            );
        }

        // The road: the chosen one, or a preview of the default.
        let mut road = section("Camino");
        let start_status = if self.flow.on_ramp.is_some() {
            StepStatus::Done
        } else if self.flow.active == Some(Phase::Start) {
            StepStatus::Active
        } else {
            StepStatus::Pending
        };
        road = road.child(self.road_row(0, Phase::Start, start_status, false, None, cx));
        let steps: Vec<(Phase, StepStatus, bool, Option<String>)> = if self.flow.road.is_empty() {
            flow::OnRamp::GrillWithDocs
                .road()
                .into_iter()
                .map(|s| (s.phase, StepStatus::Pending, s.optional, None))
                .collect()
        } else {
            self.flow
                .road
                .iter()
                .map(|s| (s.phase, s.status, s.optional, s.summary.clone()))
                .collect()
        };
        for (i, (phase, status, optional, summary)) in steps.into_iter().enumerate() {
            road = road.child(self.road_row(i + 1, phase, status, optional, summary, cx));
            if phase == Phase::Implement {
                for (j, t) in self.flow.tickets.iter().enumerate() {
                    let id = t.id.clone();
                    let running = self.flow.active == Some(Phase::Implement)
                        && self.flow.active_argument.as_deref() == Some(&t.id);
                    road = road.child(
                        div()
                            .id(SharedString::from(format!("ticket-{j}")))
                            .flex()
                            .gap_2()
                            .pl(px(26.))
                            .py(px(2.))
                            .text_xs()
                            .rounded_md()
                            .cursor_pointer()
                            .hover(|s| s.bg(rgb(CARD)))
                            .child(
                                div()
                                    .text_color(rgb(if t.done {
                                        GREEN
                                    } else if running {
                                        ACCENT
                                    } else {
                                        MUTED
                                    }))
                                    .child(if t.done {
                                        "✓"
                                    } else if running {
                                        "●"
                                    } else {
                                        "○"
                                    }),
                            )
                            .child(
                                div()
                                    .text_color(rgb(if t.done { MUTED } else { TEXT }))
                                    .child(format!("{} {}", t.id, t.title)),
                            )
                            .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                                this.run_phase(Phase::Implement, Some(id.clone()), cx)
                            })),
                    );
                }
            }
        }

        let extras = [
            Phase::Research,
            Phase::CodeReview,
            Phase::DiagnosingBugs,
            Phase::Triage,
        ];
        let mut more = section("Otras skills");
        for (i, p) in extras.into_iter().enumerate() {
            more = more.child(
                div()
                    .id(SharedString::from(format!("extra-{i}")))
                    .text_sm()
                    .text_color(rgb(MUTED))
                    .px_2()
                    .py(px(3.))
                    .rounded_md()
                    .cursor_pointer()
                    .hover(|s| s.bg(rgb(CARD)).text_color(rgb(TEXT)))
                    .child(format!("{}  /{}", p.title(), p.skill()))
                    .on_click(
                        cx.listener(move |this, _: &ClickEvent, _, cx| this.run_phase(p, None, cx)),
                    ),
            );
        }
        more = more.child(
            div()
                .id("reset-flow")
                .mt_2()
                .text_xs()
                .text_color(rgb(MUTED))
                .px_2()
                .cursor_pointer()
                .hover(|s| s.text_color(rgb(RED)))
                .child("Empezar otro trabajo")
                .on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.reset_flow(cx))),
        );

        div()
            .id("sidebar")
            .w(px(280.))
            .h_full()
            .flex_none()
            .flex()
            .flex_col()
            .gap_5()
            .p_4()
            .bg(rgb(PANEL))
            .border_r_1()
            .border_color(rgb(BORDER))
            .overflow_y_scroll()
            .child(ground)
            .child(road)
            .child(more)
    }

    fn road_row(
        &self,
        i: usize,
        phase: Phase,
        status: StepStatus,
        optional: bool,
        summary: Option<String>,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        let (mark, color) = match status {
            StepStatus::Done => ("✓", GREEN),
            StepStatus::Active => ("●", ACCENT),
            StepStatus::Skipped => ("–", MUTED),
            StepStatus::Pending => ("○", MUTED),
        };
        let clickable = status != StepStatus::Active && phase != Phase::Start && self.pi.is_some();
        div()
            .id(SharedString::from(format!("road-{i}")))
            .flex()
            .gap_2()
            .px_2()
            .py(px(5.))
            .rounded_md()
            .when(status == StepStatus::Active, |d| d.bg(rgb(CARD)))
            .when(clickable, |d| d.cursor_pointer().hover(|s| s.bg(rgb(CARD))))
            .child(div().w(px(14.)).text_color(rgb(color)).child(mark))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .child(
                        div()
                            .flex()
                            .gap_2()
                            .child(
                                div()
                                    .text_sm()
                                    .text_color(rgb(if status == StepStatus::Pending {
                                        MUTED
                                    } else {
                                        TEXT
                                    }))
                                    .child(phase.title()),
                            )
                            .when(optional, |d| {
                                d.child(div().text_xs().text_color(rgb(MUTED)).child("opcional"))
                            }),
                    )
                    .child(
                        div()
                            .text_xs()
                            .text_color(rgb(MUTED))
                            .child(format!("/{}", phase.skill())),
                    )
                    .when_some(summary, |d, s| {
                        d.child(div().text_xs().text_color(rgb(GREEN)).child(s))
                    }),
            )
            .when(clickable, |d| {
                d.on_click(
                    cx.listener(move |this, _: &ClickEvent, _, cx| this.run_phase(phase, None, cx)),
                )
            })
    }

    fn transcript_view(&self) -> impl IntoElement {
        div()
            .id("transcript")
            .flex_1()
            .overflow_y_scroll()
            .track_scroll(&self.scroll)
            .px_6()
            .py_4()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_3()
                    .max_w(px(760.))
                    .children(self.transcript.iter().map(render_item)),
            )
    }

    fn cards(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        if let Some(req) = &self.dialog {
            return Some(self.dialog_card(req, cx));
        }
        if self.status == PiStatus::Working || self.pi.is_none() {
            return None;
        }
        self.flow.offer().map(|offer| self.offer_card(offer, cx))
    }

    fn dialog_card(&self, req: &UiRequest, cx: &mut Context<Self>) -> AnyElement {
        match &req.method {
            UiMethod::Select { title, options } => {
                let mut buttons = div().flex().flex_col().gap_2();
                for (i, opt) in options.iter().enumerate() {
                    let value = opt.clone();
                    let recommended = opt.starts_with(RECOMMENDED);
                    let other = opt == OTHER;
                    let (label, detail) = split_option(opt);
                    buttons = buttons.child(
                        div()
                            .id(SharedString::from(format!("opt-{i}")))
                            .flex()
                            .items_center()
                            .gap_3()
                            .px_3()
                            .py_2()
                            .rounded_md()
                            .border_1()
                            .border_color(rgb(if recommended { ACCENT } else { BORDER }))
                            .bg(rgb(if recommended { 0x2a3350 } else { BG }))
                            .cursor_pointer()
                            .hover(|s| s.border_color(rgb(ACCENT)))
                            .child(
                                div()
                                    .flex()
                                    .flex_col()
                                    .flex_1()
                                    .child(
                                        div()
                                            .text_sm()
                                            .text_color(rgb(if other { MUTED } else { TEXT }))
                                            .child(label),
                                    )
                                    .when_some(detail, |d, x| {
                                        d.child(div().text_xs().text_color(rgb(MUTED)).child(x))
                                    }),
                            )
                            .when(recommended, |d| {
                                d.child(
                                    div().text_xs().text_color(rgb(ACCENT)).child("Recomendado"),
                                )
                            })
                            .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                                this.answer_select(value.clone(), cx)
                            })),
                    );
                }
                card("Pregunta", title.clone())
                    .child(buttons)
                    .into_any_element()
            }
            UiMethod::Confirm { title, message } => {
                card("Confirmar", title.clone())
                    .when(!message.is_empty(), |d| {
                        d.child(
                            div()
                                .text_sm()
                                .text_color(rgb(MUTED))
                                .child(message.clone()),
                        )
                    })
                    .child(
                        div()
                            .flex()
                            .gap_2()
                            .child(button("yes", "Sí", true).on_click(cx.listener(
                                |this, _: &ClickEvent, _, cx| this.answer_confirm(true, cx),
                            )))
                            .child(button("no", "No", false).on_click(cx.listener(
                                |this, _: &ClickEvent, _, cx| this.answer_confirm(false, cx),
                            ))),
                    )
                    .into_any_element()
            }
            UiMethod::Input { title, .. } | UiMethod::Editor { title, .. } => {
                card("Tu respuesta", title.clone())
                    .child(
                        div()
                            .text_xs()
                            .text_color(rgb(MUTED))
                            .child("Escríbela abajo y pulsa Enter."),
                    )
                    .into_any_element()
            }
            _ => div().into_any_element(),
        }
    }

    fn offer_card(&self, offer: Offer, cx: &mut Context<Self>) -> AnyElement {
        let rec = offer.recommended.clone();
        let mut row = div().flex().flex_wrap().gap_2().child(
            button("next-0", format!("Empezar: {}", rec.label()), true).on_click(cx.listener(
                move |this, _: &ClickEvent, _, cx| {
                    this.run_phase(rec.phase, rec.argument.clone(), cx)
                },
            )),
        );
        for (i, o) in offer.others.iter().enumerate() {
            let o = o.clone();
            row = row.child(
                button(
                    SharedString::from(format!("next-{}", i + 1)),
                    o.label(),
                    false,
                )
                .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                    this.run_phase(o.phase, o.argument.clone(), cx)
                })),
            );
        }
        let summary = self
            .flow
            .last_report
            .as_ref()
            .map(|r| r.summary.clone())
            .filter(|s| !s.is_empty());
        card(
            "Siguiente paso",
            format!(
                "{} (/{})",
                offer.recommended.phase.title(),
                offer.recommended.phase.skill()
            ),
        )
        .when_some(summary, |d, s| {
            d.child(
                div()
                    .text_xs()
                    .text_color(rgb(GREEN))
                    .child(format!("Hecho: {s}")),
            )
        })
        .child(
            div()
                .text_sm()
                .text_color(rgb(MUTED))
                .child(offer.recommended.phase.explain()),
        )
        .child(row)
        .into_any_element()
    }

    fn composer(&self, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .items_center()
            .gap_2()
            .m_4()
            .mt_0()
            .px_3()
            .py_2()
            .rounded_lg()
            .bg(rgb(CARD))
            .border_1()
            .border_color(rgb(BORDER))
            .text_color(rgb(TEXT))
            .child(div().flex_1().child(self.input.clone()))
            .child(button("send", "Enviar", true).on_click(cx.listener(
                |this, _: &ClickEvent, window, cx| {
                    let text = this.input.update(cx, |input, cx| input.take(window, cx));
                    this.submit(text, window, cx);
                },
            )))
    }
}

impl Focusable for LoomApp {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Render for LoomApp {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let cards = self.cards(cx);
        div()
            .size_full()
            .flex()
            .flex_col()
            .bg(rgb(BG))
            .text_color(rgb(TEXT))
            .child(self.top_bar(cx))
            .child(
                div()
                    .flex()
                    .flex_1()
                    .min_h_0()
                    .child(self.sidebar(cx))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(self.transcript_view())
                            .when_some(cards, |d, c| d.child(div().px_4().pb_3().child(c)))
                            .child(self.composer(cx)),
                    ),
            )
    }
}

// -------------------------------------------------------------------- helpers

fn section(title: &'static str) -> gpui::Div {
    div().flex().flex_col().gap_1().child(
        div()
            .text_xs()
            .text_color(rgb(MUTED))
            .font_weight(gpui::FontWeight::SEMIBOLD)
            .mb_1()
            .child(title.to_uppercase()),
    )
}

fn card(kind: &'static str, title: String) -> gpui::Div {
    div()
        .flex()
        .flex_col()
        .gap_2()
        .p_4()
        .max_w(px(760.))
        .rounded_lg()
        .bg(rgb(CARD))
        .border_1()
        .border_color(rgb(BORDER))
        .child(
            div()
                .text_xs()
                .text_color(rgb(ACCENT))
                .child(kind.to_uppercase()),
        )
        .child(
            div()
                .text_color(rgb(TEXT))
                .font_weight(gpui::FontWeight::SEMIBOLD)
                .child(title),
        )
}

fn button(
    id: impl Into<SharedString>,
    label: impl Into<SharedString>,
    primary: bool,
) -> gpui::Stateful<gpui::Div> {
    div()
        .id(gpui::ElementId::Name(id.into()))
        .px_3()
        .py(px(6.))
        .rounded_md()
        .text_sm()
        .cursor_pointer()
        .when(primary, |d| {
            d.bg(rgb(ACCENT))
                .text_color(rgb(0x111318))
                .hover(|s| s.bg(rgb(0x9ab8ff)))
        })
        .when(!primary, |d| {
            d.bg(rgb(BG))
                .border_1()
                .border_color(rgb(BORDER))
                .text_color(rgb(TEXT))
                .hover(|s| s.border_color(rgb(ACCENT)))
        })
        .child(label.into())
}

fn phase_item(phase: Phase) -> Item {
    Item::Phase {
        title: format!("{} · /{}", phase.title(), phase.skill()),
        explain: phase.explain().into(),
    }
}

fn render_item(item: &Item) -> AnyElement {
    match item {
        Item::User(text) => div()
            .flex()
            .justify_end()
            .child(
                div()
                    .max_w(px(560.))
                    .px_3()
                    .py_2()
                    .rounded_lg()
                    .bg(rgb(0x2a3350))
                    .text_sm()
                    .child(text.clone()),
            )
            .into_any_element(),
        Item::Assistant(text) => div()
            .text_sm()
            .line_height(px(21.))
            .child(text.clone())
            .into_any_element(),
        Item::Tool { label, state, .. } => {
            let (mark, color): (&str, u32) = match state {
                ToolState::Running => ("…", YELLOW),
                ToolState::Ok => ("✓", GREEN),
                ToolState::Failed => ("✗", RED),
            };
            div()
                .flex()
                .gap_2()
                .text_xs()
                .text_color(rgb(MUTED))
                .child(div().text_color(rgb(color)).child(mark))
                .child(label.clone())
                .into_any_element()
        }
        Item::Phase { title, explain } => div()
            .mt_2()
            .pt_3()
            .border_t_1()
            .border_color(rgb(BORDER))
            .flex()
            .flex_col()
            .gap_1()
            .child(
                div()
                    .text_sm()
                    .text_color(rgb(ACCENT))
                    .font_weight(gpui::FontWeight::SEMIBOLD)
                    .child(title.clone()),
            )
            .child(
                div()
                    .text_xs()
                    .text_color(rgb(MUTED))
                    .child(explain.clone()),
            )
            .into_any_element(),
        Item::Note(text) => div()
            .text_sm()
            .text_color(rgb(MUTED))
            .child(text.clone())
            .into_any_element(),
        Item::Error(text) => div()
            .text_sm()
            .text_color(rgb(RED))
            .child(text.clone())
            .into_any_element(),
    }
}

fn tool_label(name: &str, args: &serde_json::Value) -> String {
    let arg = |k: &str| args.get(k).and_then(|v| v.as_str()).map(str::to_string);
    match name {
        "bash" => format!("$ {}", arg("command").unwrap_or_default()),
        "read" | "write" | "edit" => format!("{name} {}", arg("path").unwrap_or_default()),
        "loom_phase_done" => format!("Fase terminada: {}", arg("summary").unwrap_or_default()),
        "loom_subagents" => {
            let n = args
                .get("tasks")
                .and_then(|t| t.as_array())
                .map_or(0, |t| t.len());
            format!("{n} sub-agentes en paralelo")
        }
        other => other.to_string(),
    }
}

fn clean_option(opt: &str) -> String {
    split_option(opt).0
}

fn split_option(opt: &str) -> (String, Option<String>) {
    let opt = opt.trim_start_matches(RECOMMENDED);
    match opt.split_once(" — ") {
        Some((l, d)) => (l.to_string(), Some(d.to_string())),
        None => (opt.to_string(), None),
    }
}

fn short_remote(url: String) -> String {
    url.trim_end_matches(".git")
        .rsplit(['/', ':'])
        .take(2)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect::<Vec<_>>()
        .join("/")
}

#[allow(dead_code)]
fn _color(c: u32) -> Hsla {
    rgb(c).into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn options_split_into_label_and_detail() {
        assert_eq!(
            split_option("★ Tablero — una columna por estado"),
            ("Tablero".into(), Some("una columna por estado".into()))
        );
        assert_eq!(split_option("Lista"), ("Lista".into(), None));
    }

    #[test]
    fn short_remotes() {
        assert_eq!(
            short_remote("https://github.com/acme/lavanderia.git".into()),
            "acme/lavanderia"
        );
        assert_eq!(
            short_remote("git@github.com:acme/lavanderia.git".into()),
            "acme/lavanderia"
        );
    }
}
