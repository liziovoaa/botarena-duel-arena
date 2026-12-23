// reference-bots.js — the bot interface and the built-in deterministic bots.
//
// THE BOT INTERFACE (also shown on the Developer screen):
//   A bot is a plain object { id, name, blurb, bid(state) }.
//   bid(state) receives only the visible state —
//     state.order        { size, ceiling, cost }   cost = 3 * size
//     state.capacityLeft your remaining capacity this leg (starts at 24)
//     state.ordersLeft   orders still to play in this leg, this one included
//     state.score        your score so far this leg
//     state.leg, state.seat, state.seed, state.botId
//   — and returns one hidden integer bid, or null to pass. A bid wins only when
//   cost < bid <= ceiling and capacityLeft >= size; the lowest valid bid wins.
//   To add a bot: write such an object, push it into REFERENCE_BOTS, done.
//   Bots must be deterministic: derive any randomness from state.seed (see
//   Zufall-fix), never from Math.random or the clock, or replays stop matching.

import { mulberry32 } from "./duel-engine.js";

/** Clamp a desired bid into the valid window, or pass when no valid bid exists. */
export function clampBid(desired, state) {
  const { size, ceiling, cost } = state.order;
  if (state.capacityLeft < size) return null;
  if (ceiling <= cost) return null;
  return Math.max(cost + 1, Math.min(ceiling, Math.round(desired)));
}

/** Sprint — bids cost+1 to win volume; burns capacity fast, profits thin. */
export const sprintBot = {
  id: "sprint",
  name: "Sprint",
  color: "#ffb020",
  blurb: "Bids cost+1 on everything it can carry. Wins volume, earns crumbs.",
  bid(state) {
    return clampBid(state.order.cost + 1, state);
  },
};

/** Marge — bids for margin: keeps about two thirds of the headroom, passes thin orders. */
export const margeBot = {
  id: "marge",
  name: "Marge",
  color: "#2dd4bf",
  blurb: "Bids for margin, passes orders whose ceiling barely clears cost.",
  bid(state) {
    const { ceiling, cost } = state.order;
    if (ceiling - cost < 4) return null;
    return clampBid(cost + Math.ceil((ceiling - cost) * 0.68), state);
  },
};

/**
 * Taktik — adapts to remaining capacity and orders left. When capacity is plentiful
 * relative to the orders remaining it bids low to spend it; when capacity is scarce
 * it protects it and only takes orders at a healthy margin.
 */
export function makeTaktikBot({ id, name, blurb, adaptivity }) {
  return {
    id,
    name,
    color: "#f472b6",
    blurb,
    bid(state) {
      const { size, ceiling, cost } = state.order;
      if (state.capacityLeft < size || ceiling <= cost) return null;
      const capacityPerOrder = state.capacityLeft / Math.max(1, state.ordersLeft);
      // scarcity 0 = capacity to burn, 1 = every unit must pay.
      const scarcity = Math.max(0, Math.min(1, 1 - capacityPerOrder / 2.2));
      const marginShare = 0.18 + adaptivity * scarcity * 0.62;
      const perUnit = (ceiling - cost) / size;
      if (scarcity > 0.72 && perUnit < 1.6 && state.ordersLeft > 4) return null;
      return clampBid(cost + Math.max(1, Math.round((ceiling - cost) * marginShare)), state);
    },
  };
}

export const taktikV1Bot = makeTaktikBot({
  id: "taktik-v1",
  name: "Taktik v1",
  blurb: "First version: barely adapts — a near-fixed margin on every order.",
  adaptivity: 0.25,
});

export const taktikV2Bot = makeTaktikBot({
  id: "taktik-v2",
  name: "Taktik v2",
  blurb: "Current version: reads capacity vs orders left, protects scarce units.",
  adaptivity: 1,
});

/** Zufall-fix — seeded pseudo-random: wild bids, but the same seed replays exactly. */
export const zufallFixBot = {
  id: "zufall-fix",
  name: "Zufall-fix",
  color: "#a78bfa",
  blurb: "Seeded pseudo-random bids. Chaotic to face, perfectly replayable.",
  bid(state) {
    const { ceiling, cost } = state.order;
    if (ceiling <= cost) return null;
    const random = mulberry32(
      `zufall:${state.seed}:${state.leg}:${state.orderIndex}:${state.capacityLeft}`,
    );
    if (random() < 0.12) return null;
    return clampBid(cost + 1 + Math.floor(random() * (ceiling - cost)), state);
  },
};

/** Wache — the guard: only bids when the margin per capacity unit is worth it. */
export const wacheBot = {
  id: "wache",
  name: "Wache",
  color: "#60a5fa",
  blurb: "Guards its 24 units; bids only when profit per unit clears its bar.",
  bid(state) {
    const { size, ceiling, cost } = state.order;
    const late = state.ordersLeft <= 6;
    const bar = late ? 0.8 : 2.1;
    if ((ceiling - cost) / size < bar) return null;
    return clampBid(cost + Math.ceil((ceiling - cost) * (late ? 0.3 : 0.55)), state);
  },
};

/** Endspurt — hoards capacity early, then sprints through the closing orders. */
export const endspurtBot = {
  id: "endspurt",
  name: "Endspurt",
  color: "#34d399",
  blurb: "Passes early bargains, spends everything in the final third.",
  bid(state) {
    const { ceiling, cost } = state.order;
    if (state.ordersLeft > 18 && ceiling - cost < 9) return null;
    if (state.ordersLeft > 10) return clampBid(cost + Math.ceil((ceiling - cost) * 0.5), state);
    return clampBid(cost + 1, state);
  },
};

/** Every built-in bot, in leaderboard order. Add yours here to enter it everywhere. */
export const REFERENCE_BOTS = [
  sprintBot,
  margeBot,
  taktikV2Bot,
  zufallFixBot,
  wacheBot,
  endspurtBot,
];

/** Bots offered in the version comparison, including the older Taktik v1. */
export const COMPARABLE_BOTS = [taktikV1Bot, taktikV2Bot, ...REFERENCE_BOTS.filter((b) => b.id !== "taktik-v2")];

export function botById(id) {
  return COMPARABLE_BOTS.find((bot) => bot.id === id) ?? REFERENCE_BOTS[0];
}
