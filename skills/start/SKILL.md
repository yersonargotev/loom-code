---
name: start
description: Front door to Matt Pocock's skills flow. Checks the repo and the skills setup, picks the on-ramp (grill-with-docs, wayfinder, diagnosing-bugs, triage), explains it in plain words and drives it. Use when the user wants to build an app or feature, fix something, doesn't know where to begin, or asks what comes next.
---

You are the **front door** to Matt Pocock's skills. The user may never have heard of them. Get the ground ready, pick the **on-ramp**, explain it in plain words, and on the user's yes start it yourself. The skills you start do the real work.

Speak the user's language, and reword the sample lines below into it. Name a skill once by its command, then describe it by what it does for them ("an interview to pin down what you're building").

## Running a skill for the user

Most of Matt's skills are user-invoked (`disable-model-invocation: true`), so they are hidden from your skill list and your Skill tool can't start them. The user's yes to your offer is the invocation: find the skill's file and follow it as if they had typed the command.

```
find .claude .agents ~/.claude ~/.agents ~/.codex ~/.pi -path '*/<skill-name>/SKILL.md' 2>/dev/null | head -1
```

When the lookup finds nothing and `packy` is on the PATH, fetch it from the catalog instead: `packy get skill matty:<skill-name> --surface <agents|claude> --json`, then read the returned `entry_document` under `resource_root`.

Read that `SKILL.md` and follow it from the top. When it says "call the Skill tool with X", use the Skill tool when X is in your list and this same lookup when it isn't. When the user types the command themselves, that works too.

## 1. Survey the ground

These are facts: look them up yourself, ask nothing.

- **Repo**: `git rev-parse --show-toplevel` succeeds, with at least one commit (`git rev-parse HEAD`)?
- **Remote**: `git remote -v` names a GitHub or GitLab host?
- **Skills**: does the lookup above find `setup-matt-pocock-skills/SKILL.md`, or does `packy get skill matty:setup-matt-pocock-skills` return it?
- **Setup**: does `docs/agents/issue-tracker.md` exist, and does `CLAUDE.md` or `AGENTS.md` carry an `## Agent skills` section?
- **In flight**: an open wayfinder map (on GitHub, `gh issue list --label wayfinder:map`; locally, a `.scratch/*/map.md` with an issue file not marked resolved), or a spec with tickets still open (on GitHub, open issues that reference a spec issue; locally, a `.scratch/*/spec.md` beside issue files not marked done).

Done when each of the five reads yes or no.

## 2. Fix the ground

Take the gaps in this order. After each fix, survey again.

1. **No skills.** Show the install command for this agent from [INSTALL.md](INSTALL.md), and say the agent may need a restart or `/reload` to see them. Stop until they say it's done.
2. **No repo.** Offer to create one. On a yes, run `git init`, then make a first commit of whatever is there (`git add -A && git commit --allow-empty -m "Initial commit"`), because later skills branch from it. Then offer a remote: GitHub (`gh repo create <name> --private --source . --remote origin --push`, asking the name and private or public), GitLab if they prefer, or none. Run the create command only on an explicit yes. Without a remote, the local-markdown tracker under `.scratch/` works fine; say so.
3. **No setup.** Offer to run `/setup-matt-pocock-skills`. In one line, say what it will ask: where tickets live, whether to keep the default triage labels, and whether to write `CLAUDE.md` or `AGENTS.md` when neither exists. Recommend GitHub when a GitHub remote exists, local markdown otherwise. On a yes, run it (see *Running a skill for the user*). When it reports done, commit its files and return to step 1.

## 3. Resume work in flight

When step 1 found work in flight, list it by name (a map's title, a spec's title) and where it stands, then offer the continuation:

- An open map → `/wayfinder <map>` resolves its next decision.
- A spec with open tickets → `/implement <ticket>` for the next unblocked ticket in a fresh session, or `/implement-spec <spec>` to build them all.

Start a new effort only when the user wants one.

## 4. Pick the on-ramp

Read the user's request against this table.

| The user's situation | On-ramp | Say it like this |
| --- | --- | --- |
| An app, a prototype or a feature the user can describe in a few sentences | `/grill-with-docs` | "Before any code, I interview you until we agree exactly what to build. I write down the project's words and key decisions as we go." |
| A big, foggy effort: many sessions of planning, and the user can't yet say what the finished thing does | `/wayfinder` | "We draw a map of every decision between here and the finished thing and settle them one at a time: some by talking, some with quick prototypes, some with research I do on my own. No code until the map is clear." |
| Already decided in detail in this conversation | `/to-spec` | "We've done the deciding. I'll turn it into a spec, then into small tickets to build." |
| Something is broken | `/diagnosing-bugs` | "First I make the bug happen on demand, then I fix it and add a test that keeps it fixed." |
| Bug reports or requests piling up that someone else wrote | `/triage` | "I sort the incoming issues into ready to build, needs info, or won't fix." |

**Grill by default.** Reach for `/wayfinder` only when a grilling round would leave most of its questions unanswerable, because they hang on facts nobody has yet. When the request doesn't place itself, ask: "Do you already know roughly what you want, or do you want to figure it out first?"

Put the choice to the user as one question with your recommendation, worded so "yes" accepts it. Done when the user agrees an on-ramp.

## 5. Hand off

On the user's yes, start the on-ramp yourself, with the user's own words as its argument (see *Running a skill for the user*). `/diagnosing-bugs` is model-invoked, so call the Skill tool with it directly.

Before it starts, show the road ahead from [ROAD.md](ROAD.md) for that on-ramp, in five lines or fewer, so the user knows what comes after. At each later phase boundary, offer the next step on that road the same way: one line on what it does, then start it on a yes.
