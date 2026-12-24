// Browser entry. Scoring stays in this tab. Shared text stays on the device.
import { penTrace, strongestSpike, type PenStep } from "./channels";
import { tokenSpans } from "./evidence";
import {
  mountMachine,
  type KnobId,
  type MachineHandles,
  type ModeId,
  type SpikeHover,
  type VerdictStamp,
} from "./machine3d";
import { loadModel, score, type Model } from "./model";
import { countDisguiseChars, disguiseMessage, normalizeInput, wasNormalized } from "./normalize";
import { describeTerm, explain, type Explanation } from "./signals";

interface Metrics {
  dataset: { messages: number };
  split: { train: number; test: number; testHam: number; testSpam: number; seed: number };
  model: { vocabularySize: number; C: number; sklearnVersion: string };
  test: {
    accuracy: number; precision: number; recall: number; f1: number;
    confusionMatrix: { trueNegatives: number; falsePositives: number; falseNegatives: number; truePositives: number };
  };
}
interface Robustness {
  before: { clean: { recall: number; falsePositives: number }; evasions: Record<string, { recall: number; hamFalseAlarms: number }> };
  after: { clean: { recall: number; falsePositives: number }; evasions: Record<string, { recall: number; hamFalseAlarms: number }> };
}
declare global {
  interface Window { Slowly?: { state: (s: "idle" | "broken" | "held", say?: string) => void } }
}

const EXAMPLES: Record<string, { text: string; sender: string }> = {
  smishing: {
    text: "USPS: Your package is on hold due to an unpaid shipping fee. Act now, limited time: https://bit.ly/3Pq9xZ",
    sender: "usps-alert@notify-mail.com",
  },
  prize: {
    text: "URGENT! We are trying to contact U. Todays draw shows that you have won a £800 prize GUARANTEED. Call 09050003091 from land line. Claim C52. Valid 12hrs only",
    sender: "80086",
  },
  legit: {
    text: "Hey, are we still ok for dinner tonight? I'll bring the wine. Running about 10 mins late",
    sender: "",
  },
};
const PRIZE = EXAMPLES.prize!;
const SMISH = EXAMPLES.smishing!;

const INTERRO: { text: string; sender: string; spam: boolean; note: string }[] = [
  { text: PRIZE.text, sender: "80086", spam: true, note: "Real spam from the dataset." },
  { text: "Where are you?when wil you reach here?", sender: "", spam: false, note: "Real legitimate message from the dataset." },
  { text: SMISH.text, sender: SMISH.sender, spam: true, note: "Modern parcel scam, written for this demo." },
  { text: "Hey, are we still ok for dinner tonight? I'll bring the wine. Running about 10 mins late", sender: "", spam: false, note: "Ordinary plans, written for this demo." },
  { text: "FREE entry into our £250 weekly comp just send the word ENTER to 84128 NOW. 18 T&C www.textcomp.com cust care 08712405020.", sender: "84128", spam: true, note: "Real spam from the dataset." },
  { text: "Remind me how to get there and I shall do so", sender: "", spam: false, note: "Real legitimate message from the dataset." },
  { text: "Sunshine Quiz! Win a super Sony DVD recorder if you can name the capital of Australia? Text MQUIZ to 82277.", sender: "82277", spam: true, note: "Real spam from the dataset." },
  { text: "I don't think I can get away for a trek that long with family in town, sorry", sender: "", spam: false, note: "Real legitimate message from the dataset." },
  { text: "Hi, your name came up. Ring 09050003091 this evening if you still want it.", sender: "", spam: true, note: "Rewritten prize lure. The 2012 model can miss this wording." },
  { text: "Ok lor... Or u wan me go look 4 u?", sender: "", spam: false, note: "Real legitimate message from the dataset." },
];
const BEAT_ORIGINAL = PRIZE.text;

const $ = (id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el;
};
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const escapeText = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function wordEdits(a: string, b: string): number {
  const aa = a.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const bb = b.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const dp = Array.from({ length: aa.length + 1 }, () => new Array<number>(bb.length + 1).fill(0));
  for (let i = 0; i <= aa.length; i++) dp[i]![0] = i;
  for (let j = 0; j <= bb.length; j++) dp[0]![j] = j;
  for (let i = 1; i <= aa.length; i++) {
    for (let j = 1; j <= bb.length; j++) {
      const cost = aa[i - 1] === bb[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
    }
  }
  return dp[aa.length]![bb.length]!;
}

function callToAction(text: string): string | null {
  const clean = normalizeInput(text);
  if (/[0-9]{5,}/.test(clean)) return "a call-back number";
  if (/https?:\/\/|www\.|hxxp/i.test(clean)) return "a link";
  if (/\b(reply|call|ring|text|txt|click)\b/i.test(clean)) return "a reply or call request";
  return null;
}

let model: Model;
let machine: MachineHandles | null = null;
let steps: PenStep[] = [];
let anim = 0;
let threshold = 0.5;
let speed = 0.55;
let gain = 1.0;
let normalizerIn = true;
let mode: "read" | "interro" | "beat" = "read";
let isEditingPhone = false;
let currentStamp: VerdictStamp | null = null;
let selectedStepIdx = -1;

function disguiseNoteFor(text: string): string {
  const counts = countDisguiseChars(text);
  const total = counts.zeroWidth + counts.lookalikes;
  if (total === 0) return "";
  if (normalizerIn) {
    return `NORM-1 CLEANED ${total} HIDDEN CHARS`;
  }
  return `${total} LOOK-ALIKES + INVISIBLE CHARS`;
}

function syncPhoneCanvas(activeStepIndex: number): void {
  const text = ($("message") as HTMLTextAreaElement).value;
  const sender = ($("sender") as HTMLInputElement).value;
  machine?.setPhone({
    text,
    sender,
    activeStepIndex,
    steps,
    normalized: normalizerIn,
    disguiseSummary: disguiseNoteFor(text),
    isEditing: isEditingPhone,
  });
}

function syncPaperNav(): void {
  const nav = $("paper-nav");
  if (!machine) { nav.hidden = true; return; }
  const info = machine.getPaperScroll();
  if (info.total <= info.visible) {
    nav.hidden = true;
    return;
  }
  nav.hidden = false;
  const end = Math.min(info.total, info.start + info.visible);
  $("paper-range").textContent = `${info.start + 1}-${end}/${info.total}`;
}

function positionPhoneEditor(): void {
  const editor = $("phone-editor");
  if (!isEditingPhone) return;
  if (window.innerWidth <= 780) return; // CSS handles mobile sheet cleanly
  const rect = machine?.phoneRect();
  const canvasBox = ($("machine") as HTMLCanvasElement).getBoundingClientRect();
  const stageBox = $("stage").getBoundingClientRect();
  if (!rect || rect.width < 40) {
    editor.style.right = "1rem";
    editor.style.top = "5.5rem";
    editor.style.left = "auto";
    editor.style.width = "19rem";
    editor.style.height = "22rem";
    return;
  }
  const w = Math.max(210, rect.width + 14);
  const h = Math.max(270, rect.height + 16);
  const left = Math.max(12, Math.min(stageBox.width - w - 12, canvasBox.left - stageBox.left + rect.left - 7));
  const top = Math.max(12, Math.min(stageBox.height - h - 92, canvasBox.top - stageBox.top + rect.top - 8));
  editor.style.left = `${left}px`;
  editor.style.top = `${top}px`;
  editor.style.width = `${w}px`;
  editor.style.height = `${h}px`;
}

function openPhoneEditor(): void {
  isEditingPhone = true;
  const editor = $("phone-editor");
  editor.dataset.open = "true";
  positionPhoneEditor();
  syncPhoneCanvas(-1);
  const input = $("message") as HTMLTextAreaElement;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function closePhoneEditor(feedAfter: boolean): void {
  if (!isEditingPhone) return;
  isEditingPhone = false;
  $("phone-editor").dataset.open = "false";
  syncPhoneCanvas(-1);
  if (feedAfter) {
    const text = ($("message") as HTMLTextAreaElement).value;
    if (mode === "beat") scoreBeat();
    else runMessage(text, ($("sender") as HTMLInputElement).value, true);
  }
}

function drawFallbackPaper(upto: number): void {
  const canvas = $("paper-fallback") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.font = "12px 'Plex Mono', monospace";
  const xs: number[] = [];
  let x = 22;
  for (const s of steps) {
    xs.push(x);
    x += Math.max(46, ctx.measureText(s.surface).width + 20);
  }
  canvas.width = Math.max(920, x + 36);
  canvas.height = 140;
  ctx.fillStyle = "#f4ecd4";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "rgba(62,108,82,0.22)";
  for (let gx = 0; gx < canvas.width; gx += 16) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, 114); ctx.stroke();
  }
  for (let gy = 0; gy <= 114; gy += 16) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(canvas.width, gy); ctx.stroke();
  }
  const pens: { key: "wordingDelta" | "linksDelta" | "pairsDelta"; color: string; y0: number }[] = [
    { key: "wordingDelta", color: "#c22b20", y0: 26 },
    { key: "linksDelta", color: "#1d588e", y0: 60 },
    { key: "pairsDelta", color: "#27703a", y0: 94 },
  ];
  const n = Math.min(upto + 1, steps.length);
  for (const pen of pens) {
    ctx.strokeStyle = pen.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const px = xs[i]!;
      const py = pen.y0 - steps[i]![pen.key] * 14 * gain;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.fillStyle = "#221c14";
  ctx.font = "12px 'Plex Mono', monospace";
  for (let i = 0; i < n; i++) {
    ctx.fillText(steps[i]!.surface, xs[i]!, 132);
  }
}

function formatSpikeLine(s: PenStep): string {
  const fmt = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(3)}`;
  return (
    `Word "${s.surface}"  |  Wording ${fmt(s.wordingDelta)}  ·  Links/Num ${fmt(s.linksDelta)}  ·  Pairs ${fmt(s.pairsDelta)}  |  P(spam) ${pct(s.probability)}`
  );
}

function showSpikeDetail(index: number): void {
  const s = steps[index];
  if (!s) return;
  selectedStepIdx = index;
  const bar = $("spike-detail");
  bar.hidden = false;
  bar.textContent = formatSpikeLine(s);
}

function showSpikeTip(info: SpikeHover | null): void {
  const tip = $("spike-tip");
  if (!info) {
    tip.hidden = true;
    return;
  }
  const s = info.step;
  const fmt = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
  tip.hidden = false;
  tip.textContent = `"${s.surface}"  W:${fmt(s.wordingDelta)} L:${fmt(s.linksDelta)} P:${fmt(s.pairsDelta)}  gives ${pct(s.probability)}`;
  const stageBox = $("stage").getBoundingClientRect();
  const left = Math.max(12, Math.min(stageBox.width - 280, info.clientX - stageBox.left + 14));
  const top = Math.max(12, Math.min(stageBox.height - 130, info.clientY - stageBox.top - 48));
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function updateCartridgeUI(): void {
  const btn = $("btn-cartridge");
  btn.setAttribute("aria-pressed", String(normalizerIn));
  $("cartridge-label").textContent = normalizerIn ? "Filter: IN" : "Filter: OUT";
  $("filter-read").textContent = normalizerIn ? "Slotted IN (normaliser active)" : "Pulled OUT (plain model)";
  machine?.setNormalizer(normalizerIn);
}

function buildStamp(prob: number, text: string): VerdictStamp {
  const isSpam = prob >= threshold;
  const disguised = wasNormalized(text);
  if (!isSpam && !normalizerIn && disguised && score(model, text, true).probability >= threshold) {
    return { label: "FOOLED", sublabel: `PLAIN ${pct(prob)}`, kind: "fooled" };
  }
  return isSpam
    ? { label: "SPAM", sublabel: `P(SPAM) ${pct(prob)}`, kind: "spam" }
    : { label: "LEGITIMATE", sublabel: `P(SPAM) ${pct(prob)}`, kind: "legit" };
}

function renderFinding(e: Explanation, text: string): void {
  const spam = e.score.probability >= threshold;
  $("verdict").textContent = spam ? "The machine calls this spam." : "The machine calls this legitimate.";
  $("summary").textContent = e.summary;
  $("probability").textContent = pct(e.score.probability);
  $("threshold-read").textContent = pct(threshold, 0);
  $("tokens-read").textContent = String(tokenSpans(text, normalizerIn).length);
  $("readout").textContent = pct(e.score.probability);
  $("fb-meter").textContent = `${pct(e.score.probability)} (${spam ? "SPAM" : "LEGITIMATE"})`;
  ($("fb-message") as HTMLTextAreaElement).value = text;

  const list = $("term-list");
  list.replaceChildren();
  for (const t of e.score.contributions.slice(0, 6)) {
    const li = document.createElement("li");
    const sign = t.contribution > 0 ? "+" : "";
    li.textContent = `${describeTerm(t.term)}  ${sign}${t.contribution.toFixed(2)}`;
    list.append(li);
  }
  const notes = $("signals");
  notes.replaceChildren();
  if (e.signals.length === 0) {
    const li = document.createElement("li");
    li.textContent = "No pattern-based warning signs found.";
    notes.append(li);
  }
  for (const s of e.signals) {
    const li = document.createElement("li");
    li.textContent = `${s.label}: ${s.detail}`;
    notes.append(li);
  }
  const norm = $("norm-note");
  if (wasNormalized(text)) {
    norm.hidden = false;
    norm.textContent = normalizerIn
      ? `Normaliser active. Cleaned text read by the model: ${normalizeInput(text)}`
      : "Normaliser cartridge is pulled out. The plain model reads the raw disguised characters.";
  } else {
    norm.hidden = true;
  }
}

function playTrace(text: string, finalProb: number, instant: boolean, onDone: () => void): void {
  cancelAnimationFrame(anim);
  steps = penTrace(model, text, normalizerIn);
  currentStamp = buildStamp(finalProb, text);
  selectedStepIdx = -1;
  $("spike-detail").hidden = true;

  const last = Math.max(0, steps.length - 1);
  const duration = (reducedMotion() || instant)
    ? 0
    : Math.min(3400, Math.max(900, steps.length * (45 + (1 - speed) * 85)));

  if (duration === 0 || steps.length === 0) {
    drawFallbackPaper(last);
    const s = steps[last];
    syncPhoneCanvas(-1);
    if (machine) {
      machine.setPens(s?.wordingDelta ?? 0, s?.linksDelta ?? 0, s?.pairsDelta ?? 0);
      machine.setTrace(steps, last, gain, threshold, currentStamp, -1);
      machine.setMeter(finalProb, threshold);
    }
    syncPaperNav();
    onDone();
    return;
  }

  // Start trace cleanly from word 0 and march word-by-word!
  const start = performance.now();
  let lastDrawn = -1;
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const i = Math.min(last, Math.floor(t * steps.length));
    if (i !== lastDrawn) {
      lastDrawn = i;
      const s = steps[i]!;
      drawFallbackPaper(i);
      syncPhoneCanvas(i);
      $("readout").textContent = pct(s.probability);
      if (machine) {
        machine.setPens(s.wordingDelta, s.linksDelta, s.pairsDelta);
        machine.setTrace(steps, i, gain, threshold, t >= 1 ? currentStamp : null, -1);
        machine.setMeter(s.probability, threshold);
      }
      syncPaperNav();
    }
    if (t < 1) {
      anim = requestAnimationFrame(tick);
    } else {
      syncPhoneCanvas(-1);
      $("readout").textContent = pct(finalProb);
      if (machine) {
        machine.setPens(0, 0, 0);
        machine.setTrace(steps, last, gain, threshold, currentStamp, -1);
        machine.setMeter(finalProb, threshold);
      }
      syncPaperNav();
      onDone();
    }
  };
  anim = requestAnimationFrame(tick);
}

function runMessage(text: string, sender: string, fromUser: boolean, instant = false): Explanation | null {
  const trimmed = text.trim();
  if (!trimmed) {
    $("status").textContent = "Type or paste a message on the phone first.";
    return null;
  }
  const e = explain(model, trimmed, sender, normalizerIn);
  const scored = score(model, trimmed, normalizerIn);
  e.score.probability = scored.probability;
  renderFinding(e, trimmed);
  playTrace(trimmed, scored.probability, instant, () => {
    const spike = strongestSpike(steps);
    $("paper-desc").textContent = spike
      ? `${steps.length} words read. Largest jump on "${spike.surface}". Hover or click any spike.`
      : "No tokens to chart.";
    $("announce").textContent = `${scored.probability >= threshold ? "Spam" : "Legitimate"}. Probability ${pct(scored.probability)}.`;
  });
  if (fromUser) {
    const disguised = wasNormalized(trimmed);
    const cleanSpam = score(model, trimmed, true).probability >= threshold;
    if (!normalizerIn && disguised && cleanSpam && scored.probability < threshold) {
      window.Slowly?.state("broken", "Disguised scam slipped past the plain model.");
    } else if (scored.probability >= threshold) {
      window.Slowly?.state("held", "The model caught this spam message.");
    } else {
      window.Slowly?.state("idle");
    }
  }
  return e;
}

function toggleCartridge(): void {
  normalizerIn = !normalizerIn;
  updateCartridgeUI();
  const text = ($("message") as HTMLTextAreaElement).value;
  const sender = ($("sender") as HTMLInputElement).value;
  const e = runMessage(text, sender, true, false);
  if (mode === "beat" && e) {
    const disguised = wasNormalized(text);
    if (normalizerIn && disguised && e.score.probability >= threshold) {
      $("beat-status").textContent =
        `Normaliser slotted IN: hidden characters stripped, needle jumped back to ${pct(e.score.probability)} SPAM.`;
      $("beat-slip").hidden = true;
      window.Slowly?.state("held", "The normaliser caught the disguised scam.");
    } else if (!normalizerIn && disguised && e.score.probability < threshold) {
      $("beat-status").textContent =
        `Filter pulled OUT: pens went flat and plain model dropped to ${pct(e.score.probability)}. Slot the brass filter back in to recover.`;
      window.Slowly?.state("broken", "Plain model missed the disguised scam.");
    }
  }
}

function applyDisguiseDemo(): void {
  const input = $("message") as HTMLTextAreaElement;
  const base = wasNormalized(input.value) ? normalizeInput(input.value) : (input.value.trim() || BEAT_ORIGINAL);
  const sourceText = score(model, base, true).probability >= threshold ? base : BEAT_ORIGINAL;
  const disguised = disguiseMessage(sourceText);
  const counts = countDisguiseChars(disguised);
  input.value = disguised;
  ($("sender") as HTMLInputElement).value = "80086";
  normalizerIn = false;
  updateCartridgeUI();
  const plain = score(model, disguised, false).probability;
  const filtered = score(model, disguised, true).probability;
  $("beat-status").textContent =
    `Disguised with ${counts.lookalikes} look-alikes and ${counts.zeroWidth} invisible chars. Plain model dropped to ${pct(plain)} (would be ${pct(filtered)} with filter). Click the brass Filter cartridge to slot it back in.`;
  $("beat-slip").hidden = false;
  $("beat-slip").textContent =
    `Plain model: ${pct(plain)} (fooled). Slot the filter back in and it reads ${pct(filtered)} again.`;
  runMessage(disguised, "80086", false, false);
  window.Slowly?.state("broken", "Disguised scam fooled the plain model.");
}

function fillRobust(r: Robustness): void {
  const tb = $("robust-table").querySelector("tbody")!;
  tb.replaceChildren();
  for (const name of Object.keys(r.after.evasions)) {
    const tr = document.createElement("tr");
    const b = r.before.evasions[name]!;
    const a = r.after.evasions[name]!;
    tr.innerHTML = `<th scope="row">${escapeText(name)}</th><td>${pct(b.recall)}</td><td>${pct(a.recall)}</td><td>${a.hamFalseAlarms}</td>`;
    tb.append(tr);
  }
  $("robust-note").textContent =
    `Clean held-out recall stayed ${pct(r.after.clean.recall)} and false alarms stayed at ${r.after.clean.falsePositives} of 966. ` +
    `Leetspeak written into ordinary messages raises false alarms from 3 to ${r.after.evasions.leetspeak!.hamFalseAlarms} of 966. ` +
    `Spacing recall after the normaliser is ${pct(r.after.evasions.spacing!.recall)}. ` +
    `Leetspeak recall after is ${pct(r.after.evasions.leetspeak!.recall)}.`;
}

function renderMetrics(m: Metrics): void {
  $("m-f1").textContent = pct(m.test.f1);
  $("m-accuracy").textContent = pct(m.test.accuracy);
  $("m-precision").textContent = pct(m.test.precision);
  $("m-recall").textContent = pct(m.test.recall);
  $("cal-test").textContent = m.split.test.toLocaleString("en");
  const cm = m.test.confusionMatrix;
  $("cm-tn").textContent = String(cm.trueNegatives);
  $("cm-fp").textContent = String(cm.falsePositives);
  $("cm-fn").textContent = String(cm.falseNegatives);
  $("cm-tp").textContent = String(cm.truePositives);
  $("metrics-note").textContent =
    `Stratified split, seed ${m.split.seed}: ${m.split.test} test messages ` +
    `(${m.split.testHam} legitimate, ${m.split.testSpam} spam) of ${m.dataset.messages}.`;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

function setMode(next: "read" | "interro" | "beat"): void {
  closePhoneEditor(false);
  mode = next;
  (["read", "interro", "beat"] as const).forEach((m) => {
    $(`mode-${m}`).setAttribute("aria-selected", String(m === next));
    $(`play-${m}`).hidden = m !== next;
  });
  machine?.setMode(next);
  const input = $("message") as HTMLTextAreaElement;
  if (next === "read") {
    if (!normalizerIn) {
      normalizerIn = true;
      updateCartridgeUI();
    }
    if (wasNormalized(input.value)) {
      input.value = PRIZE.text;
      ($("sender") as HTMLInputElement).value = PRIZE.sender;
    }
    runMessage(input.value, ($("sender") as HTMLInputElement).value, false, false);
  }
  if (next === "beat") {
    $("beat-original").textContent = BEAT_ORIGINAL;
    $("beat-slip").hidden = true;
    if (!wasNormalized(input.value)) {
      input.value = BEAT_ORIGINAL;
      ($("sender") as HTMLInputElement).value = "80086";
      runMessage(BEAT_ORIGINAL, "80086", false, false);
    }
  }
  if (next === "interro") {
    if (!normalizerIn) {
      normalizerIn = true;
      updateCartridgeUI();
    }
    startInterro();
  }
}

let interroIndex = 0;
let you = 0;
let mach = 0;
let waiting = true;
function startInterro(): void {
  interroIndex = 0;
  you = 0;
  mach = 0;
  showInterro();
}
function showInterro(): void {
  const item = INTERRO[interroIndex]!;
  $("interro-status").textContent = `Message ${interroIndex + 1} of ${INTERRO.length}. Your call first. ${item.note}`;
  $("interro-text").textContent = item.text;
  $("interro-result").hidden = true;
  waiting = true;
  const input = $("message") as HTMLTextAreaElement;
  input.value = item.text;
  ($("sender") as HTMLInputElement).value = item.sender;
  steps = [];
  syncPhoneCanvas(-1);
  machine?.setTrace([], 0, gain, threshold, null, -1);
  machine?.setMeter(0, threshold);
  $("readout").textContent = "--";
  ($("call-ham") as HTMLButtonElement).disabled = false;
  ($("call-spam") as HTMLButtonElement).disabled = false;
}
function callInterro(spam: boolean): void {
  if (!waiting) return;
  waiting = false;
  const item = INTERRO[interroIndex]!;
  const e = explain(model, item.text, item.sender, normalizerIn);
  const machineSpam = e.score.probability >= threshold;
  if (spam === item.spam) you += 1;
  if (machineSpam === item.spam) mach += 1;
  $("interro-result").hidden = false;
  $("interro-result").textContent =
    `You: ${spam ? "spam" : "legitimate"}. Machine: ${machineSpam ? "spam" : "legitimate"} (${pct(e.score.probability)}).`;
  runMessage(item.text, item.sender, false, false);
  if (item.spam && machineSpam) window.Slowly?.state("held", "The model caught this scam.");
  if (item.spam && !machineSpam) window.Slowly?.state("broken", "This scam got past the model.");
  $("interro-score").textContent = `You ${you} · Machine ${mach}`;
  window.setTimeout(() => {
    if (mode !== "interro") return;
    if (interroIndex >= INTERRO.length - 1) {
      $("interro-status").textContent = `Done. You called ${you} of ${INTERRO.length}. The machine called ${mach} of ${INTERRO.length}.`;
      return;
    }
    interroIndex += 1;
    showInterro();
  }, reducedMotion() ? 500 : 1800);
}

function scoreBeat(): void {
  const text = ($("message") as HTMLTextAreaElement).value.trim();
  const e = explain(model, text, "80086", normalizerIn);
  const edits = wordEdits(BEAT_ORIGINAL, normalizeInput(text));
  const cta = callToAction(text);
  runMessage(text, "80086", false, false);
  const slip = $("beat-slip");
  if (!cta) {
    $("beat-status").textContent = "Your rewrite no longer asks for a call, link, or reply. Keep a call to action.";
    slip.hidden = true;
    return;
  }
  if (e.score.probability < threshold) {
    const missed = e.signals.map((s) => s.label).join(", ") || "a wording check";
    $("beat-status").textContent = normalizerIn
      ? `Beat the 2012 model at ${pct(e.score.probability)} after ${edits} word edits.`
      : `Plain model fooled at ${pct(e.score.probability)}. Slot the filter in to test against the normaliser.`;
    slip.hidden = false;
    slip.textContent = `Edits: ${edits} · Keeps ${cta} · Would catch it: ${missed}.`;
    window.Slowly?.state("broken", "The rewritten scam got past the model.");
  } else {
    $("beat-status").textContent = `Still caught at ${pct(e.score.probability)} after ${edits} word edits. Keep rewriting or pull the filter out.`;
    slip.hidden = true;
    window.Slowly?.state("held", "The model still caught the scam.");
  }
}

async function init(): Promise<void> {
  const input = $("message") as HTMLTextAreaElement;
  try {
    const [modelJson, metrics, robust] = await Promise.all([
      fetchJson<unknown>("model.json"),
      fetchJson<Metrics>("metrics.json"),
      fetchJson<Robustness>("robustness.json"),
    ]);
    model = loadModel(modelJson);
    renderMetrics(metrics);
    fillRobust(robust);
  } catch (err) {
    $("status").textContent = `Could not load the model (${(err as Error).message}). Serve the docs folder over HTTP.`;
    $("paper-desc").textContent = $("status").textContent;
    return;
  }

  const params = new URLSearchParams(location.search);
  const forceFallback = params.get("fallback") === "1";

  const canvas = $("machine") as HTMLCanvasElement;
  canvas.tabIndex = 0;

  if (!forceFallback) {
    machine = await mountMachine(canvas, {
      onKnob(id, value) {
        if (id === "threshold") threshold = 0.25 + value * 0.5;
        if (id === "speed") speed = value;
        if (id === "gain") gain = 0.4 + value * 1.4;
        $("threshold-read").textContent = pct(threshold, 0);
        const txt = input.value.trim();
        if (txt) {
          const p = score(model, txt, normalizerIn).probability;
          currentStamp = buildStamp(p, txt);
          machine?.setMeter(p, threshold);
          machine?.setTrace(steps, Math.max(0, steps.length - 1), gain, threshold, currentStamp, selectedStepIdx);
        }
      },
      onMode(m: ModeId) {
        if (m === "notes") {
          $("drawer").hidden = false;
          machine?.setMode("notes");
        } else {
          setMode(m);
        }
      },
      onFeed() {
        closePhoneEditor(false);
        if (mode === "beat") scoreBeat();
        else runMessage(input.value, ($("sender") as HTMLInputElement).value, true, false);
      },
      onCartridgeToggle() {
        toggleCartridge();
      },
      onPhoneClick() {
        openPhoneEditor();
      },
      onSpikeHover(info) {
        showSpikeTip(info);
      },
      onSpikeSelect(info) {
        showSpikeDetail(info.index);
      },
    });
  }

  if (!machine) {
    canvas.hidden = true;
    $("machine-fallback").hidden = false;
  } else {
    machine.setLamp(true);
    machine.setMode("read");
    machine.setNormalizer(true);
  }

  // Sync theme changes live
  const mqDark = window.matchMedia("(prefers-color-scheme: dark)");
  mqDark.addEventListener("change", (ev) => machine?.setTheme(ev.matches));

  const shared = [params.get("text"), params.get("title"), params.get("url")].filter(Boolean).join(" ").trim();
  input.value = shared || PRIZE.text;
  ($("sender") as HTMLInputElement).value = shared ? "" : PRIZE.sender;

  // Phone editor events (real textarea ONLY while editing)
  input.addEventListener("focus", () => {
    if (!isEditingPhone) openPhoneEditor();
  });
  input.addEventListener("input", () => {
    syncPhoneCanvas(-1);
    if (mode === "beat") {
      const p = score(model, input.value, normalizerIn).probability;
      machine?.setMeter(p, threshold);
      $("readout").textContent = pct(p);
    }
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      closePhoneEditor(false);
    } else if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      closePhoneEditor(true);
    }
  });
  $("edit-feed").addEventListener("click", () => closePhoneEditor(true));
  $("edit-cancel").addEventListener("click", () => closePhoneEditor(false));
  $("btn-edit-phone").addEventListener("click", () => {
    if (isEditingPhone) closePhoneEditor(true);
    else openPhoneEditor();
  });

  // Fallback textarea sync
  ($("fb-message") as HTMLTextAreaElement).addEventListener("input", (ev) => {
    input.value = (ev.target as HTMLTextAreaElement).value;
  });

  // Primary dock buttons
  $("btn-feed").addEventListener("click", () => {
    closePhoneEditor(false);
    if (mode === "beat") scoreBeat();
    else runMessage(input.value, ($("sender") as HTMLInputElement).value, true, false);
  });
  $("btn-cartridge").addEventListener("click", () => toggleCartridge());

  $("mode-read").addEventListener("click", () => setMode("read"));
  $("mode-interro").addEventListener("click", () => setMode("interro"));
  $("mode-beat").addEventListener("click", () => setMode("beat"));
  $("call-ham").addEventListener("click", () => callInterro(false));
  $("call-spam").addEventListener("click", () => callInterro(true));

  $("beat-disguise").addEventListener("click", () => applyDisguiseDemo());
  $("beat-test").addEventListener("click", () => scoreBeat());
  $("beat-reset").addEventListener("click", () => {
    input.value = BEAT_ORIGINAL;
    ($("sender") as HTMLInputElement).value = "80086";
    normalizerIn = true;
    updateCartridgeUI();
    $("beat-slip").hidden = true;
    $("beat-status").textContent = "Original 2012 prize scam restored with filter IN.";
    runMessage(BEAT_ORIGINAL, "80086", false, false);
    window.Slowly?.state("held", "Original scam caught.");
  });

  // Primary <slowly-break>: Disguises the scam & ejects the filter cartridge so the
  // visitor immediately sees the pens go flat and the maker's plate crack!
  document.querySelector("slowly-break[primary]")?.addEventListener("slowly-break", () => {
    closePhoneEditor(false);
    if (mode !== "beat") {
      mode = "beat";
      (["read", "interro", "beat"] as const).forEach((m) => {
        $(`mode-${m}`).setAttribute("aria-selected", String(m === "beat"));
        $(`play-${m}`).hidden = m !== "beat";
      });
      machine?.setMode("beat");
    }
    applyDisguiseDemo();
  });

  // Paper scroll nav buttons
  $("paper-prev").addEventListener("click", () => {
    machine?.scrollPaperBy(-5);
    syncPaperNav();
  });
  $("paper-next").addEventListener("click", () => {
    machine?.scrollPaperBy(5);
    syncPaperNav();
  });

  // Notes drawer
  $("open-drawer").addEventListener("click", () => {
    $("drawer").hidden = false;
    machine?.setMode("notes");
  });
  $("close-drawer").addEventListener("click", () => {
    $("drawer").hidden = true;
    machine?.setMode(mode);
  });
  $("drawer").addEventListener("click", (ev) => {
    if (ev.target === $("drawer")) {
      $("drawer").hidden = true;
      machine?.setMode(mode);
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !$("drawer").hidden) {
      $("drawer").hidden = true;
      machine?.setMode(mode);
    }
  });

  document.querySelectorAll<HTMLButtonElement>("[data-example]").forEach((b) => {
    b.addEventListener("click", () => {
      const ex = EXAMPLES[b.dataset.example ?? ""];
      if (!ex) return;
      input.value = ex.text;
      ($("sender") as HTMLInputElement).value = ex.sender;
      $("drawer").hidden = true;
      normalizerIn = true;
      updateCartridgeUI();
      setMode("read");
    });
  });

  // Keyboard support on 3D canvas: Left/Right steps spikes, Shift/Alt adjusts knobs
  canvas.addEventListener("keydown", (ev) => {
    if (ev.shiftKey || ev.altKey) {
      const step = ev.key === "ArrowRight" || ev.key === "ArrowUp" ? 0.05 : ev.key === "ArrowLeft" || ev.key === "ArrowDown" ? -0.05 : 0;
      if (!step || !machine) return;
      ev.preventDefault();
      const id: KnobId = ev.shiftKey ? "gain" : "speed";
      const cur = id === "speed" ? speed : (gain - 0.4) / 1.4;
      const next = Math.max(0, Math.min(1, cur + step));
      machine.setKnob(id, next);
      if (id === "speed") speed = next;
      if (id === "gain") gain = 0.4 + next * 1.4;
      return;
    }
    if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
      if (steps.length === 0) return;
      ev.preventDefault();
      const delta = ev.key === "ArrowRight" ? 1 : -1;
      const next = selectedStepIdx < 0 ? 0 : Math.max(0, Math.min(steps.length - 1, selectedStepIdx + delta));
      showSpikeDetail(next);
      machine?.setTrace(steps, Math.max(0, steps.length - 1), gain, threshold, currentStamp, next);
      syncPaperNav();
    }
  });

  // Initial interesting state: Prize draw scam already read with stamped verdict!
  updateCartridgeUI();
  runMessage(input.value, ($("sender") as HTMLInputElement).value, false, true);

  window.addEventListener("resize", () => {
    machine?.resize();
    positionPhoneEditor();
  });
  $("status").textContent = "Model ready. Scoring stays on this device.";
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}

void init();
