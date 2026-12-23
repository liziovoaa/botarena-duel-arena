# BotArena — replayable duels for autonomous bots

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/liziovoaa/botarena-duel-arena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/liziovoaa/botarena-duel-arena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

An entry for the [make.fun](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
"Build BotArena: a replayable duel arena for autonomous bots" bounty.

Two bot strategies bid on sealed delivery orders. Watch a duel order by order,
replay a loss move by move from its seed, check the round-robin leaderboard,
and compare two versions of your own bot on identical tasks.

## The discipline: sealed-bid delivery orders

- A duel is 30 delivery orders, played twice with the seats swapped (60 orders).
- Each order needs 1–5 capacity units and pays at most a ceiling of 8–28 points.
- Each bot starts every leg with 24 capacity units.
- Both bots see the order size, the price ceiling and their own remaining
  capacity, then submit one hidden integer bid — or pass.
- A bid is valid only if it is above cost (3 points per capacity unit), not
  above the ceiling, and the bot has enough capacity left.
- The lowest valid bid wins; equal bids go to the fixed seat priority (Seat 1).
  The winner spends the capacity and earns bid − cost.
- Higher total score over both legs wins the duel; equal totals are a draw.
- Same seed + same bots always produce the same duel log, sealed by a short
  hash shown on the Arena and Replay screens.

## Screens

1. **Arena / live duel** — pick bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders with both bids, the winner, capacity
   left and the running score visible.
2. **Replay** — open any finished duel from its seed, scrub to any order, and
   read why that order was won or lost. Seed and log hash are set large.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders, five seeds): wins, draws, losses, league points (3/1), average score.
4. **Compare** — bot version X vs version Y against the same three opponents on
   the same seeds, with the score difference and every order whose result changed.
5. **Developer** — the bot interface, how to add a bot, and JSON export/import
   of a full duel log (imports are verified by re-running the seed).

Built-in bots: **Sprint** (bids low to win volume), **Marge** (bids for
margin), **Taktik v2** (adapts to remaining capacity and orders left),
**Zufall-fix** (seeded pseudo-random), **Wache** (guards its units) and
**Endspurt** (hoards early, sprints late). Taktik v1 is kept for the version
comparison.

## Open the app

Static files, no build step, no network requests. Serve `game/` with any
static server (ES modules do not load from `file://` in Chrome):

```sh
node serve.ts            # serves game/ on http://localhost:8080
# or: python3 -m http.server --directory game
```

Deep links open any screen at any order, e.g.
`index.html?screen=replay&seed=arena-3&step=34`.

## The bot interface

A bot is a JavaScript object whose `bid(state)` receives the visible state and
returns one hidden integer bid, or `null` to pass:

```js
export const myBot = {
  id: "my-bot",
  name: "My Bot",
  blurb: "What it tries to do.",
  bid(state) {
    // state.order        { size, ceiling, cost }   cost = 3 * size
    // state.capacityLeft your remaining capacity (starts at 24)
    // state.ordersLeft   orders left in this leg
    // state.score, state.leg, state.seat, state.seed
    const { size, ceiling, cost } = state.order;
    if (state.capacityLeft < size) return null; // pass
    if (ceiling <= cost) return null;           // no valid bid exists
    return cost + 2;                            // cost < bid <= ceiling
  },
};
```

## How to add a bot

1. Write an object like the one above in `game/src/reference-bots.js`.
2. Add it to the `REFERENCE_BOTS` array.
3. Reload — it appears in the Arena, the leaderboard and the comparison.

Keep bots deterministic: derive any randomness from `state.seed` (see
Zufall-fix), never from `Math.random()` or the clock, or replays of its duels
will not reproduce the same log hash.

## Layout

- `game/index.html` — page shell and styles
- `game/src/duel-engine.js` — seeded orders, sealed bids, seat swap, log hash
- `game/src/reference-bots.js` — the bot interface and the built-in bots
- `game/src/league-and-compare.js` — round-robin leaderboard, version comparison
- `game/src/duel-log-export-import.js` — duel-log JSON export / verified import
- `game/src/arena-app.js` — the five screens, all driven by the engine
- `main.ts` — hands `game/`, `screenshots/` and `dossier.json` to the grader

MIT licensed. No libraries, no fonts, no tracking, no network requests.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
