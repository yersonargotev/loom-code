# Loom

El flujo de las skills de Matt Pocock, paso a paso: qué toca ahora, qué salió de cada fase y un botón para seguir.

## Qué añade

- **Loom** (app `yerson.loom.app`, en Home): eliges un proyecto, escribes qué quieres construir y se crea un camino.
- **Camino** (tipo `yerson.loom.flow`, vive en un proyecto): las fases a la izquierda y la sesión que las corre a la derecha.
  - *Leer* (Viewer): ver el camino.
  - *Terminar una fase* (Participant, también los agentes).
  - *Empezar fases* (Editor, solo personas).

## Cómo funciona

- Empezar una fase envía un mensaje a la sesión del camino para que el agente busque la skill y la siga. `implement` abre una sesión nueva; las demás siguen en la misma.
- Las preguntas usan la herramienta `ask` de Pi Roam, que las muestra como tarjetas con opciones.
- Al terminar, el agente llama a `yerson__loom__flow__finish` con un resumen y la siguiente skill. Loom la ofrece con un botón. Si la persona ya dijo que sí en el chat, empieza sola, salvo `implement`.
- Si el agente no avisa, **Dar por terminada** cierra la fase a mano.

## Qué falta

- La lista de tickets con sus bloqueos: `implement` corre una vez y el camino sigue.
- Revisar el repo y las skills antes de hablar, y un botón para instalarlas. Hoy lo hace la skill `start`.
