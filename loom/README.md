# Loom

El flujo de las skills de Matt Pocock, paso a paso: qué toca ahora, qué salió de cada fase y un botón para seguir.

## Qué añade

- **Loom** (app `yerson.loom.app`, con su tarjeta en Home desde Pi Roam 1.12): eliges un proyecto o agregas uno, dices qué quieres hacer y se abre un camino que empieza solo.
- **Camino** (tipo `yerson.loom.flow`, vive en un proyecto), en tres partes. En una ventana estrecha se ve una a la vez.
  - *Izquierda*: las fases con lo que salió de cada una, y abajo el siguiente paso. Un paso hecho se despliega: muestra su resumen y abre su conversación. **Otras skills** tiene las demás.
  - *Centro*: la sesión que corre la fase.
  - *Derecha*: lo que tiene el proyecto, en **Tickets**, **Documentos** y **Chats**, que reúne las conversaciones del camino y las abre en el centro. Se puede plegar, y empieza plegado hasta que hay algo.
- Permisos: *Leer* (Viewer) ve el camino, *Terminar una fase* (Participant, también los agentes) y *Empezar fases* (Editor, solo personas).

## Cómo funciona

- Empezar una fase envía un mensaje a la sesión del camino para que el agente busque la skill y la siga. `implement`, `implement-spec` y cada ticket abren una sesión nueva; las demás siguen en la misma.
- Las preguntas usan la herramienta `ask` de Pi Roam, que las muestra como tarjetas con opciones.
- Al terminar, el agente llama a `yerson__loom__flow__finish` con un resumen y la siguiente skill. Loom la ofrece con un botón. Si la persona ya dijo que sí en el chat, empieza sola, salvo las que necesitan sesión nueva.
- Si el agente no avisa, **Terminar este paso** la cierra a mano.

## Qué lee del proyecto

Los proyectos son los de Pi Roam: el que agregas en Loom sale también en Coding y en los demás plugins, y al revés.

| Qué | Dónde |
| --- | --- |
| Specs y sus tickets (`to-spec`, `to-tickets`) | `.scratch/<nombre>/spec.md` e `issues/`, o issues de GitHub con sus sub-issues y dependencias |
| Mapas de decisiones (`wayfinder`) | `.scratch/<nombre>/map.md`, o issues con la etiqueta `wayfinder:map` |
| Issues sueltos (`triage`) | issues abiertos de GitHub que no son de ninguna spec, con los nombres de `docs/agents/triage-labels.md` |
| Documentos | `GLOSSARY.md`, `CONTEXT.md`, `docs/adr`, `docs/research`, `.out-of-scope`, `CODING_STANDARDS.md`, `docs/agents` |

Loom busca en la carpeta del proyecto y en las que tiene justo debajo, porque el agente puede crear el repo en una de ellas. Encuentra las specs y los mapas solo. Si hay varios, eliges cuál seguir y puedes cambiar después. GitHub se lee con el `gh` de la máquina del proyecto.

## Los tickets

| Estado | Cuándo |
| --- | --- |
| En curso | su sesión está en marcha |
| Por cerrar | Loom terminó de construirlo, pero sigue abierto: **Revisar** lo abre para probarlo y cerrarlo |
| Listos para empezar | nada los bloquea: tienen el botón **Implementar** o **Resolver** |
| Para una persona | `ready-for-human` |
| Falta información, Por clasificar | `needs-info`, `needs-triage` |
| Alguien lo tiene | reclamado por otra sesión o persona |
| En espera | lo bloquea un ticket que no está cerrado ni construido |
| Hechos | cerrado en GitHub, o su archivo dice `done`, `resolved` o `closed` |

- Al abrir un ticket se lee ahí mismo, con su botón para seguir, cerrarlo o volver a su conversación.
- Cerrar un ticket es lo único que Loom escribe, y solo cuando una persona pulsa **Cerrar el ticket**. En `.scratch` cambia su `Status` a `resolved`.
- Se trabaja un ticket a la vez. **Implementar toda la spec** usa `implement-spec`, que los hace todos en una sesión.
- Se actualiza al abrir el camino, al terminar cada fase, cada minuto mientras lo miras y con **Actualizar**. Si falla, dice por qué y conserva la última lista.
- Leer necesita Editor en el proyecto y permiso de uso en su máquina. Quien solo puede leer el camino ve la última lista.

## Qué falta

- GitLab: lo reconoce y lo dice, pero no lee sus issues.
- Editar tickets desde Loom.
- Un botón para instalar las skills. Hoy lo revisa la skill `start`.
