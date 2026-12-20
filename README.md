# loom-code

**Loom** es una app de escritorio que lleva a cualquiera por el flujo de las [skills de Matt Pocock](https://github.com/mattpocock/skills), desde "quiero una app para mi lavandería" hasta el código revisado. La interfaz es [GPUI](https://github.com/zed-industries/gpui) (Zed Industries) y el agente por debajo es [Pi](https://github.com/earendil-works/pi), en modo RPC.

![Puerta de entrada](docs/img/puerta-de-entrada.png)

## Qué hace

- **Revisa el terreno** antes de hablar: repo git, remoto, skills instaladas, setup hecho, trabajo a medias. Si faltan las skills de Matt, un botón las descarga.
- **Empieza con la skill `start`**, la puerta de entrada (copiada de [yersonargotev/eng](https://github.com/yersonargotev/eng/tree/claude/project-thread-oluvrn/skills/start)). Ella elige el on-ramp: `/grill-with-docs` por defecto, `/wayfinder` para trabajo difuso, `/diagnosing-bugs` o `/triage`.
- **Muestra el camino completo a la izquierda**: entrevista → prototipos (opcional) → spec → tickets → implementar cada ticket → retro. Cada paso marca ✓, ● o ○ y guarda el resumen de lo que salió.
- **Las preguntas son tarjetas con botones**, con la opción recomendada marcada y "Otra respuesta" para escribir.
- **En cada frontera de fase ofrece el siguiente paso** con un botón. Si ya dijiste que sí en el chat, arranca solo.
- **Cada `/implement` corre en una sesión nueva de Pi**, como pide el flujo, y los tickets aparecen bajo "Implementar" con sus bloqueos.
- **Sub-agentes para Pi**: `code-review` e `implement-spec` piden sub-agentes y Pi no los trae; la extensión de Loom los corre como procesos `pi --print` en paralelo.
- **Retoma donde quedaste**: el estado vive en `.loom/flow.json` dentro del proyecto.

| Siguiente paso | Tickets | Camino completo |
| --- | --- | --- |
| ![](docs/img/siguiente-paso.png) | ![](docs/img/tickets.png) | ![](docs/img/camino-completo.png) |

## Cómo funciona

```
┌────────────── Loom (GPUI) ──────────────┐
│ terreno · camino · chat · tarjetas      │
└──────┬──────────────────────────▲───────┘
       │ JSONL: prompt "/skill:x" │ eventos, extension_ui_request
┌──────▼──────────────────────────┴───────┐
│ pi --mode rpc -e loom.ts --skill …      │
│   loom_ask · loom_phase_done ·          │
│   loom_subagents                        │
└─────────────────────────────────────────┘
```

- `crates/flow`: el flujo como datos, sin UI ni agente. Fases, on-ramps y el camino de cada uno (`skills/start/ROAD.md`), el reconocimiento del terreno, la búsqueda de skills, el estado y qué ofrecer después.
- `crates/pi_rpc`: cliente del [RPC de Pi](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md) y `fake-pi`, un Pi de mentira que actúa cada skill sin modelo, para probar y hacer capturas.
- `crates/loom`: la ventana GPUI.
- `pi-extension/loom.ts`: la extensión de Pi. `loom_ask` usa `ctx.ui.select`, que en RPC llega a Loom como tarjeta; `loom_phase_done` avisa el fin de fase; `loom_subagents` corre sub-agentes.

Cada fase se lanza como `/skill:<nombre> <argumento>`, que hace que Pi cargue la skill aunque sea user-invoked (`disable-model-invocation: true`).

## Usarlo

1. Dependencias de GPUI para tu sistema ([lista](https://gpui.rs/docs/installation/#system-dependencies)) y Rust 1.100 (lo fija `rust-toolchain.toml`).
2. Pi instalado y con un modelo configurado: `npm i -g @earendil-works/pi-coding-agent`, luego `pi` una vez para iniciar sesión.
3. `cargo run --release -- ~/proyectos/lavanderia` (o sin carpeta para usar la actual; también hay un botón "Abrir carpeta").

Las skills de Matt se toman de donde las tengas instaladas (`.pi`, `.agents`, `.claude`, `.codex`); si no están, el botón "Instalar skills" las clona en `~/.local/share/loom/skills`.

Para probar sin modelo: `cargo build && LOOM_PI=target/debug/fake-pi cargo run -- /tmp/prueba`.

## Desarrollo

```
cargo test       # flujo, cliente RPC y un recorrido con fake-pi
cargo clippy --all-targets
```

Variables: `LOOM_PI` (ejecutable de Pi), `LOOM_HOME` (carpeta de datos de Loom), `LOOM_PI_BIN` (el `pi` que usan los sub-agentes), `FAKE_PI_DELAY_MS`.

`crates/loom/src/text_input.rs` está adaptado del ejemplo `input.rs` de GPUI 0.3.0 (Apache-2.0).
