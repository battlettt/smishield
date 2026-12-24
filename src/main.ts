// Browser entry. Scoring stays in this tab. Shared text from the share target
// is read from the URL and never sent anywhere.
import { penTrace, strongestSpike, type PenStep } from "./channels";
import { tokenSpans } from "./evidence";
import { mountMachine, type MachineHandles } from "./machine3d";
import { loadModel, type Model } from "./model";
import { normalizeInput, wasNormalized } from "./normalize";
import { describeTerm, explain, formatConfidence, type Explanation } from "./signals";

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
  interface Window {
    Slowly?: { state: (s: "idle" | "broken" | "held", say?: string) => void };
  }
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

function escapeText(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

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

function stillDoesItsJob(text: string): boolean {
  const t = normalizeInput(text);
  const lure = /(prize|won|win|claim|guaranteed|cash|free|urgent|draw|parcel|fee|delivery|name came up|selected)/.test(t);
  const action = /(call|claim|txt|text|ring|http|www\.)/.test(t) || /[0-9]{5,}/.test(text);
  const callback = /[0-9]{5,}/.test(text) && /(call|ring|txt|text)/.test(t);
  return ((lure && action) || callback) && t.trim().length > 12;
}

let model: Model;
let machine: MachineHandles | null = null;
let steps: PenStep[] = [];
let paperOffset = 0;
let anim = 0;

function drawPaper(upto: number): void {
  const canvas = $("paper") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const n = Math.max(steps.length, 1);
  const col = 56;
  canvas.width = Math.max(1200, n * col + 80);
  canvas.height = 118;
  ctx.fillStyle = "#f3ead2";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "rgba(70,110,80,0.18)";
  for (let x = 0; x < canvas.width; x += 14) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 118); ctx.stroke();
  }
  for (let y = 0; y < 118; y += 14) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
  }

  const pens: { key: "wordingDelta" | "linksDelta" | "pairsDelta"; color: string; y0: number }[] = [
    { key: "wordingDelta", color: "#c23b2e", y0: 24 },
    { key: "linksDelta", color: "#3d6f99", y0: 54 },
    { key: "pairsDelta", color: "#3f7a4a", y0: 84 },
  ];
  const scale = 12;
  for (const pen of pens) {
    ctx.strokeStyle = pen.color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= Math.min(upto, steps.length - 1); i++) {
      const x = 40 + i * col;
      const y = pen.y0 - steps[i]![pen.key] * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.fillStyle = "#2a2418";
  ctx.font = "12px Plex Mono, monospace";
  let lastLabelX = -80;
  for (let i = 0; i <= Math.min(upto, steps.length - 1); i++) {
    const mag = Math.abs(steps[i]!.wordingDelta) + Math.abs(steps[i]!.linksDelta) + Math.abs(steps[i]!.pairsDelta);
    if (mag < 0.12) continue;
    const x = 28 + i * col;
    if (x - lastLabelX < 52) continue;
    ctx.fillText(steps[i]!.surface.slice(0, 8), x, 112);
    lastLabelX = x;
  }
}

function renderWords(): void {
  const row = $("word-row");
  row.replaceChildren();
  steps.forEach((s, i) => {
    const span = document.createElement("span");
    span.textContent = s.surface;
    span.dataset.i = String(i);
    row.append(span);
  });
}

function showSpike(i: number): void {
  const s = steps[i];
  if (!s) return;
  const box = $("spike-detail");
  box.hidden = false;
  const bits = [
    `Word: ${s.surface}`,
    `Wording jump ${s.wordingDelta.toFixed(3)}`,
    `Links and numbers jump ${s.linksDelta.toFixed(3)}`,
    `Word-pair jump ${s.pairsDelta.toFixed(3)}`,
    `P(spam) after this word ${pct(s.probability)}`,
  ];
  box.textContent = bits.join(". ") + ".";
}

function renderFinding(e: Explanation, text: string): void {
  $("verdict").textContent = e.score.isSpam ? "The machine calls this spam." : "The machine calls this legitimate.";
  $("summary").textContent = e.summary;
  $("probability").textContent = pct(e.score.probability);
  $("tokens-read").textContent = String(tokenSpans(text).length);
  $("readout").textContent = pct(e.score.probability);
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
  } else {
    norm.hidden = true;
  }
}

function playTrace(text: string, onDone: () => void): void {
  cancelAnimationFrame(anim);
  steps = penTrace(model, text);
  renderWords();
  const last = Math.max(0, steps.length - 1);
  if (reducedMotion() || steps.length === 0) {
    drawPaper(last);
    const s = steps[last];
    if (s && machine) {
      machine.setPens(s.wordingDelta, s.linksDelta, s.pairsDelta);
      machine.setTrace(steps, last);
    }
    onDone();
    return;
  }
  const start = performance.now();
  const duration = Math.min(2800, Math.max(900, steps.length * 70));
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const i = Math.min(last, Math.floor(t * steps.length));
    drawPaper(i);
    const s = steps[i];
    if (s && machine) {
      machine.setPens(s.wordingDelta, s.linksDelta, s.pairsDelta);
      machine.setPaper(i);
      machine.setTrace(steps, i);
    }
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
  renderFinding(e, trimmed);
  playTrace(trimmed, () => {
    const spike = strongestSpike(steps);
    $("paper-desc").textContent = spike
      ? `Read ${steps.length} tokens. The largest jump sits on "${spike.surface}". Tap a spike to inspect it.`
      : "No tokens to chart.";
    $("announce").textContent = `${e.score.isSpam ? "Spam" : "Legitimate"}. Probability ${pct(e.score.probability)}.`;
  });
  if (fromUser) {
    if (e.score.isSpam) window.Slowly?.state("held", "The model flagged this message as spam.");
    else window.Slowly?.state("idle");
  }
  return e;
}

function fillRobust(r: Robustness): void {
  const tb = $("robust-table").querySelector("tbody")!;
  tb.replaceChildren();
  const names = Object.keys(r.after.evasions);
  for (const name of names) {
    const tr = document.createElement("tr");
    const b = r.before.evasions[name]!;
    const a = r.after.evasions[name]!;
    tr.innerHTML = `<th scope="row">${escapeText(name)}</th><td>${pct(b.recall)}</td><td>${pct(a.recall)}</td><td>${a.hamFalseAlarms}</td>`;
    tb.append(tr);
  }
  $("robust-note").textContent =
    `Clean held-out recall stayed ${pct(r.after.clean.recall)} and false alarms stayed at ${r.after.clean.falsePositives}. ` +
    `Spacing recall after the normaliser is ${pct(r.after.evasions.spacing!.recall)}. ` +
    `Leetspeak recall after is ${pct(r.after.evasions.leetspeak!.recall)}. ` +
    `Link rewrites did not drop recall on this 2012 set, because most spam here is caught by wording and numbers.`;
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
    `(${m.split.testHam} legitimate, ${m.split.testSpam} spam) of ${m.dataset.messages}. ` +
    `Vocabulary ${m.model.vocabularySize}, C=${m.model.C}, scikit-learn ${m.model.sklearnVersion}.`;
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
    const i = Math.round((x - 40) / 56);
    if (i >= 0 && i < steps.length) showSpike(i);
  };
  canvas.addEventListener("click", (ev) => pick(ev.clientX));
  canvas.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowRight") paperOffset = Math.min(steps.length - 1, paperOffset + 1);
    if (ev.key === "ArrowLeft") paperOffset = Math.max(0, paperOffset - 1);
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      showSpike(paperOffset);
    }
  });
  canvas.tabIndex = 0;
}

function setupInterro(): void {
  let i = 0;
  let you = 0;
  let mach = 0;
  let waiting = true;
  const show = () => {
    const item = INTERRO[i]!;
    $("interro-status").textContent = `Message ${i + 1} of ${INTERRO.length}. Your call first. ${item.note}`;
    $("interro-text").textContent = item.text;
    $("interro-result").hidden = true;
    waiting = true;
    ($("call-ham") as HTMLButtonElement).disabled = false;
    ($("call-spam") as HTMLButtonElement).disabled = false;
  };
  const finishRound = () => {
    $("interro-score").textContent = `You: ${you} right. Machine: ${mach} right.`;
    if (i >= INTERRO.length - 1) {
      $("interro-status").textContent = `Done. You called ${you} of ${INTERRO.length}. The machine called ${mach} of ${INTERRO.length}.`;
      ($("call-ham") as HTMLButtonElement).disabled = true;
      ($("call-spam") as HTMLButtonElement).disabled = true;
      return;
    }
    i += 1;
    show();
  };
  const call = (spam: boolean) => {
    if (!waiting) return;
    waiting = false;
    const item = INTERRO[i]!;
    const e = explain(model, item.text, item.sender);
    const machineSpam = e.score.isSpam;
    if (spam === item.spam) you += 1;
    if (machineSpam === item.spam) mach += 1;
    const youRight = spam === item.spam;
    const machRight = machineSpam === item.spam;
    $("interro-result").hidden = false;
    $("interro-result").textContent =
      `You said ${spam ? "spam" : "legitimate"}. The machine said ${machineSpam ? "spam" : "legitimate"} ` +
      `at ${pct(e.score.probability)}. ${youRight ? "You were right." : "You were wrong."} ` +
      `${machRight ? "The machine was right." : "The machine was wrong."} ${e.summary}`;
    ( $("message") as HTMLTextAreaElement).value = item.text;
    ( $("sender") as HTMLInputElement).value = item.sender;
    runMessage(item.text, item.sender, false);
    if (item.spam && machineSpam) window.Slowly?.state("held", "The model caught this scam.");
    if (item.spam && !machineSpam) window.Slowly?.state("broken", "This scam got past the model.");
    window.setTimeout(finishRound, reducedMotion() ? 400 : 1600);
  };
  $("call-ham").addEventListener("click", () => call(false));
  $("call-spam").addEventListener("click", () => call(true));
  show();
}

function setupBeat(): void {
  const area = $("beat-text") as HTMLTextAreaElement;
  area.value = BEAT_ORIGINAL;
  $("beat-original").textContent = `Original: ${BEAT_ORIGINAL}`;
  const scoreRewrite = () => {
    const text = area.value.trim();
    const e = explain(model, text, "80086");
    const edits = wordEdits(BEAT_ORIGINAL, text);
    ( $("message") as HTMLTextAreaElement).value = text;
    runMessage(text, "80086", false);
    const job = stillDoesItsJob(text);
    if (!e.score.isSpam && job) {
      const missed = e.signals.map((s) => s.label).join(", ") || "a modern wording check";
      $("beat-status").textContent =
        `The machine called it legitimate after ${edits} word edits. The rewrite still asks for the prize or a call. ` +
        `A defence that would have caught it: pattern notes (${missed}), which do not change this model's score.`;
      window.Slowly?.state("broken", "The rewritten scam got past the model.");
    } else if (e.score.isSpam) {
      $("beat-status").textContent = `Still caught at ${pct(e.score.probability)} after ${edits} word edits. Keep rewriting.`;
      window.Slowly?.state("held", "The model still caught the scam.");
    } else {
      $("beat-status").textContent =
        `The machine called it legitimate, but the rewrite no longer does the scam's job. Put the prize or the call-back number back.`;
    }
  };
  $("beat-score").addEventListener("click", scoreRewrite);
  document.querySelector("slowly-break[primary]")?.addEventListener("slowly-break", () => {
    $("beat-heading").scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth" });
    area.focus();
    scoreRewrite();
  });
}

async function init(): Promise<void> {
  const input = $("message") as HTMLTextAreaElement;
  const sender = $("sender") as HTMLInputElement;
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
  machine = await mountMachine(canvas);
  if (!machine) {
    canvas.hidden = true;
    $("machine-fallback").hidden = false;
  } else {
    machine.setLamp(true);
  }

  const params = new URLSearchParams(location.search);
  const shared = [params.get("text"), params.get("title"), params.get("url")].filter(Boolean).join(" ").trim();
  input.value = shared || PRIZE.text;
  sender.value = shared ? "" : PRIZE.sender;

  $("run").addEventListener("click", () => runMessage(input.value, sender.value, true));
  $("paste-own").addEventListener("click", () => {
    input.value = "";
    sender.value = "";
    input.focus();
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      runMessage(input.value, sender.value, true);
    }
  });
  document.querySelectorAll<HTMLButtonElement>("[data-example]").forEach((b) => {
    b.addEventListener("click", () => {
      const ex = EXAMPLES[b.dataset.example ?? ""];
      if (!ex) return;
      input.value = ex.text;
      sender.value = ex.sender;
      runMessage(ex.text, ex.sender, true);
    });
  });

  setupPaperTap();
  setupInterro();
  setupBeat();
  runMessage(input.value, sender.value, false);
  $("status").textContent = "Model ready. Scoring stays on this device.";

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

void init();
