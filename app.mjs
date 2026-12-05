import { DIRECTIONS, LEVELS, generatePuzzle, hashString, rotateMask, traceSignal } from "./game.mjs";

const byId = (id) => document.getElementById(id);
const ui = {
  board: byId("board"),
  stageCounter: byId("stage-counter"),
  stageTitle: byId("stage-title"),
  stageNote: byId("stage-note"),
  linkStatus: byId("link-status"),
  linkStatusText: byId("link-status-text"),
  moves: byId("moves-value"),
  time: byId("time-value"),
  best: byId("best-value"),
  objectiveCount: byId("objective-count"),
  objectiveList: byId("objective-list"),
  statusMessage: byId("status-message"),
  statusCaption: byId("status-caption"),
  transmit: byId("transmit-button"),
  hint: byId("hint-button"),
  reset: byId("reset-button"),
  levelList: byId("level-list"),
  campaignTab: byId("campaign-tab"),
  dailyTab: byId("daily-tab"),
  sound: byId("sound-button"),
  help: byId("help-dialog"),
  victory: byId("victory-dialog"),
  victoryMoves: byId("victory-moves"),
  victoryTime: byId("victory-time"),
  victoryScore: byId("victory-score"),
  victoryCopy: byId("victory-copy"),
  next: byId("next-button"),
};

function readProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem("signal-run-progress-v1") || "{}");
    return {
      unlocked: Math.min(LEVELS.length, Math.max(1, Number(saved.unlocked) || 1)),
      best: saved.best && typeof saved.best === "object" ? saved.best : {},
    };
  } catch {
    return { unlocked: 1, best: {} };
  }
}

const progress = readProgress();
let mode = "campaign";
let campaignIndex = 0;
let dailyKey = "";
let puzzle;
let signal;
let moves = 0;
let hints = 0;
let startedAt = null;
let elapsedMs = 0;
let timerId = null;
let hintTimeout = null;
let hintIndex = null;
let testing = false;
let finished = false;
let feedback = null;
let soundOn = false;
let audioContext = null;

try { soundOn = localStorage.getItem("signal-run-sound") === "on"; } catch { /* private browsing */ }

function saveProgress() {
  try { localStorage.setItem("signal-run-progress-v1", JSON.stringify(progress)); } catch { /* private browsing */ }
}

function currentDailyKey() { return new Date().toISOString().slice(0, 10); }
function scoreKey() { return mode === "daily" ? `daily-${dailyKey}` : `level-${campaignIndex}`; }
function pad(value) { return String(value).padStart(2, "0"); }
function formatTime(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}
function currentElapsed() { return elapsedMs + (startedAt === null ? 0 : Date.now() - startedAt); }
function startClock() {
  if (startedAt !== null || finished) return;
  startedAt = Date.now();
  timerId = window.setInterval(() => { ui.time.textContent = formatTime(currentElapsed()); }, 250);
}
function stopClock() {
  if (startedAt !== null) elapsedMs += Date.now() - startedAt;
  startedAt = null;
  window.clearInterval(timerId);
  timerId = null;
  ui.time.textContent = formatTime(elapsedMs);
}

function playTone(frequency = 440, duration = 0.07, delay = 0, type = "sine") {
  if (!soundOn) return;
  try {
    audioContext ??= new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const now = audioContext.currentTime + delay;
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.01);
  } catch { /* audio is optional */ }
}

function setFeedback(title, detail) {
  feedback = { title, detail };
  updateReadout();
}

function updateReadout() {
  let title;
  let detail;
  if (feedback) {
    ({ title, detail } = feedback);
  } else if (signal.solved) {
    title = "Route ready to transmit";
    detail = "Every cache and the receiver is connected.";
  } else if (signal.reachedReceiver) {
    title = "A cache is off the path";
    detail = "Bring the gold nodes into the route.";
  } else if (signal.visited.size > 1) {
    title = `Signal reaches ${signal.visited.size} nodes`;
    detail = "Keep rotating toward the receiver.";
  } else {
    title = "Waiting for a route";
    detail = "Rotate a relay to begin.";
  }
  ui.statusMessage.textContent = title;
  ui.statusCaption.textContent = detail;
  ui.linkStatus.classList.toggle("is-ready", signal.solved);
  ui.linkStatus.classList.toggle("is-live", !signal.solved && signal.visited.size > 1);
  ui.linkStatusText.textContent = signal.solved ? "Link ready" : signal.visited.size > 1 ? "Signal active" : "Searching";
}

function channelPath(mask) {
  const ends = ["50 0", "100 50", "50 100", "0 50"];
  return DIRECTIONS.map((direction, index) => mask & direction.bit ? `M 50 50 L ${ends[index]}` : "").join(" ");
}

function tileLabel(cell, index) {
  const row = Math.floor(index / puzzle.size) + 1;
  const column = (index % puzzle.size) + 1;
  if (cell.kind === "source") return `Uplink, row ${row}, column ${column}, fixed`;
  if (cell.kind === "receiver") return `Receiver, row ${row}, column ${column}, fixed`;
  return `${cell.checkpoint ? "Cache relay" : "Relay"}, row ${row}, column ${column}. Rotate clockwise`;
}

function renderBoard(focusIndex = null) {
  ui.board.style.setProperty("--size", puzzle.size);
  ui.board.innerHTML = puzzle.cells.map((cell, index) => {
    const lit = signal.visited.has(index);
    const classes = ["tile", `is-${cell.kind}`, lit ? "is-lit" : "", cell.checkpoint ? "is-cache" : "", hintIndex === index ? "is-hint" : ""].filter(Boolean).join(" ");
    const path = channelPath(cell.mask);
    const center = cell.kind === "source" ? "↗" : cell.kind === "receiver" ? "✓" : "";
    return `<button class="${classes}" type="button" data-index="${index}" aria-label="${tileLabel(cell, index)}" ${cell.fixed ? "disabled" : ""}>
      <svg class="tile-svg" viewBox="0 0 100 100" aria-hidden="true"><path class="tile-channel" d="${path}"></path><path class="tile-channel-inner" d="${path}"></path></svg>
      <span class="tile-center" aria-hidden="true">${center}</span>
    </button>`;
  }).join("");
  if (focusIndex !== null) ui.board.querySelector(`[data-index="${focusIndex}"]`)?.focus();
}

function renderObjectives() {
  const objectives = [
    { label: "Reach the receiver", complete: signal.reachedReceiver, cache: false },
    ...puzzle.checkpoints.map((index, position) => ({ label: `Connect cache ${pad(position + 1)}`, complete: signal.visited.has(index), cache: true })),
  ];
  const done = objectives.filter((item) => item.complete).length;
  ui.objectiveCount.textContent = `${done} / ${objectives.length}`;
  ui.objectiveList.innerHTML = objectives.map((item) => `<div class="objective-item ${item.complete ? "is-complete" : ""} ${item.cache ? "is-cache-objective" : ""}"><span class="objective-check" aria-hidden="true">✓</span><span>${item.label}</span></div>`).join("");
}

function renderStats() {
  ui.moves.textContent = pad(moves);
  ui.time.textContent = formatTime(currentElapsed());
  ui.best.textContent = progress.best[scoreKey()]?.score ?? "—";
}

function renderLevelCards() {
  ui.levelList.innerHTML = LEVELS.map((level, index) => {
    const unlocked = index < progress.unlocked;
    const complete = Boolean(progress.best[`level-${index}`]);
    const current = mode === "campaign" && index === campaignIndex;
    const symbol = complete ? "✓" : unlocked ? "↗" : "⌑";
    const subtitle = complete ? `Best score ${progress.best[`level-${index}`].score}` : unlocked ? "Ready to play" : "Unlock to play";
    return `<button type="button" class="level-card ${current ? "is-current" : ""}" data-level="${index}" ${unlocked ? "" : "disabled"} aria-label="Circuit ${index + 1}: ${level.title}. ${subtitle}"><span class="level-number">CIRCUIT ${pad(index + 1)} / ${pad(LEVELS.length)}</span><span class="level-symbol" aria-hidden="true">${symbol}</span><strong>${level.title}</strong><small>${subtitle}</small></button>`;
  }).join("");
}

function renderMode() {
  ui.campaignTab.classList.toggle("is-active", mode === "campaign");
  ui.dailyTab.classList.toggle("is-active", mode === "daily");
  ui.campaignTab.setAttribute("aria-pressed", String(mode === "campaign"));
  ui.dailyTab.setAttribute("aria-pressed", String(mode === "daily"));
  if (mode === "daily") {
    const date = new Date(`${dailyKey}T00:00:00Z`);
    ui.stageCounter.textContent = `DAILY CIRCUIT / ${date.toLocaleDateString(undefined, { timeZone: "UTC", day: "2-digit", month: "short" }).toUpperCase()}`;
    ui.stageTitle.textContent = "Today's signal";
    ui.stageNote.textContent = "One new circuit every day, for everyone.";
  } else {
    const level = LEVELS[campaignIndex];
    ui.stageCounter.textContent = `CIRCUIT ${pad(campaignIndex + 1)} / ${pad(LEVELS.length)}`;
    ui.stageTitle.textContent = level.title;
    ui.stageNote.textContent = level.note;
  }
  renderLevelCards();
}

function loadPuzzle() {
  stopClock();
  window.clearTimeout(hintTimeout);
  hintIndex = null;
  elapsedMs = 0;
  moves = 0;
  hints = 0;
  testing = false;
  finished = false;
  feedback = null;
  if (mode === "daily") {
    dailyKey = currentDailyKey();
    puzzle = generatePuzzle({ size: 7, checkpoints: 2, seed: hashString(`signal-run-daily-${dailyKey}`) });
  } else {
    puzzle = generatePuzzle(LEVELS[campaignIndex]);
  }
  signal = traceSignal(puzzle);
  ui.transmit.disabled = false;
  ui.hint.disabled = false;
  ui.reset.disabled = false;
  renderMode();
  renderBoard();
  renderObjectives();
  renderStats();
  updateReadout();
}

function rotateRelay(index) {
  if (testing || finished || puzzle.cells[index]?.fixed) return;
  startClock();
  const cell = puzzle.cells[index];
  cell.mask = rotateMask(cell.mask);
  moves += 1;
  hintIndex = null;
  window.clearTimeout(hintTimeout);
  signal = traceSignal(puzzle);
  feedback = null;
  renderBoard(index);
  renderObjectives();
  renderStats();
  updateReadout();
  playTone(310 + (index % puzzle.size) * 38, 0.055, 0, "triangle");
}

function useHint() {
  if (testing || finished) return;
  const candidate = puzzle.path.find((index) => {
    const cell = puzzle.cells[index];
    return !cell.fixed && cell.mask !== cell.solutionMask;
  });
  if (candidate === undefined) {
    setFeedback("The intended route is aligned", "Try transmitting your signal.");
    return;
  }
  hints += 1;
  hintIndex = candidate;
  renderBoard();
  setFeedback("Try the highlighted relay", "Rotate it until the channel connects.");
  playTone(640, 0.12);
  window.clearTimeout(hintTimeout);
  hintTimeout = window.setTimeout(() => { hintIndex = null; renderBoard(); }, 4400);
}

function animateSignal() {
  const step = Math.min(65, 850 / Math.max(signal.order.length, 1));
  signal.order.forEach((index, position) => {
    window.setTimeout(() => {
      ui.board.querySelector(`[data-index="${index}"]`)?.classList.add("is-testing");
    }, position * step);
  });
  return new Promise((resolve) => window.setTimeout(resolve, signal.order.length * step + 280));
}

function finishPuzzle() {
  finished = true;
  stopClock();
  const seconds = Math.floor(elapsedMs / 1000);
  const score = Math.max(100, 1200 + (puzzle.size - 5) * 140 + puzzle.checkpoints.length * 90 - moves * 18 - seconds * 2 - hints * 110);
  const key = scoreKey();
  if (!progress.best[key] || score > progress.best[key].score) {
    progress.best[key] = { score, moves, seconds };
  }
  if (mode === "campaign") progress.unlocked = Math.max(progress.unlocked, Math.min(LEVELS.length, campaignIndex + 2));
  saveProgress();
  renderStats();
  renderLevelCards();
  ui.victoryMoves.textContent = pad(moves);
  ui.victoryTime.textContent = formatTime(elapsedMs);
  ui.victoryScore.textContent = String(score);
  ui.victoryCopy.textContent = mode === "daily" ? "Today's circuit is complete. Come back tomorrow for a new one." : "You found a path through the noise. The next circuit is waiting.";
  ui.next.querySelector("span").textContent = mode === "daily" ? "Back to campaign" : campaignIndex === LEVELS.length - 1 ? "Try the daily circuit" : "Next circuit";
  playTone(440, 0.14, 0);
  playTone(554, 0.14, 0.12);
  playTone(740, 0.25, 0.24);
  ui.victory.showModal();
}

async function transmit() {
  if (testing || finished) return;
  startClock();
  testing = true;
  ui.transmit.disabled = true;
  playTone(250, 0.12, 0, "triangle");
  await animateSignal();
  if (signal.solved) {
    setFeedback("Transmission complete", "The whole route is connected.");
    finishPuzzle();
  } else {
    if (signal.reachedReceiver) setFeedback("A cache was missed", "The signal must pass every gold node.");
    else if (signal.visited.size <= 1) setFeedback("No route out of the uplink", "Rotate the nearest relay and try again.");
    else setFeedback(`Signal faded after ${signal.visited.size} nodes`, "Look for an open channel along the lit path.");
    playTone(185, 0.16, 0, "triangle");
  }
  testing = false;
  ui.transmit.disabled = finished;
}

ui.board.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-index]");
  if (button) rotateRelay(Number(button.dataset.index));
});

ui.board.addEventListener("keydown", (event) => {
  const button = event.target.closest("button[data-index]");
  if (!button) return;
  const index = Number(button.dataset.index);
  const directions = { ArrowUp: -puzzle.size, ArrowRight: 1, ArrowDown: puzzle.size, ArrowLeft: -1 };
  if (!(event.key in directions)) return;
  event.preventDefault();
  let next = index + directions[event.key];
  if (event.key === "ArrowRight" && index % puzzle.size === puzzle.size - 1) next = index;
  if (event.key === "ArrowLeft" && index % puzzle.size === 0) next = index;
  next = Math.min(puzzle.cells.length - 1, Math.max(0, next));
  if (puzzle.cells[next].fixed) {
    next = Math.min(puzzle.cells.length - 1, Math.max(0, next + directions[event.key]));
  }
  ui.board.querySelector(`[data-index="${next}"]`)?.focus();
});

document.addEventListener("keydown", (event) => {
  if (ui.help.open || ui.victory.open || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key.toLowerCase() === "t") { event.preventDefault(); transmit(); }
  if (event.key.toLowerCase() === "h") { event.preventDefault(); useHint(); }
});

ui.transmit.addEventListener("click", transmit);
ui.hint.addEventListener("click", useHint);
ui.reset.addEventListener("click", () => { loadPuzzle(); setFeedback("Circuit reset", "Take a fresh look at the route."); });
ui.campaignTab.addEventListener("click", () => { if (mode !== "campaign") { mode = "campaign"; loadPuzzle(); } });
ui.dailyTab.addEventListener("click", () => { if (mode !== "daily" || dailyKey !== currentDailyKey()) { mode = "daily"; loadPuzzle(); } });
ui.levelList.addEventListener("click", (event) => {
  const card = event.target.closest("button[data-level]");
  if (!card || card.disabled) return;
  mode = "campaign";
  campaignIndex = Number(card.dataset.level);
  loadPuzzle();
  document.querySelector(".board-panel").scrollIntoView({ behavior: "smooth", block: "start" });
});

ui.sound.addEventListener("click", () => {
  soundOn = !soundOn;
  ui.sound.classList.toggle("is-muted", !soundOn);
  ui.sound.setAttribute("aria-label", soundOn ? "Turn sound off" : "Turn sound on");
  try { localStorage.setItem("signal-run-sound", soundOn ? "on" : "off"); } catch { /* private browsing */ }
  playTone(540, 0.08);
});
ui.sound.classList.toggle("is-muted", !soundOn);
ui.sound.setAttribute("aria-label", soundOn ? "Turn sound off" : "Turn sound on");
byId("help-button").addEventListener("click", () => ui.help.showModal());
byId("help-start-button").addEventListener("click", () => ui.help.close());
ui.next.addEventListener("click", () => {
  ui.victory.close();
  if (mode === "daily") mode = "campaign";
  else if (campaignIndex === LEVELS.length - 1) mode = "daily";
  else campaignIndex += 1;
  loadPuzzle();
});
byId("replay-button").addEventListener("click", () => { ui.victory.close(); loadPuzzle(); });

loadPuzzle();
