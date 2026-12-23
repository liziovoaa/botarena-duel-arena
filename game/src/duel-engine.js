// duel-engine.js — the real BotArena engine: seeded orders, sealed bids, seat swap, log hash.
// Rules implemented exactly: 30 delivery orders per leg, each order needs 1-5 capacity
// units and pays at most a ceiling of 8-28 points. Each bot starts every leg with 24
// capacity units. A bid is a hidden integer (or a pass); it is valid only when it is
// strictly above the bot's cost (3 points per capacity unit), not above the ceiling,
// and the bot still has enough capacity. The lowest valid bid wins the order; on equal
// bids the fixed seat priority decides (Seat 1 wins ties). The winner spends the
// capacity and earns bid minus cost. The same 30 orders are played twice with the
// seats swapped, so each bot holds Seat 1 for exactly one leg. Higher total wins.

export const ORDERS_PER_LEG = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const MIN_CEILING = 8;
export const MAX_CEILING = 28;

/** Hash a seed string to a uint32 (FNV-1a), so seeds can be words like "final-7". */
export function seedToUint32(seed) {
  const text = String(seed ?? "botarena");
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Deterministic PRNG (mulberry32): same seed, same stream, on every machine. */
export function mulberry32(seed) {
  let state = seedToUint32(seed);
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A short, stable hash of any JSON-able value: 8 hex chars, shown on the replay screen. */
export function hashDuelLog(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b) >>> 0;
  }
  return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).slice(0, 12);
}

/**
 * Generate the 30 orders for a seed. Sizes are 1-5 units; ceilings land in 8-28.
 * Most ceilings leave room above cost, a few are deliberately tight so that passing
 * (or a bid above cost being impossible) is a real decision, never a scripted one.
 */
export function generateOrders(seed) {
  const random = mulberry32(`orders:${seed}`);
  const orders = [];
  for (let index = 0; index < ORDERS_PER_LEG; index++) {
    const size = 1 + Math.floor(random() * 5);
    const cost = size * COST_PER_UNIT;
    const tight = random() < 0.14;
    let ceiling;
    if (tight) {
      ceiling = Math.max(MIN_CEILING, cost + Math.floor(random() * 3) - 1);
    } else {
      const headroom = 3 + Math.floor(random() * 14);
      ceiling = Math.min(MAX_CEILING, Math.max(MIN_CEILING, cost + headroom));
    }
    orders.push({ index, size, ceiling, cost });
  }
  return orders;
}

/** Why a bid counts or does not. Returns { valid, reason } with a judge-readable reason. */
export function judgeBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: "passed" };
  if (!Number.isInteger(bid)) return { valid: false, reason: "bid was not an integer" };
  if (capacityLeft < order.size) {
    return { valid: false, reason: `only ${capacityLeft} capacity left, order needs ${order.size}` };
  }
  if (bid <= order.cost) {
    return { valid: false, reason: `bid ${bid} is not above cost ${order.cost}` };
  }
  if (bid > order.ceiling) {
    return { valid: false, reason: `bid ${bid} is above the ceiling ${order.ceiling}` };
  }
  return { valid: true, reason: "valid bid" };
}

/**
 * The visible state a bot may use — exactly what the brief allows: the order size,
 * the price ceiling, its own remaining capacity, plus bookkeeping about itself
 * (orders left, own score, leg, seat). Never the opponent's hidden bid.
 */
export function visibleStateFor({ order, capacityLeft, score, leg, seat, botId, seed }) {
  return {
    seed: String(seed),
    botId,
    leg,
    seat,
    orderIndex: order.index,
    ordersLeft: ORDERS_PER_LEG - order.index,
    order: { size: order.size, ceiling: order.ceiling, cost: order.cost },
    capacityLeft,
    score,
  };
}

/** Play one leg: `seatOne` holds tie priority, `seatTwo` bids against it. */
export function playLeg({ orders, seatOne, seatTwo, leg, seed }) {
  const sides = [
    { bot: seatOne, seat: 1, capacityLeft: START_CAPACITY, score: 0, won: 0 },
    { bot: seatTwo, seat: 2, capacityLeft: START_CAPACITY, score: 0, won: 0 },
  ];
  const rows = [];
  for (const order of orders) {
    const bids = sides.map((side) =>
      side.bot.bid(
        visibleStateFor({
          order,
          capacityLeft: side.capacityLeft,
          score: side.score,
          leg,
          seat: side.seat,
          botId: side.bot.id,
          seed,
        }),
      ),
    );
    const judged = bids.map((bid, i) => judgeBid(bid, order, sides[i].capacityLeft));
    let winner = -1;
    let why;
    if (judged[0].valid && judged[1].valid) {
      if (bids[0] < bids[1]) {
        winner = 0;
        why = `${seatOne.name} bid lower (${bids[0]} < ${bids[1]}), so the sealed bid takes the order.`;
      } else if (bids[1] < bids[0]) {
        winner = 1;
        why = `${seatTwo.name} bid lower (${bids[1]} < ${bids[0]}), so the sealed bid takes the order.`;
      } else {
        winner = 0;
        why = `Equal bids at ${bids[0]}: fixed seat priority gives the order to Seat 1 (${seatOne.name}).`;
      }
    } else if (judged[0].valid || judged[1].valid) {
      winner = judged[0].valid ? 0 : 1;
      const loser = 1 - winner;
      why = `Only ${sides[winner].bot.name} made a valid bid; ${sides[loser].bot.name} ${judged[loser].reason}.`;
    } else {
      why = `No valid bid (${seatOne.name} ${judged[0].reason}; ${seatTwo.name} ${judged[1].reason}), so the order goes to nobody.`;
    }
    let profit = 0;
    if (winner >= 0) {
      profit = bids[winner] - order.cost;
      sides[winner].capacityLeft -= order.size;
      sides[winner].score += profit;
      sides[winner].won += 1;
    }
    rows.push({
      leg,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      seatOneBot: seatOne.id,
      seatTwoBot: seatTwo.id,
      bidSeatOne: bids[0] ?? null,
      bidSeatTwo: bids[1] ?? null,
      validSeatOne: judged[0].valid,
      validSeatTwo: judged[1].valid,
      winnerBot: winner >= 0 ? sides[winner].bot.id : null,
      winnerSeat: winner >= 0 ? sides[winner].seat : null,
      profit,
      capacitySeatOne: sides[0].capacityLeft,
      capacitySeatTwo: sides[1].capacityLeft,
      scoreSeatOne: sides[0].score,
      scoreSeatTwo: sides[1].score,
      why,
    });
  }
  return {
    leg,
    seatOneBot: seatOne.id,
    seatTwoBot: seatTwo.id,
    rows,
    scoreSeatOne: sides[0].score,
    scoreSeatTwo: sides[1].score,
    capacitySeatOne: sides[0].capacityLeft,
    capacitySeatTwo: sides[1].capacityLeft,
    wonSeatOne: sides[0].won,
    wonSeatTwo: sides[1].won,
  };
}

/**
 * A full duel: the same 30 orders twice, seats swapped. Bot A is Seat 1 in leg 1,
 * bot B is Seat 1 in leg 2, capacity resets to 24 for both in each leg.
 * Same seed + same bots => byte-identical log, sealed by `hash`.
 */
export function runDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const leg1 = playLeg({ orders, seatOne: botA, seatTwo: botB, leg: 1, seed });
  const leg2 = playLeg({ orders, seatOne: botB, seatTwo: botA, leg: 2, seed });
  const scoreA = leg1.scoreSeatOne + leg2.scoreSeatTwo;
  const scoreB = leg1.scoreSeatTwo + leg2.scoreSeatOne;
  const log = {
    format: "botarena-duel-log/v1",
    seed: String(seed),
    botA: botA.id,
    botB: botB.id,
    rules: {
      ordersPerLeg: ORDERS_PER_LEG,
      startCapacity: START_CAPACITY,
      costPerUnit: COST_PER_UNIT,
      tiePriority: "Seat 1",
      legs: "same 30 orders twice, seats swapped",
    },
    orders,
    legs: [leg1, leg2],
    scoreA,
    scoreB,
    winnerBot: scoreA > scoreB ? botA.id : scoreB > scoreA ? botB.id : null,
  };
  log.hash = hashDuelLog({ ...log, hash: undefined });
  return log;
}

/** Flatten a duel log to 60 rows annotated from bot A's point of view (for the UI). */
export function duelRowsFromA(log) {
  const rows = [];
  for (const leg of log.legs) {
    for (const row of leg.rows) {
      const aIsSeatOne = row.seatOneBot === log.botA;
      rows.push({
        ...row,
        bidA: aIsSeatOne ? row.bidSeatOne : row.bidSeatTwo,
        bidB: aIsSeatOne ? row.bidSeatTwo : row.bidSeatOne,
        capacityA: aIsSeatOne ? row.capacitySeatOne : row.capacitySeatTwo,
        capacityB: aIsSeatOne ? row.capacitySeatTwo : row.capacitySeatOne,
        legScoreA: aIsSeatOne ? row.scoreSeatOne : row.scoreSeatTwo,
        legScoreB: aIsSeatOne ? row.scoreSeatTwo : row.scoreSeatOne,
      });
    }
  }
  // Running duel totals across both legs.
  let runA = 0;
  let runB = 0;
  let prevLeg = 1;
  let legBaseA = 0;
  let legBaseB = 0;
  for (const row of rows) {
    if (row.leg !== prevLeg) {
      legBaseA = runA;
      legBaseB = runB;
      prevLeg = row.leg;
    }
    runA = legBaseA + row.legScoreA;
    runB = legBaseB + row.legScoreB;
    row.totalA = runA;
    row.totalB = runB;
  }
  return rows;
}
