// league-and-compare.js — round-robin leaderboard and the version comparison.
// Both are computed live from the duel engine on fixed seed sets, never stored:
// change a bot and the table you see is the table its new bids earn.

import { runDuel, duelRowsFromA } from "./duel-engine.js";
import { REFERENCE_BOTS } from "./reference-bots.js";

/** Seeds the leaderboard is played on — shown on screen so anyone can re-run it. */
export const LEAGUE_SEEDS = ["league-1", "league-2", "league-3", "league-4", "league-5"];

/**
 * Round-robin of all built-in bots: every pair plays a full duel (30 orders,
 * seats swapped) on every league seed, in both seat orders. Wins, draws,
 * losses, league points (3 per win, 1 per draw) and average duel score.
 */
export function computeLeaderboard(bots = REFERENCE_BOTS, seeds = LEAGUE_SEEDS) {
  const table = new Map(
    bots.map((bot) => [
      bot.id,
      { bot, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0, ordersWon: 0 },
    ]),
  );
  const pairResults = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        for (const [a, b] of [
          [bots[i], bots[j]],
          [bots[j], bots[i]],
        ]) {
          const log = runDuel(a, b, seed);
          const rowA = table.get(a.id);
          const rowB = table.get(b.id);
          rowA.played += 1;
          rowB.played += 1;
          rowA.scoreSum += log.scoreA;
          rowB.scoreSum += log.scoreB;
          rowA.ordersWon += log.legs[0].wonSeatOne + log.legs[1].wonSeatTwo;
          rowB.ordersWon += log.legs[0].wonSeatTwo + log.legs[1].wonSeatOne;
          if (log.winnerBot === a.id) {
            rowA.wins += 1;
            rowB.losses += 1;
            rowA.points += 3;
          } else if (log.winnerBot === b.id) {
            rowB.wins += 1;
            rowA.losses += 1;
            rowB.points += 3;
          } else {
            rowA.draws += 1;
            rowB.draws += 1;
            rowA.points += 1;
            rowB.points += 1;
          }
          pairResults.push({ a: a.id, b: b.id, seed, scoreA: log.scoreA, scoreB: log.scoreB });
        }
      }
    }
  }
  const rows = [...table.values()]
    .map((row) => ({ ...row, averageScore: row.scoreSum / Math.max(1, row.played) }))
    .sort(
      (x, y) =>
        y.points - x.points || y.averageScore - x.averageScore || x.bot.name.localeCompare(y.bot.name),
    );
  return { rows, pairResults, seeds, duelsPlayed: pairResults.length };
}

/** Seeds the version comparison is played on — identical tasks for X and Y. */
export const COMPARE_SEEDS = ["compare-1", "compare-2", "compare-3"];

/**
 * Version comparison: bot X and bot Y each face the same three opponents on the
 * same seeds. Reports the score difference per opponent and lists every order
 * where the outcome changed between the two versions (different winner, or the
 * version's own profit on that order changed) — the regression list a developer
 * actually reads after tweaking a bidding rule.
 */
export function compareBotVersions(botX, botY, opponents, seeds = COMPARE_SEEDS) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  for (const opponent of opponents) {
    let scoreX = 0;
    let scoreY = 0;
    let winsX = 0;
    let winsY = 0;
    for (const seed of seeds) {
      const logX = runDuel(botX, opponent, seed);
      const logY = runDuel(botY, opponent, seed);
      scoreX += logX.scoreA;
      scoreY += logY.scoreA;
      if (logX.winnerBot === botX.id) winsX += 1;
      if (logY.winnerBot === botY.id) winsY += 1;
      const rowsX = duelRowsFromA(logX);
      const rowsY = duelRowsFromA(logY);
      for (let k = 0; k < rowsX.length; k++) {
        const rx = rowsX[k];
        const ry = rowsY[k];
        const profitX = rx.winnerBot === botX.id ? rx.profit : 0;
        const profitY = ry.winnerBot === botY.id ? ry.profit : 0;
        const winnerChanged =
          (rx.winnerBot === botX.id) !== (ry.winnerBot === botY.id) ||
          (rx.winnerBot === opponent.id) !== (ry.winnerBot === opponent.id);
        if (winnerChanged || profitX !== profitY) {
          changedOrders.push({
            opponent: opponent.name,
            seed,
            leg: rx.leg,
            index: rx.index,
            size: rx.size,
            ceiling: rx.ceiling,
            bidX: rx.bidA,
            bidY: ry.bidA,
            profitX,
            profitY,
            delta: profitY - profitX,
          });
        }
      }
    }
    totalX += scoreX;
    totalY += scoreY;
    perOpponent.push({ opponent, scoreX, scoreY, winsX, winsY, duels: seeds.length });
  }
  changedOrders.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return { botX, botY, opponents, seeds, perOpponent, totalX, totalY, changedOrders };
}
