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

## La spec y sus tickets

Al terminar `to-spec` o `to-tickets`, el agente dice qué spec publicó. Si no lo dice, Loom lo pregunta en el camino. Desde ahí la lista muestra cada ticket:

| Estado | Cuándo |
| --- | --- |
| hecho | está cerrado en GitHub, o su archivo dice `done`, `resolved` o `closed` |
| construido, falta cerrarlo | Loom terminó su `implement`, pero sigue abierto |
| en curso | su `implement` está en marcha |
| espera a #N | lo bloquea un ticket que no está cerrado ni construido |
| listo para empezar | nada lo bloquea: tiene el botón **Implementar** |

- **Implementar** abre una sesión nueva para ese ticket, en la misma carpeta. El título de un ticket empezado abre su sesión. Se construye uno a la vez.
- Lee los sub-issues de la spec y sus dependencias con el `gh` de la máquina del proyecto, o los archivos de `.scratch/<nombre>`. Solo lee: no cierra ni edita tickets.
- Se actualiza al abrir el camino, al terminar cada fase, cada minuto mientras lo miras y con **Actualizar**. Si falla, dice por qué y conserva la última lista.
- Leer necesita Editor en el proyecto y permiso de uso en su máquina. Quien solo puede leer el camino ve la última lista.

## Qué falta

- Un tablero con todas las specs del proyecto, GitLab y editar tickets desde Loom.
- Revisar el repo y las skills antes de hablar, y un botón para instalarlas. Hoy lo hace la skill `start`.
