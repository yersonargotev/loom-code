# Loom

Loom lleva a cualquiera por el flujo de las [skills de Matt Pocock](https://github.com/mattpocock/skills), desde "quiero una app para mi lavandería" hasta el código. Es un plugin de [Pi Roam](https://github.com/earendil-works/pi/tree/main/apps/roam), que pone el chat, las sesiones y los agentes.

![Siguiente paso](docs/img/siguiente-paso.png)

Es una primera prueba: cubre bien de `start` a la entrevista. [loom/README.md](loom/README.md) dice qué hace y qué falta.

## Usarlo

1. Instala Pi Roam (Node 26.15.1 o superior): `npm i -g --ignore-scripts @earendil-works/pi-roam`. Arráncalo con `pi-roam` e inicia sesión en un modelo.
2. Clona este repo e instala el plugin: `pi-roam plugin install ./loom-code`.
3. En la carpeta de tu proyecto, instala las skills:
   ```sh
   npx skills@latest add yersonargotev/eng -a pi
   npx skills@latest add mattpocock/skills -a pi
   ```
4. En Pi Roam, crea un proyecto en Coding con esa carpeta. Luego abre **Loom** desde Home.

Pi Roam está en alpha y todavía no tiene sandbox: sus agentes tienen acceso completo a la máquina donde trabajan.

## Desarrollo

```sh
npm ci --ignore-scripts
npm run format
npm run check
CHROMIUM_BIN=/ruta/a/chromium npm test
```

`test/walk.test.ts` recorre el flujo en un navegador real con un modelo simulado. Sin `CHROMIUM_BIN` se salta. Con `LOOM_SHOTS=<carpeta>` guarda capturas.
