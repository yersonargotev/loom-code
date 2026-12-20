# Installing Matt Pocock's skills

Pick the line for the agent you are running in. Use one install method per agent: a plugin and a skills.sh copy together give every skill twice. Source: the [mattpocock/skills README](https://github.com/mattpocock/skills#installation-30-second-setup).

| Agent | Command |
| --- | --- |
| Any agent, with [Packy](https://github.com/yersonargotev/packy) | `packy install matty --surface claude` (or `--surface agents`) inside the project; `--dry-run` first to preview |
| Claude Code | `claude plugin install mattpocock-skills@claude-plugins-official` |
| Codex | `codex plugin marketplace add mattpocock/skills` then `codex plugin add mattpocock-skills@mattpocock` |
| GitHub Copilot (CLI) | `copilot plugin marketplace add mattpocock/skills` then `copilot plugin install mattpocock-skills@mattpocock` |
| Gemini CLI | `gemini skills install https://github.com/mattpocock/skills.git --path skills/engineering` and the same with `--path skills/productivity` |
| Pi, Cursor, OpenCode, Amp, Windsurf, Devin, any other | `npx skills@latest add mattpocock/skills -a <agent>` (for example `-a pi`), taking every skill including `setup-matt-pocock-skills` |

The plugin installs update themselves. A skills.sh copy updates with `npx skills@latest update`.
