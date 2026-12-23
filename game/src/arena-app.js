// arena-app.js — the five BotArena screens, all driven by the real duel engine:
//   Arena      live duel, order by order, play / pause / step back / step forward
//   Replay     any finished duel from its seed, big seed + log hash, why each order fell
//   Leaderboard round-robin of every built-in bot (both seat orders, five seeds)
//   Compare    version X vs version Y against the same three opponents, same seeds
//   Developer  the bot interface, how to add a bot, duel-log JSON export / import
// URL parameters (?screen=replay&seed=final-7&step=23) open any screen at any
// order, which is also how the entry screenshots are captured from the real app.

import { runDuel, duelRowsFromA } from "./duel-engine.js";
import { REFERENCE_BOTS, COMPARABLE_BOTS, botById } from "./reference-bots.js";
import { computeLeaderboard, compareBotVersions, LEAGUE_SEEDS, COMPARE_SEEDS } from "./league-and-compare.js";
import { exportDuelLogJson, downloadDuelLog, importDuelLogJson } from "./duel-log-export-import.js";

const SCREENS = [
  ["arena", "Arena"],
  ["replay", "Replay"],
  ["leaderboard", "Leaderboard"],
  ["compare", "Compare"],
  ["developer", "Developer"],
];

const params = new URLSearchParams(location.search);
const state = {
  screen: params.get("screen") || "arena",
  botA: params.get("a") || "taktik-v2",
  botB: params.get("b") || "marge",
  seed: params.get("seed") || "arena-3",
  step: clampStep(Number(params.get("step") ?? 38)),
  playing: false,
  timer: null,
  compareX: params.get("x") || "taktik-v1",
  compareY: params.get("y") || "taktik-v2",
  importNote: "",
  importedLog: null,
};

function clampStep(step) {
  return Math.max(0, Math.min(60, Number.isFinite(step) ? Math.round(step) : 0));
}

function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function botOptions(selectedId, bots = REFERENCE_BOTS) {
  return bots
    .map((bot) => `<option value="${bot.id}"${bot.id === selectedId ? " selected" : ""}>${esc(bot.name)}</option>`)
    .join("");
}

function currentLog() {
  return runDuel(botById(state.botA), botById(state.botB), state.seed);
}

function bidHtml(bid, won) {
  if (bid === null || bid === undefined) {
    return `<div class="bid pass"><div class="bidlabel">Sealed bid</div><div class="bidvalue">PASS</div></div>`;
  }
  return `<div class="bid"><div class="bidlabel">Sealed bid${won ? " · wins" : ""}</div><div class="bidvalue">${bid}</div></div>`;
}

function capacityHtml(bot, capacityLeft) {
  const pct = Math.round((capacityLeft / 24) * 100);
  return `<div class="capbar"><div class="capfill" style="width:${pct}%;background:${bot.color}"></div></div>
    <div class="captext">Capacity left: ${capacityLeft} / 24 units</div>`;
}

function botCardHtml(bot, { score, bid, won, capacityLeft, seat }) {
  return `<section class="card botcard${won ? " winner" : ""}">
    <div class="legpill">Seat ${seat}${seat === 1 ? " · tie priority" : ""}</div>
    <div class="botname" style="color:${bot.color}">${esc(bot.name)}</div>
    <div class="botblurb">${esc(bot.blurb)}</div>
    <div class="bigscore">${score}</div>
    <div class="scorelabel">Duel score</div>
    ${bidHtml(bid, won)}
    ${capacityHtml(bot, capacityLeft)}
  </section>`;
}

function controlsHtml(log) {
  return `<div class="controls">
    <label>Bot A<select id="botA">${botOptions(state.botA)}</select></label>
    <label>Bot B<select id="botB">${botOptions(state.botB)}</select></label>
    <label>Seed<input type="text" id="seed" value="${esc(state.seed)}"></label>
    <button class="btn primary" id="newDuel">Run duel</button>
    <div class="seedhash">
      <div class="seed">seed ${esc(log.seed)}</div>
      <div class="hash">log hash ${log.hash}</div>
    </div>
  </div>`;
}

function historyTableHtml(rows, step, botA, botB, limit = 7) {
  const shown = rows.slice(Math.max(0, step - limit), step);
  if (!shown.length) return `<p class="note">No orders played yet — press Play or Step.</p>`;
  const body = shown
    .map((row, i) => {
      const isCurrent = Math.max(0, step - limit) + i === step - 1;
      const winnerName =
        row.winnerBot === botA.id ? botA.name : row.winnerBot === botB.id ? botB.name : "— nobody";
      return `<tr${isCurrent ? ' class="current"' : ""}>
        <td>L${row.leg} #${row.index + 1}</td><td>${row.size} units</td><td>ceiling ${row.ceiling}</td>
        <td>${row.bidA ?? "pass"}</td><td>${row.bidB ?? "pass"}</td>
        <td class="win">${esc(winnerName)}${row.profit ? ` +${row.profit}` : ""}</td>
        <td>${row.totalA} : ${row.totalB}</td><td>${row.capacityA} / ${row.capacityB}</td></tr>`;
    })
    .join("");
  return `<table><thead><tr><th>Order</th><th>Size</th><th>Ceiling</th>
    <th>${esc(botA.name)} bid</th><th>${esc(botB.name)} bid</th><th>Winner</th>
    <th>Score</th><th>Capacity A/B</th></tr></thead><tbody>${body}</tbody></table>`;
}

function rulesStripHtml() {
  return `<div class="rules-strip">
    <span>30 orders × 2 legs, seats swapped</span><span>24 capacity each leg</span>
    <span>cost = 3 / unit</span><span>valid bid: cost &lt; bid ≤ ceiling (8–28)</span>
    <span>lowest valid bid wins</span><span>equal bids → Seat 1</span>
    <span>winner earns bid − cost</span></div>`;
}

function renderArena(root) {
  const botA = botById(state.botA);
  const botB = botById(state.botB);
  const log = currentLog();
  const rows = duelRowsFromA(log);
  const step = state.step;
  const row = step > 0 ? rows[step - 1] : null;
  const next = step < 60 ? rows[step] : null;
  const focus = row ?? next;
  const scoreA = row ? row.totalA : 0;
  const scoreB = row ? row.totalB : 0;
  const capA = row ? row.capacityA : 24;
  const capB = row ? row.capacityB : 24;
  const seatOfA = focus && focus.leg === 1 ? 1 : 2;
  const finished = step >= 60;
  const verdict = finished
    ? log.winnerBot
      ? `${esc(botById(log.winnerBot).name)} wins the duel ${log.scoreA} : ${log.scoreB}.`
      : `Draw, ${log.scoreA} : ${log.scoreB}.`
    : row
      ? row.why
      : "Both bots are sealed and ready. Press Play to reveal the bids order by order.";
  root.innerHTML = `
    ${controlsHtml(log)}
    <div class="versus">
      ${botCardHtml(botA, { score: scoreA, bid: row?.bidA, won: row?.winnerBot === botA.id, capacityLeft: capA, seat: seatOfA })}
      <section class="card ordercard">
        <div class="orderkicker">Live duel · step ${step} of 60 orders revealed</div>
        <div class="ordertitle">${finished ? "Duel complete" : `Leg ${focus.leg} · Order #${focus.index + 1}`}</div>
        <div class="legpill">${focus.leg === 1 ? `${esc(botA.name)} holds Seat 1` : `Seats swapped — ${esc(botB.name)} holds Seat 1`}</div>
        <div class="ordergrid">
          <div class="stat"><div class="v">${focus.size}</div><div class="k">Capacity units</div></div>
          <div class="stat"><div class="v">${focus.ceiling}</div><div class="k">Price ceiling</div></div>
          <div class="stat"><div class="v">${focus.cost}</div><div class="k">Cost (3/unit)</div></div>
        </div>
        <div class="why">${esc(verdict)}</div>
        <div class="transport">
          <button class="btn" id="stepBack">◀ Step back</button>
          <button class="btn primary" id="playPause">${state.playing ? "Pause" : "▶ Play"}</button>
          <button class="btn" id="stepForward">Step ▶</button>
          <button class="btn" id="restart">Restart</button>
          <div class="progress"><div style="width:${(step / 60) * 100}%"></div></div>
          <strong>${step}/60</strong>
        </div>
      </section>
      ${botCardHtml(botB, { score: scoreB, bid: row?.bidB, won: row?.winnerBot === botB.id, capacityLeft: capB, seat: seatOfA === 1 ? 2 : 1 })}
    </div>
    <section class="card" style="margin-top:14px">${historyTableHtml(rows, step, botA, botB)}</section>
    ${rulesStripHtml()}`;
  wireDuelControls(root);
  root.querySelector("#stepBack").onclick = () => setStep(step - 1);
  root.querySelector("#stepForward").onclick = () => setStep(step + 1);
  root.querySelector("#restart").onclick = () => setStep(0);
  root.querySelector("#playPause").onclick = togglePlay;
}

function renderReplay(root) {
  const log = state.importedLog ?? currentLog();
  const botA = botById(log.botA);
  const botB = botById(log.botB);
  const rows = duelRowsFromA(log);
  const step = Math.max(1, state.step);
  const row = rows[step - 1];
  const winnerName = row.winnerBot ? botById(row.winnerBot).name : "nobody";
  root.innerHTML = `
    <h2 class="screen-title">Replay — every order, explained</h2>
    <p class="screen-sub">Open any finished duel from its seed and step through all 60 orders
      (30 orders, then the same 30 with seats swapped). Same seed + same bots = same log, always.</p>
    ${controlsHtml(log)}
    <div class="grid2">
      <section class="card">
        <div class="seedhash-label">Seed</div><div class="bigseed">${esc(log.seed)}</div>
        <div class="seedhash-label" style="margin-top:8px">Duel-log hash</div><div class="bighash">${log.hash}</div>
        <p class="note" style="margin-top:12px">${esc(botA.name)} vs ${esc(botB.name)} ·
          final score <strong>${log.scoreA} : ${log.scoreB}</strong> ·
          ${log.winnerBot ? `${esc(botById(log.winnerBot).name)} wins` : "draw"}.
          ${state.importNote ? esc(state.importNote) : ""}</p>
        <div class="transport">
          <button class="btn" id="stepBack">◀ Prev order</button>
          <button class="btn" id="stepForward">Next order ▶</button>
          <button class="btn" id="exportLog">Export log JSON</button>
        </div>
        <input type="range" id="scrub" min="1" max="60" value="${step}" aria-label="Order">
      </section>
      <section class="card">
        <div class="orderkicker">Leg ${row.leg} · Order #${row.index + 1} of 30 · step ${step}/60</div>
        <div class="ordertitle">${row.size} units · ceiling ${row.ceiling} · cost ${row.cost}</div>
        <table><tbody>
          <tr><td><strong style="color:${botA.color}">${esc(botA.name)}</strong> (Seat ${row.leg === 1 ? 1 : 2})</td>
              <td>bid ${row.bidA ?? "pass"}</td><td>capacity left ${row.capacityA}</td><td>score ${row.totalA}</td></tr>
          <tr><td><strong style="color:${botB.color}">${esc(botB.name)}</strong> (Seat ${row.leg === 1 ? 2 : 1})</td>
              <td>bid ${row.bidB ?? "pass"}</td><td>capacity left ${row.capacityB}</td><td>score ${row.totalB}</td></tr>
        </tbody></table>
        <div class="why"><strong>Why:</strong> ${esc(row.why)}
          ${row.profit ? ` Winner earns ${row.profit} points (bid − cost) and spends ${row.size} capacity.` : ""}
          Order goes to <strong>${esc(winnerName)}</strong>.</div>
      </section>
    </div>
    <section class="card" style="margin-top:14px">${historyTableHtml(rows, step, botA, botB, 8)}</section>`;
  wireDuelControls(root);
  root.querySelector("#stepBack").onclick = () => setStep(step - 1);
  root.querySelector("#stepForward").onclick = () => setStep(step + 1);
  root.querySelector("#scrub").oninput = (event) => setStep(Number(event.target.value));
  root.querySelector("#exportLog").onclick = () => downloadDuelLog(log);
}

function renderLeaderboard(root) {
  const { rows, seeds, duelsPlayed } = computeLeaderboard();
  const body = rows
    .map(
      (row, i) => `<tr${i === 0 ? ' class="rank1"' : ""}>
        <td><strong>${i + 1}</strong></td>
        <td><strong style="color:${row.bot.color}">${esc(row.bot.name)}</strong><br>
            <span class="note">${esc(row.bot.blurb)}</span></td>
        <td>${row.played}</td><td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td>
        <td><strong>${row.points}</strong></td>
        <td>${row.averageScore.toFixed(1)}</td><td>${row.ordersWon}</td></tr>`,
    )
    .join("");
  root.innerHTML = `
    <h2 class="screen-title">Leaderboard — round-robin of all built-in bots</h2>
    <p class="screen-sub">Every pair plays a full duel (30 orders, seats swapped) on each of the seeds
      ${seeds.map(esc).join(", ")}, in both seat orders — ${duelsPlayed} duels, computed live from the engine.
      League points: 3 per win, 1 per draw.</p>
    <section class="card"><table>
      <thead><tr><th>#</th><th>Bot</th><th>Played</th><th>Won</th><th>Drawn</th><th>Lost</th>
      <th>League points</th><th>Avg duel score</th><th>Orders won</th></tr></thead>
      <tbody>${body}</tbody></table></section>
    ${rulesStripHtml()}`;
}

function renderCompare(root) {
  const botX = botById(state.compareX);
  const botY = botById(state.compareY);
  const opponents = ["sprint", "marge", "zufall-fix"].map(botById);
  const result = compareBotVersions(botX, botY, opponents);
  const delta = result.totalY - result.totalX;
  const perOpponent = result.perOpponent
    .map(
      (row) => `<tr><td><strong style="color:${row.opponent.color}">${esc(row.opponent.name)}</strong></td>
        <td>${row.scoreX} (${row.winsX}/${row.duels} won)</td>
        <td>${row.scoreY} (${row.winsY}/${row.duels} won)</td>
        <td class="${row.scoreY - row.scoreX >= 0 ? "delta-pos" : "delta-neg"}">
          ${row.scoreY - row.scoreX >= 0 ? "+" : ""}${row.scoreY - row.scoreX}</td></tr>`,
    )
    .join("");
  const changed = result.changedOrders
    .slice(0, 9)
    .map(
      (row) => `<tr><td>${esc(row.opponent)}</td><td>${esc(row.seed)}</td>
        <td>L${row.leg} #${row.index + 1}</td><td>${row.size}u · ceil ${row.ceiling}</td>
        <td>${row.bidX ?? "pass"} → ${row.bidY ?? "pass"}</td>
        <td>${row.profitX} → ${row.profitY}</td>
        <td class="${row.delta >= 0 ? "delta-pos" : "delta-neg"}">${row.delta >= 0 ? "+" : ""}${row.delta}</td></tr>`,
    )
    .join("");
  root.innerHTML = `
    <h2 class="screen-title">Version comparison — same opponents, same seeds</h2>
    <p class="screen-sub">Two versions of a bot face Sprint, Marge and Zufall-fix on seeds
      ${COMPARE_SEEDS.map(esc).join(", ")}. Identical tasks, so every point of difference is the bidding rule.</p>
    <div class="controls">
      <label>Version X<select id="compareX">${botOptions(state.compareX, COMPARABLE_BOTS)}</select></label>
      <label>Version Y<select id="compareY">${botOptions(state.compareY, COMPARABLE_BOTS)}</select></label>
      <div class="seedhash"><div class="seed">${esc(botY.name)} ${delta >= 0 ? "+" : ""}${delta} pts</div>
      <div class="hash">total ${result.totalX} → ${result.totalY} over ${result.perOpponent.length * COMPARE_SEEDS.length} duels each</div></div>
    </div>
    <div class="grid2">
      <section class="card"><table>
        <thead><tr><th>Opponent</th><th>${esc(botX.name)}</th><th>${esc(botY.name)}</th><th>Difference</th></tr></thead>
        <tbody>${perOpponent}</tbody></table>
        <p class="note" style="margin-top:10px">${esc(botX.blurb)}<br>${esc(botY.blurb)}</p></section>
      <section class="card">
        <div class="orderkicker">Orders where the result changed (${result.changedOrders.length} in all, biggest first)</div>
        <table><thead><tr><th>Vs</th><th>Seed</th><th>Order</th><th>Task</th><th>Bid X → Y</th>
        <th>Profit X → Y</th><th>Δ</th></tr></thead><tbody>${changed}</tbody></table>
      </section>
    </div>
    <div class="devstrip"><strong>Developer:</strong>
      <span>a bot is <code>bid(state) → integer | null</code></span>
      <button class="btn" id="gotoDev">Bot interface + log export / import</button></div>`;
  root.querySelector("#compareX").onchange = (e) => { state.compareX = e.target.value; render(); };
  root.querySelector("#compareY").onchange = (e) => { state.compareY = e.target.value; render(); };
  root.querySelector("#gotoDev").onclick = () => { state.screen = "developer"; render(); };
}

function renderDeveloper(root) {
  const log = currentLog();
  root.innerHTML = `
    <h2 class="screen-title">Developer — write a bot, export a duel</h2>
    <p class="screen-sub">A bot is a JavaScript function that receives the visible state and returns
      one hidden integer bid, or null to pass. It never sees the opponent's bid.</p>
    <div class="grid2">
      <section class="card">
        <div class="orderkicker">The bot interface</div>
        <pre>export const myBot = {
  id: "my-bot",
  name: "My Bot",
  blurb: "What it tries to do.",
  bid(state) {
    // state.order        { size, ceiling, cost }
    // state.capacityLeft your units left (starts 24)
    // state.ordersLeft   orders left in this leg
    // state.score, state.leg, state.seat, state.seed
    const { size, ceiling, cost } = state.order;
    if (state.capacityLeft &lt; size) return null; // pass
    if (ceiling &lt;= cost) return null;           // no valid bid
    return cost + 2; // must satisfy cost &lt; bid &lt;= ceiling
  },
};</pre>
        <p class="note" style="margin-top:10px"><strong>How to add a bot:</strong> put an object like
          this in <code>game/src/reference-bots.js</code> and add it to <code>REFERENCE_BOTS</code> —
          it appears in the Arena, the leaderboard and the comparison at once.
          Keep it deterministic: derive randomness from <code>state.seed</code>, never
          <code>Math.random()</code>, or replays will not reproduce.</p>
      </section>
      <section class="card">
        <div class="orderkicker">Duel log — JSON export / import</div>
        <p class="note">Current duel: ${esc(botById(log.botA).name)} vs ${esc(botById(log.botB).name)},
          seed <strong>${esc(log.seed)}</strong>, hash <strong>${log.hash}</strong>,
          score ${log.scoreA} : ${log.scoreB}.</p>
        <div class="transport" style="margin:8px 0">
          <button class="btn primary" id="downloadLog">Export full duel log</button>
          <button class="btn" id="copyLog">Copy JSON</button>
        </div>
        <textarea id="importText" placeholder="Paste a duel-log JSON here to import and verify it…"></textarea>
        <div class="transport">
          <button class="btn" id="importLog">Import + verify hash</button>
          <span class="note">${esc(state.importNote)}</span>
        </div>
      </section>
    </div>
    ${rulesStripHtml()}`;
  root.querySelector("#downloadLog").onclick = () => downloadDuelLog(log);
  root.querySelector("#copyLog").onclick = async () => {
    await navigator.clipboard.writeText(exportDuelLogJson(log));
    state.importNote = "Duel log JSON copied.";
    render();
  };
  root.querySelector("#importLog").onclick = () => {
    try {
      const { log: imported, note } = importDuelLogJson(root.querySelector("#importText").value);
      state.importedLog = imported;
      state.importNote = note;
      state.botA = imported.botA;
      state.botB = imported.botB;
      state.seed = imported.seed;
      state.step = 23;
      state.screen = "replay";
    } catch (error) {
      state.importNote = error.message;
    }
    render();
  };
}

function wireDuelControls(root) {
  const apply = () => {
    state.botA = root.querySelector("#botA").value;
    state.botB = root.querySelector("#botB").value;
    state.seed = root.querySelector("#seed").value.trim() || "final-7";
    state.importedLog = null;
    state.importNote = "";
    render();
  };
  root.querySelector("#newDuel").onclick = apply;
  root.querySelector("#botA").onchange = apply;
  root.querySelector("#botB").onchange = apply;
}

function setStep(step) {
  state.step = clampStep(step);
  if (state.step >= 60) stopPlay();
  render();
}

function stopPlay() {
  state.playing = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

function togglePlay() {
  if (state.playing) {
    stopPlay();
    render();
    return;
  }
  if (state.step >= 60) state.step = 0;
  state.playing = true;
  state.timer = setInterval(() => {
    state.step = clampStep(state.step + 1);
    if (state.step >= 60) stopPlay();
    render();
  }, 650);
  render();
}

function render() {
  const tabs = document.querySelector("#tabs");
  tabs.innerHTML = SCREENS.map(
    ([key, label]) =>
      `<button data-screen="${key}" class="${state.screen === key ? "active" : ""}">${label}</button>`,
  ).join("");
  tabs.querySelectorAll("button").forEach((button) => {
    button.onclick = () => {
      stopPlay();
      state.screen = button.dataset.screen;
      render();
    };
  });
  const root = document.querySelector("#screen");
  if (state.screen === "replay") renderReplay(root);
  else if (state.screen === "leaderboard") renderLeaderboard(root);
  else if (state.screen === "compare") renderCompare(root);
  else if (state.screen === "developer") renderDeveloper(root);
  else renderArena(root);
}

render();
