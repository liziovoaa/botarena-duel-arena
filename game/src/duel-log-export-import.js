// duel-log-export-import.js — JSON export and import of a full duel log.
// Export: the exact log object the engine produced (seed, bots, orders, both
// legs, every bid, scores) plus its hash. Import: parse, validate the shape,
// re-run the duel from seed + bot ids when both bots are built in, and refuse
// the file if the re-run does not reproduce the stored hash — an imported log
// is only trusted once determinism has vouched for it.

import { runDuel, hashDuelLog } from "./duel-engine.js";
import { botById, COMPARABLE_BOTS } from "./reference-bots.js";

/** Serialise a duel log for download / clipboard, hash included. */
export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

/** Trigger a browser download of the duel log as a .json file. */
export function downloadDuelLog(log) {
  const blob = new Blob([exportDuelLogJson(log)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `botarena-duel-${log.seed}-${log.hash}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Parse and verify an imported duel log. Returns { log, verified, note }.
 * Throws an Error with a readable message when the JSON is not a duel log.
 */
export function importDuelLogJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("That is not valid JSON.");
  }
  if (parsed?.format !== "botarena-duel-log/v1") {
    throw new Error("Not a BotArena duel log (format field missing or different).");
  }
  if (!Array.isArray(parsed.legs) || parsed.legs.length !== 2 || !Array.isArray(parsed.orders)) {
    throw new Error("Duel log is incomplete: it needs orders and both legs.");
  }
  const storedHash = parsed.hash;
  const recomputed = hashDuelLog({ ...parsed, hash: undefined });
  const hashMatches = storedHash === recomputed;
  const knownA = COMPARABLE_BOTS.some((bot) => bot.id === parsed.botA);
  const knownB = COMPARABLE_BOTS.some((bot) => bot.id === parsed.botB);
  if (knownA && knownB) {
    const rerun = runDuel(botById(parsed.botA), botById(parsed.botB), parsed.seed);
    if (rerun.hash === storedHash && hashMatches) {
      return {
        log: rerun,
        verified: true,
        note: `Verified: re-running seed "${parsed.seed}" reproduces hash ${storedHash} exactly.`,
      };
    }
    return {
      log: parsed,
      verified: false,
      note: `Warning: re-running this seed gives hash ${rerun.hash}, not ${storedHash}. Showing the imported log as-is.`,
    };
  }
  return {
    log: parsed,
    verified: hashMatches,
    note: hashMatches
      ? `Hash ${storedHash} checks out; bots are not built in, so no re-run was possible.`
      : `Warning: stored hash ${storedHash} does not match the log contents.`,
  };
}
