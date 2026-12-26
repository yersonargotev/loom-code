// A project as the skills leave it with local tickets: a spec with tickets in every state, a map of decisions, and notes.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const ticket = (title: string, blockedBy: string, status: string, build: string) => `# ${title}

**What to build:** ${build}

**Blocked by:** ${blockedBy}

**Status:** ${status}

- [${status === "resolved" ? "x" : " "}] Un empleado lo hace de principio a fin
- [${status === "resolved" ? "x" : " "}] Queda cubierto por una prueba
`;

const decision = (type: string, status: string, question: string, blockedBy = "") => `Type: ${type}
Status: ${status}
${blockedBy === "" ? "" : `Blocked by: ${blockedBy}\n`}
## Question

${question}
`;

const FILES: Readonly<Record<string, string>> = {
	"docs/agents/issue-tracker.md": "# Issue tracker: Local Markdown\n\nIssues and specs live in `.scratch/`.\n",
	"docs/agents/domain.md": "# Domain docs\n\nSingle-context.\n",
	"GLOSSARY.md": `# Glosario

**Pedido**: las prendas que un cliente deja en una visita.

**Entrega**: el momento en que el cliente recoge su pedido y paga.
`,
	"docs/adr/0001-pedidos-sin-borrar.md": "# Los pedidos no se borran\n\nSe cancelan, para que la caja cuadre.\n",
	"docs/adr/0002-telefono-como-identidad.md": "# El teléfono identifica al cliente\n\nNo pedimos correo.\n",
	"docs/research/impresoras-de-recibos.md": "# Impresoras de recibos\n\nLas de 58 mm hablan ESC/POS.\n",
	".out-of-scope/app-para-clientes.md": "# App para clientes\n\nSolo la usan los empleados.\n",
	".scratch/pedidos/spec.md": `# Pedidos en el mostrador

## Problem Statement

Hoy los pedidos se anotan en papel y se pierden.

## Solution

Una pantalla donde los empleados crean pedidos y cambian su estado.

## User Stories

1. Como empleado, quiero crear un pedido con el teléfono del cliente, para encontrarlo después.
2. Como empleado, quiero ver los pedidos listos, para avisar a sus dueños.
`,
	".scratch/pedidos/issues/01-preparar.md": ticket(
		"01: Preparar el proyecto y sus pruebas",
		"None",
		"resolved",
		"La base.",
	),
	".scratch/pedidos/issues/02-crear-pedido.md": ticket(
		"02: Crear un pedido con su cliente",
		"01",
		"ready-for-agent",
		"Un empleado escribe el teléfono y las prendas, y el pedido aparece en la lista.",
	),
	".scratch/pedidos/issues/03-estados.md": ticket(
		"03: Cambiar el estado de un pedido",
		"02: Crear un pedido con su cliente",
		"ready-for-agent",
		"Recibido, listo, entregado.",
	),
	".scratch/pedidos/issues/04-avisar.md": ticket(
		"04: Avisar al cliente por WhatsApp",
		"03",
		"ready-for-agent",
		"Un mensaje.",
	),
	".scratch/pedidos/issues/05-cuenta.md": ticket(
		"05: Abrir la cuenta de WhatsApp del negocio",
		"None",
		"ready-for-human",
		"Hace falta el teléfono del local.",
	),
	".scratch/entregas/map.md": `# Entregas a domicilio

## Destination

Una spec para entregar pedidos a domicilio en el barrio.

## Notes

Dominio: lavandería de barrio.

## Decisions so far

- [Quién entrega](issues/01-quien-entrega.md): los empleados, por la tarde.

## Not yet specified

- Qué pasa si el cliente no está.
- Cobrar en la puerta.
`,
	".scratch/entregas/issues/01-quien-entrega.md": decision("grilling", "resolved", "¿Quién lleva los pedidos?"),
	".scratch/entregas/issues/02-rutas.md": decision(
		"research",
		"claimed",
		"¿Qué servicio de mapas sirve en el barrio?",
	),
	".scratch/entregas/issues/03-hoja-de-ruta.md": decision("prototype", "open", "¿Cómo se ve la hoja de ruta?"),
	".scratch/entregas/issues/04-precio.md": decision("grilling", "open", "¿Cuánto cuesta la entrega?", "02"),
};

/** Writes the project into `folder`. */
export async function writeProject(folder: string): Promise<void> {
	await Promise.all(
		Object.entries(FILES).map(async ([path, text]) => {
			await mkdir(dirname(join(folder, path)), { recursive: true });
			await writeFile(join(folder, path), text);
		}),
	);
}
