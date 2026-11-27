// Browser entry point. Everything runs locally: the model and metrics are fetched
// from this site once, and messages are scored in this tab without any network call.
import { evidenceMarks, suspicionTrace, tokenSpans, type Mark, type TracePoint } from "./evidence";
import { loadModel, type Model } from "./model";
import { describeTerm, explain, formatConfidence, type Explanation } from "./signals";

interface Metrics {
  dataset: { name: string; source: string; messages: number; ham: number; spam: number };
  split: { train: number; test: number; testHam: number; testSpam: number; seed: number };
  model: { vocabularySize: number; C: number; threshold: number; sklearnVersion: string };
  test: {
    accuracy: number;
    precision: number;
    recall: number;
    f1: number;
    confusionMatrix: {
      trueNegatives: number;
      falsePositives: number;
      falseNegatives: number;
      truePositives: number;
    };
  };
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

// Chart geometry, in the SVG's viewBox units (0 0 600 240).
const CHART_W = 600;
const PLOT_W = 570; // leave room at the right edge so the pen is never clipped
const Y_TOP = 12;
const Y_SPAN = 216;
const CLOSE_CALL = 0.15; // within 15 percentage points of the threshold

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const yOf = (p: number) => Y_TOP + (1 - p) * Y_SPAN;

/** Builds the transcript with evidence marks. Text is inserted as text nodes only. */
function renderTranscript(text: string, marks: Mark[]): void {
  const out = $("transcript");
  out.replaceChildren();
  // Mark positions index the lowercased text; only use them when lengths agree.
  const usable = text.toLowerCase().length === text.length ? marks : [];
  let pos = 0;
  usable.forEach((m, i) => {
    if (m.start > pos) out.append(document.createTextNode(text.slice(pos, m.start)));
    const span = el("span", text.slice(m.start, m.end));
    const variant = `v${(i % 3) + 1}`;
    span.className = m.kind === "spam"
      ? `mark mark-spam ${m.link ? "mark-link" : variant}`
      : "mark mark-ham";
    span.style.setProperty("--i", String(i));
    const sign = m.contribution > 0 ? "+" : "";
    span.title = `${m.kind === "spam" ? "Exhibit against" : "Exhibit in favour"} ${m.exhibit}: "${describeTerm(m.term)}" ${sign}${m.contribution.toFixed(2)}`;
    const tag = el("sup", String(m.exhibit));
    tag.setAttribute("aria-hidden", "true");
    span.append(tag);
    out.append(span);
    pos = m.end;
  });
  if (pos < text.length) out.append(document.createTextNode(text.slice(pos)));
}

function renderExhibits(id: string, terms: Explanation["spamTerms"], emptyText: string): void {
  const list = $(id);
  list.replaceChildren();
  if (terms.length === 0) list.append(el("li", emptyText, "none"));
  for (const t of terms) {
    const li = el("li");
    const sign = t.contribution > 0 ? "+" : "";
    li.append(el("span", describeTerm(t.term), "term"), el("span", `${sign}${t.contribution.toFixed(2)}`, "weight"));
    list.append(li);
  }
}

function renderFinding(e: Explanation, text: string): void {
  const result = $("result");
  const p = e.score.probability;
  result.hidden = false;
  result.classList.remove("spam", "ham");
  result.classList.add(e.score.isSpam ? "spam" : "ham");

  $("verdict").textContent = e.score.isSpam ? "Deception indicated" : "No deception indicated";
  $("probability").textContent = pct(p);
  $("confidence").textContent = formatConfidence(e.score.confidence);
  $("tokens-read").textContent = String(tokenSpans(text).length);

  const close = $("close-call");
  const gap = Math.abs(p - 0.5);
  if (gap < CLOSE_CALL) {
    close.hidden = false;
    const pts = (gap * 100).toFixed(1);
    close.textContent = `Close call: the needle settled ${pts} points ${p >= 0.5 ? "above" : "below"} the threshold. Treat this finding with care.`;
  } else {
    close.hidden = true;
  }
  $("summary").textContent = e.summary;

  renderTranscript(text, evidenceMarks(text, e.spamTerms, e.hamTerms));
  renderExhibits("spam-terms", e.spamTerms, "No words pushed toward spam.");
  renderExhibits("ham-terms", e.hamTerms, "No words pushed toward legitimate.");

  const notes = $("signals");
  notes.replaceChildren();
  if (e.signals.length === 0) notes.append(el("li", "No pattern-based warning signs found.", "none"));
  for (const s of e.signals) {
    const li = el("li");
    li.append(el("strong", s.label), document.createTextNode(`: ${s.detail}`));
    notes.append(li);
  }
}

function tracePath(points: TracePoint[], upTo: number): string {
  const total = points[points.length - 1]!.tokens || 1;
  const parts: string[] = [];
  const whole = Math.floor(upTo);
  for (let i = 0; i <= Math.min(whole, points.length - 1); i++) {
    const pt = points[i]!;
    parts.push(`${i === 0 ? "M" : "L"}${((pt.tokens / total) * PLOT_W).toFixed(2)} ${yOf(pt.probability).toFixed(2)}`);
  }
  if (whole < points.length - 1) {
    const a = points[whole]!;
    const b = points[whole + 1]!;
    const f = upTo - whole;
    const x = ((a.tokens + (b.tokens - a.tokens) * f) / total) * PLOT_W;
    const y = yOf(a.probability + (b.probability - a.probability) * f);
    parts.push(`L${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  return parts.join(" ");
}

/** Position of the pen at fractional point index `at`, as fractions of the chart box. */
function penAt(points: TracePoint[], rawAt: number): { x: number; y: number; p: number } {
  const at = Math.min(Math.max(0, rawAt), points.length - 1);
  const total = points[points.length - 1]!.tokens || 1;
  const i = Math.min(Math.floor(at), points.length - 1);
  const a = points[i]!;
  const b = points[Math.min(i + 1, points.length - 1)]!;
  const f = at - i;
  const p = a.probability + (b.probability - a.probability) * f;
  const tokens = a.tokens + (b.tokens - a.tokens) * f;
  return { x: (tokens / total) * (PLOT_W / CHART_W), y: yOf(p) / 240, p };
}

let animation = 0;

function drawTrace(points: TracePoint[], onDone: () => void): void {
  cancelAnimationFrame(animation);
  const chart = $("chart-wrap");
  const path = $("trace");
  const pen = $("pen");
  const arm = $("pen-arm");
  const readout = $("readout");
  chart.classList.remove("idle");

  const place = (at: number) => {
    const pos = penAt(points, at);
    path.setAttribute("d", tracePath(points, at));
    pen.style.left = `${pos.x * 100}%`;
    pen.style.top = `${pos.y * 100}%`;
    const yv = (pos.y * 240).toFixed(2);
    arm.setAttribute("x1", String(pos.x * CHART_W));
    arm.setAttribute("x2", String(CHART_W));
    arm.setAttribute("y1", yv);
    arm.setAttribute("y2", yv);
    readout.textContent = pct(pos.p);
  };

  const last = points.length - 1;
  if (reducedMotion() || last === 0) {
    place(last);
    onDone();
    return;
  }
  const duration = Math.min(2600, Math.max(1100, 400 + points.length * 22));
  const start = performance.now();
  pen.classList.add("writing");
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    const eased = 1 - Math.pow(1 - t, 2.2);
    place(eased * last);
    if (t < 1) {
      animation = requestAnimationFrame(step);
    } else {
      pen.classList.remove("writing");
      onDone();
    }
  };
  animation = requestAnimationFrame(step);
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
    `Held-out stratified 20% split: ${m.split.test.toLocaleString("en")} messages (${m.split.testHam} legitimate, ` +
    `${m.split.testSpam} spam) of the ${m.dataset.messages.toLocaleString("en")}-message SMS Spam Collection. ` +
    `Trained on the other ${m.split.train.toLocaleString("en")} (seed ${m.split.seed}), ` +
    `${m.model.vocabularySize.toLocaleString("en")}-term vocabulary, C=${m.model.C}, scikit-learn ${m.model.sklearnVersion}.`;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function init(): Promise<void> {
  const status = $("status");
  const button = $("analyze") as HTMLButtonElement;
  const input = $("message") as HTMLTextAreaElement;
  const sender = $("sender") as HTMLInputElement;
  const cases = [...document.querySelectorAll<HTMLButtonElement>("[data-example]")];
  cases.forEach((c) => c.setAttribute("aria-pressed", "false"));
  $("chart-wrap").classList.add("idle");

  let model: Model;
  try {
    const [modelJson, metrics] = await Promise.all([
      fetchJson<unknown>("model.json"),
      fetchJson<Metrics>("metrics.json"),
    ]);
    model = loadModel(modelJson);
    renderMetrics(metrics);
  } catch (err) {
    status.textContent =
      `Could not load the model (${(err as Error).message}). If you opened index.html directly from disk, ` +
      "serve the docs/ folder over HTTP instead (for example: npm run serve).";
    status.className = "status error";
    return;
  }
  status.textContent = `Model ready: ${model.raw.vocabulary.length.toLocaleString("en")} features, scored on this device.`;
  button.disabled = false;

  const run = () => {
    const text = input.value.trim();
    if (!text) {
      status.textContent = "Paste a message into the phone first, or open a case file.";
      status.className = "status error";
      input.focus();
      return;
    }
    status.className = "status";
    status.textContent = "Examined locally in your browser. Nothing was sent anywhere.";

    const e = explain(model, text, sender.value);
    const points = suspicionTrace(model, text);
    const result = $("result");
    renderFinding(e, text);
    result.classList.remove("reveal");
    result.classList.add("waiting");

    const verdict = e.score.isSpam ? "Deception indicated: likely spam or smishing." : "No deception indicated: likely legitimate.";
    $("announce").textContent = `${verdict} Spam probability ${pct(e.score.probability)}.`;
    $("chart-desc").textContent =
      `The needle started at ${pct(points[0]!.probability)} (the model's starting point with no words) and settled at ` +
      `${pct(e.score.probability)} after reading ${points[points.length - 1]!.tokens} tokens. ` +
      `${e.score.isSpam ? "It finished above" : "It finished below"} the 50% threshold.`;

    // On narrow screens the chart sits below the phone: bring it into view.
    if (window.matchMedia("(max-width: 860px)").matches) {
      $("chart-heading").scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    }

    drawTrace(points, () => {
      result.classList.remove("waiting");
      void result.offsetWidth; // restart the reveal animation
      result.classList.add("reveal");
    });
  };

  button.addEventListener("click", run);
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      run();
    }
  });
  input.addEventListener("input", () => cases.forEach((c) => c.setAttribute("aria-pressed", "false")));
  cases.forEach((b) => {
    b.addEventListener("click", () => {
      const ex = EXAMPLES[b.dataset.example ?? ""];
      if (!ex) return;
      input.value = ex.text;
      sender.value = ex.sender;
      cases.forEach((c) => c.setAttribute("aria-pressed", String(c === b)));
      run();
    });
  });
}

void init();
