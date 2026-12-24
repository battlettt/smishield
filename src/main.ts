// Browser entry. Scoring stays in this tab. Shared text stays on the device.
import { penTrace, strongestSpike, type PenStep } from "./channels";
import { tokenSpans } from "./evidence";
import { mountMachine, type KnobId, type MachineHandles } from "./machine3d";
import { loadModel, score, type Model } from "./model";
import { normalizeInput, wasNormalized } from "./normalize";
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
  if (/[0-9]{5,}/.test(text)) return "a call-back number";
  if (/https?:\/\/|www\.|hxxp/i.test(text)) return "a link";
  if (/\b(reply|call|ring|text|txt|click)\b/i.test(text)) return "a reply or call request";
  return null;
}

let model: Model;
let machine: MachineHandles | null = null;
let steps: PenStep[] = [];
let paperXs: number[] = [];
let paperOffset = 0;
let anim = 0;
let threshold = 0.5;
let speed = 0.55;
let gain = 1;
let mode: "read" | "interro" | "beat" = "read";
let currentWord = "";

function placePhone(): void {
  const field = $("message") as HTMLTextAreaElement;
  const rect = machine?.phoneRect();
  const canvasBox = ($("machine") as HTMLCanvasElement).getBoundingClientRect();
  const stage = document.querySelector(".stage")!.getBoundingClientRect();
  if (!rect || rect.width < 20) {
    field.style.left = "auto";
    field.style.right = "0.4rem";
    field.style.top = "0.4rem";
    field.style.width = "9.5rem";
    field.style.height = "7.2rem";
    return;
  }
  field.style.left = `${canvasBox.left - stage.left + rect.left}px`;
  field.style.top = `${canvasBox.top - stage.top + rect.top}px`;
  field.style.width = `${Math.max(72, rect.width)}px`;
  field.style.height = `${Math.max(96, rect.height)}px`;
}

function drawPaper(upto: number): void {
  const canvas = $("paper") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.font = "12px Plex Mono, monospace";
  paperXs = [];
  let x = 16;
  for (const s of steps) {
    paperXs.push(x);
    x += Math.max(36, ctx.measureText(s.surface).width + 16);
  }
  canvas.width = Math.max(900, x + 24);
  canvas.height = 108;
  ctx.fillStyle = "#f3ead2";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "rgba(70,110,80,0.18)";
  for (let gx = 0; gx < canvas.width; gx += 14) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, 118); ctx.stroke();
  }
  for (let gy = 0; gy < 118; gy += 14) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(canvas.width, gy); ctx.stroke();
  }
  if (mode === "beat") {
    const y = 18 + (1 - threshold) * 20;
    ctx.strokeStyle = "#8a3a22";
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
    ctx.setLineDash([]);
  }
  const pens: { key: "wordingDelta" | "linksDelta" | "pairsDelta"; color: string; y0: number }[] = [
    { key: "wordingDelta", color: "#c23b2e", y0: 24 },
    { key: "linksDelta", color: "#3d6f99", y0: 54 },
    { key: "pairsDelta", color: "#3f7a4a", y0: 84 },
  ];
  for (const pen of pens) {
    ctx.strokeStyle = pen.color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= Math.min(upto, steps.length - 1); i++) {
      const px = paperXs[i]!;
      const y = pen.y0 - steps[i]![pen.key] * 12 * gain;
      if (i === 0) ctx.moveTo(px, y);
      else ctx.lineTo(px, y);
    }
    ctx.stroke();
  }
  ctx.fillStyle = "#2a2418";
  ctx.font = "12px Plex Mono, monospace";
  for (let i = 0; i <= Math.min(upto, steps.length - 1); i++) {
    const s = steps[i]!;
    const mag = Math.abs(s.wordingDelta) + Math.abs(s.linksDelta) + Math.abs(s.pairsDelta);
    ctx.fillText(s.surface, paperXs[i]!, 112);
    if (mag >= 0.18) {
      ctx.fillText(mag.toFixed(2), paperXs[i]!, 14);
    }
  }
}

function showSpike(i: number): void {
  const s = steps[i];
  if (!s) return;
  const box = $("spike-detail");
  box.hidden = false;
  box.textContent =
    `Word: ${s.surface}. Wording jump ${s.wordingDelta.toFixed(3)}. ` +
    `Links and numbers jump ${s.linksDelta.toFixed(3)}. Word-pair jump ${s.pairsDelta.toFixed(3)}. ` +
    `P(spam) after this word ${pct(s.probability)}.`;
}

function renderFinding(e: Explanation, text: string): void {
  const spam = e.score.probability >= threshold;
  $("verdict").textContent = spam ? "The machine calls this spam." : "The machine calls this legitimate.";
  $("summary").textContent = e.summary;
  $("probability").textContent = pct(e.score.probability);
  $("threshold-read").textContent = pct(threshold, 0);
  $("tokens-read").textContent = String(tokenSpans(text).length);
  $("readout").textContent = pct(e.score.probability);
  machine?.setMeter(e.score.probability);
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
    norm.textContent = `The machine read a cleaned copy: ${normalizeInput(text)}`;
  } else norm.hidden = true;
}

function playTrace(text: string, onDone: () => void): void {
  cancelAnimationFrame(anim);
  steps = penTrace(model, text);
  const last = Math.max(0, steps.length - 1);
  const duration = reducedMotion() ? 0 : Math.min(3200, Math.max(700, steps.length * (40 + (1 - speed) * 80)));
  if (duration === 0 || steps.length === 0) {
    drawPaper(last);
    const s = steps[last];
    currentWord = s?.surface ?? "";
    machine?.setPhone(text, currentWord);
    if (s && machine) {
      machine.setPens(s.wordingDelta, s.linksDelta, s.pairsDelta);
      machine.setTrace(steps, last, gain);
    }
    onDone();
    return;
  }
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const i = Math.min(last, Math.floor(t * steps.length));
    drawPaper(i);
    const s = steps[i];
    currentWord = s?.surface ?? "";
    machine?.setPhone(text, currentWord);
    if (s && machine) {
      machine.setPens(s.wordingDelta, s.linksDelta, s.pairsDelta);
      machine.setPaper(i);
      machine.setTrace(steps, i, gain);
      machine.setMeter(s.probability);
    }
    placePhone();
    if (t < 1) anim = requestAnimationFrame(tick);
    else onDone();
  };
  anim = requestAnimationFrame(tick);
}

function runMessage(text: string, sender: string, fromUser: boolean): Explanation | null {
  const trimmed = text.trim();
  if (!trimmed) {
    $("status").textContent = "Paste a message first.";
    return null;
  }
  const e = explain(model, trimmed, sender);
  const scored = score(model, trimmed);
  e.score.probability = scored.probability;
  renderFinding(e, trimmed);
  playTrace(trimmed, () => {
    const spike = strongestSpike(steps);
    $("paper-desc").textContent = spike
      ? `Read ${steps.length} tokens. The largest jump sits on "${spike.surface}". Tap a spike to inspect it.`
      : "No tokens to chart.";
    $("announce").textContent = `${scored.probability >= threshold ? "Spam" : "Legitimate"}. Probability ${pct(scored.probability)}.`;
    placePhone();
  });
  if (fromUser) {
    if (scored.probability >= threshold) window.Slowly?.state("held", "The model flagged this message as spam.");
    else window.Slowly?.state("idle");
  }
  return e;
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

function setupPaperTap(): void {
  const canvas = $("paper") as HTMLCanvasElement;
  const pick = (clientX: number) => {
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * (canvas.width / rect.width);
    let best = 0;
    let dist = Infinity;
    paperXs.forEach((px, i) => {
      const d = Math.abs(px - x);
      if (d < dist) { dist = d; best = i; }
    });
    if (steps[best]) showSpike(best);
  };
  canvas.addEventListener("click", (ev) => pick(ev.clientX));
  canvas.tabIndex = 0;
  canvas.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowRight") paperOffset = Math.min(steps.length - 1, paperOffset + 1);
    if (ev.key === "ArrowLeft") paperOffset = Math.max(0, paperOffset - 1);
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      showSpike(paperOffset);
    }
  });
}

function setMode(next: typeof mode): void {
  mode = next;
  (["read", "interro", "beat"] as const).forEach((m) => {
    $(`mode-${m}`).setAttribute("aria-selected", String(m === next));
    $(`play-${m}`).hidden = m !== next;
  });
  const input = $("message") as HTMLTextAreaElement;
  if (next === "beat") {
    input.value = BEAT_ORIGINAL;
    $("beat-original").textContent = BEAT_ORIGINAL;
    $("beat-slip").hidden = true;
    runMessage(BEAT_ORIGINAL, "80086", false);
    input.focus();
  }
  if (next === "interro") startInterro();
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
  machine?.setPhone(item.text, "");
  ($("call-ham") as HTMLButtonElement).disabled = false;
  ($("call-spam") as HTMLButtonElement).disabled = false;
}
function callInterro(spam: boolean): void {
  if (!waiting) return;
  waiting = false;
  const item = INTERRO[interroIndex]!;
  const e = explain(model, item.text, item.sender);
  const machineSpam = e.score.probability >= threshold;
  if (spam === item.spam) you += 1;
  if (machineSpam === item.spam) mach += 1;
  $("interro-result").hidden = false;
  $("interro-result").textContent =
    `You said ${spam ? "spam" : "legitimate"}. The machine said ${machineSpam ? "spam" : "legitimate"} at ${pct(e.score.probability)}.`;
  runMessage(item.text, item.sender, false);
  if (item.spam && machineSpam) window.Slowly?.state("held", "The model caught this scam.");
  if (item.spam && !machineSpam) window.Slowly?.state("broken", "This scam got past the model.");
  $("interro-score").textContent = `You: ${you} right. Machine: ${mach} right.`;
  window.setTimeout(() => {
    if (interroIndex >= INTERRO.length - 1) {
      $("interro-status").textContent = `Done. You called ${you} of ${INTERRO.length}. The machine called ${mach} of ${INTERRO.length}.`;
      return;
    }
    interroIndex += 1;
    showInterro();
  }, reducedMotion() ? 400 : 1400);
}

function scoreBeat(): void {
  const text = ($("message") as HTMLTextAreaElement).value.trim();
  const e = explain(model, text, "80086");
  const edits = wordEdits(BEAT_ORIGINAL, text);
  const cta = callToAction(text);
  runMessage(text, "80086", false);
  const slip = $("beat-slip");
  if (!cta) {
    $("beat-status").textContent = "The rewrite no longer asks for a call, a link, or a reply. Put a call to action back.";
    slip.hidden = true;
    return;
  }
  if (e.score.probability < threshold) {
    const missed = e.signals.map((s) => s.label).join(", ") || "a wording check";
    $("beat-status").textContent = `The machine called it legitimate after ${edits} word edits.`;
    slip.hidden = false;
    slip.textContent =
      `Edits used: ${edits}\nStill asks for: ${cta}\nDefence that would have caught it: ${missed}. Those notes do not change this model's score.`;
    window.Slowly?.state("broken", "The rewritten scam got past the model.");
  } else {
    $("beat-status").textContent = `Still caught at ${pct(e.score.probability)} after ${edits} word edits. Keep rewriting.`;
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
    return;
  }

  const canvas = $("machine") as HTMLCanvasElement;
  canvas.tabIndex = 0;
  machine = await mountMachine(canvas, (id, value) => {
    if (id === "threshold") threshold = 0.25 + value * 0.5;
    if (id === "speed") speed = value;
    if (id === "gain") gain = 0.4 + value * 1.4;
    $("threshold-read").textContent = pct(threshold, 0);
    if (input.value.trim()) runMessage(input.value, ($("sender") as HTMLInputElement).value, false);
  });
  if (!machine) {
    canvas.hidden = true;
    $("machine-fallback").hidden = false;
  } else machine.setLamp(true);

  const params = new URLSearchParams(location.search);
  const shared = [params.get("text"), params.get("title"), params.get("url")].filter(Boolean).join(" ").trim();
  input.value = shared || PRIZE.text;
  ($("sender") as HTMLInputElement).value = shared ? "" : PRIZE.sender;

  input.addEventListener("input", () => {
    machine?.setPhone(input.value, "");
    if (mode === "beat") {
      const p = score(model, input.value).probability;
      machine?.setMeter(p);
      $("readout").textContent = pct(p);
    }
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      if (mode === "beat") scoreBeat();
      else runMessage(input.value, ($("sender") as HTMLInputElement).value, true);
    }
  });

  $("mode-read").addEventListener("click", () => setMode("read"));
  $("mode-interro").addEventListener("click", () => setMode("interro"));
  $("mode-beat").addEventListener("click", () => setMode("beat"));
  $("call-ham").addEventListener("click", () => callInterro(false));
  $("call-spam").addEventListener("click", () => callInterro(true));
  document.querySelector("slowly-break[primary]")?.addEventListener("slowly-break", () => {
    if (mode !== "beat") setMode("beat");
    scoreBeat();
  });

  $("open-drawer").addEventListener("click", () => { $("drawer").hidden = false; });
  $("close-drawer").addEventListener("click", () => { $("drawer").hidden = true; });
  document.querySelectorAll<HTMLButtonElement>("[data-example]").forEach((b) => {
    b.addEventListener("click", () => {
      const ex = EXAMPLES[b.dataset.example ?? ""];
      if (!ex) return;
      input.value = ex.text;
      ($("sender") as HTMLInputElement).value = ex.sender;
      $("drawer").hidden = true;
      setMode("read");
      runMessage(ex.text, ex.sender, true);
    });
  });

  canvas.addEventListener("keydown", (ev) => {
    const step = ev.key === "ArrowRight" || ev.key === "ArrowUp" ? 0.05 : ev.key === "ArrowLeft" || ev.key === "ArrowDown" ? -0.05 : 0;
    if (!step || !machine) return;
    ev.preventDefault();
    const id: KnobId = ev.shiftKey ? "gain" : ev.altKey ? "speed" : "threshold";
    const cur = id === "threshold" ? (threshold - 0.25) / 0.5 : id === "speed" ? speed : (gain - 0.4) / 1.4;
    const next = Math.max(0, Math.min(1, cur + step));
    machine.setKnob(id, next);
    if (id === "threshold") threshold = 0.25 + next * 0.5;
    if (id === "speed") speed = next;
    if (id === "gain") gain = 0.4 + next * 1.4;
  });

  setupPaperTap();
  runMessage(input.value, ($("sender") as HTMLInputElement).value, false);
  placePhone();
  window.addEventListener("resize", () => {
    machine?.resize();
    placePhone();
  });
  $("status").textContent = "Model ready. Scoring stays on this device.";
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}

void init();
