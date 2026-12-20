# The road after each on-ramp

Show the user only the road for their on-ramp. Each arrow is a phase boundary: offer the next step there.

**`/grill-with-docs`**: the interview → a question talk can't settle (how a screen should look, how a state model behaves)? `/prototype` builds a few throwaway variants; the user picks one and names what to borrow from the others. In an empty repo, scaffold the app first (framework, test runner, one `npm run` script) so the variants live on a real route → small enough? `/implement` right there. Bigger? `/to-spec` → `/to-tickets` → `/implement` per ticket in a fresh session, or `/implement-spec` for all of them → `/retro`. Keep the interview, the prototypes' verdict, the spec and the tickets in one unbroken session; start each `/implement` fresh.

**`/wayfinder`**: chart the map (one session) → one decision ticket per session: talk it through, build a quick prototype, or let research run in the background → when no decisions are left, `/to-spec` with the map as its argument turns the decisions into a spec → `/to-tickets` → `/implement` per ticket (or `/implement-spec`) → `/retro`.

**`/to-spec`**: spec → `/to-tickets` → `/implement` per ticket → `/retro`.

**`/diagnosing-bugs`**: reproduce → narrow down → fix with a regression test → `/retro` to ask what would have caught it sooner.

**`/triage`**: issues come out labelled ready for an agent → `/implement <issue>` picks each one up.

Every `/implement` builds test-first with `/tdd` and closes with `/code-review`. At any point, `/ask-matt` explains which skill fits.
