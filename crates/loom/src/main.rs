//! Loom: a desktop harness for Matt Pocock's skills flow, with GPUI on top
//! and Pi underneath.
//!
//! Usage: `loom [project-folder]`. Set `LOOM_PI` to use another `pi`
//! executable, such as the `fake-pi` stand-in.

mod app;
mod setup;
mod text_input;

use std::path::PathBuf;

use gpui::{App, AppContext, Bounds, QuitMode, TaskExt, WindowBounds, WindowOptions, px, size};
use gpui_platform::application;

fn main() {
    let project = std::env::args()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().expect("current folder"));
    let project = project.canonicalize().unwrap_or(project);
    let extension = match setup::write_bundled_files() {
        Ok(path) => path,
        Err(e) => {
            eprintln!("loom: no pude preparar sus archivos: {e}");
            std::process::exit(1);
        }
    };

    application()
        .with_quit_mode(QuitMode::LastWindowClosed)
        .run(move |cx: &mut App| {
            text_input::bind_keys(cx);
            let bounds = Bounds::centered(None, size(px(1240.), px(820.)), cx);
            cx.open_window(
                WindowOptions {
                    window_bounds: Some(WindowBounds::Windowed(bounds)),
                    titlebar: Some(gpui::TitlebarOptions {
                        title: Some("Loom".into()),
                        ..Default::default()
                    }),
                    ..Default::default()
                },
                move |window, cx| {
                    cx.new(|cx| app::LoomApp::new(project.clone(), extension.clone(), window, cx))
                },
            )
            .detach_and_log_err(cx);
            cx.activate(true);
        });
}
