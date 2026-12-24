// 1960s field polygraph in an open leatherette case: crackle-enamel deck,
// PMREM studio reflections, brass desk lamp, lit analogue verdict meter,
// 3 galvanometer pens with visible inkwells, scrolling chart paper that curls
// out onto the desk with every word under its spike, insertable NORMALISER
// filter cartridge, physical mode keys, and a wired smartphone in an angled cradle.
// Renders strictly on demand (sleeps at 0% GPU when idle). Pixel ratio capped at 2.

import type { PenStep } from "./channels";

export type KnobId = "threshold" | "speed" | "gain";
export type ModeId = "read" | "interro" | "beat" | "notes";

export interface PhoneRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpikeHover {
  index: number;
  step: PenStep;
  clientX: number;
  clientY: number;
}

export interface MachineCallbacks {
  onKnob?: (id: KnobId, value: number) => void;
  onMode?: (mode: ModeId) => void;
  onFeed?: () => void;
  onCartridgeToggle?: () => void;
  onPhoneClick?: () => void;
  onSpikeHover?: (info: SpikeHover | null) => void;
  onSpikeSelect?: (info: SpikeHover) => void;
}

export interface PhoneDisplay {
  text: string;
  sender: string;
  activeStepIndex: number;
  steps: PenStep[];
  normalized: boolean;
  disguiseSummary: string;
  isEditing: boolean;
}

export interface VerdictStamp {
  label: string;
  sublabel: string;
  kind: "spam" | "legit" | "fooled";
}

export interface MachineHandles {
  setPens: (wording: number, links: number, pairs: number) => void;
  setTrace: (
    steps: PenStep[],
    upto: number,
    gain: number,
    threshold: number,
    stamp: VerdictStamp | null,
    highlightIndex?: number,
  ) => void;
  setMeter: (p: number, threshold?: number) => void;
  setPhone: (display: PhoneDisplay) => void;
  setKnob: (id: KnobId, value: number) => void;
  setMode: (mode: ModeId) => void;
  setNormalizer: (inserted: boolean) => void;
  setLamp: (on: boolean) => void;
  setTheme: (dark: boolean) => void;
  scrollPaperBy: (deltaWords: number) => void;
  setPaperScroll: (startWord: number) => void;
  getPaperScroll: () => { start: number; visible: number; total: number };
  phoneRect: () => PhoneRect | null;
  resize: () => void;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function makeWoodTexture(THREE: any, dark: boolean): { map: any; rough: any } {
  const [c, ctx] = makeCanvas(1024, 1024);
  const [rc, rctx] = makeCanvas(512, 512);
  ctx.fillStyle = dark ? "#2a1d14" : "#674730";
  ctx.fillRect(0, 0, 1024, 1024);
  rctx.fillStyle = "#b0b0b0";
  rctx.fillRect(0, 0, 512, 512);

  // Subtle walnut grain bands and plank joints
  for (let i = 0; i < 240; i++) {
    const y = (i / 240) * 1024;
    const w = 2 + ((i * 19) % 7);
    const alpha = 0.04 + ((i * 31) % 10) * 0.011;
    ctx.fillStyle = i % 2 === 0
      ? (dark ? `rgba(12,7,4,${alpha})` : `rgba(42,24,12,${alpha})`)
      : (dark ? `rgba(88,58,36,${alpha * 0.7})` : `rgba(154,110,74,${alpha * 0.65})`);
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 1024; x += 128) {
      const wave = Math.sin(x * 0.008 + i * 0.4) * 5;
      ctx.lineTo(x, y + wave);
    }
    ctx.lineTo(1024, y + w);
    ctx.lineTo(0, y + w);
    ctx.closePath();
    ctx.fill();

    rctx.fillStyle = i % 3 === 0 ? "rgba(145,145,145,0.22)" : "rgba(215,215,215,0.16)";
    rctx.fillRect(0, y * 0.5, 512, w * 0.5);
  }
  // Plank grooves
  ctx.fillStyle = dark ? "rgba(8,5,3,0.45)" : "rgba(32,18,9,0.28)";
  for (const py of [256, 512, 768]) ctx.fillRect(0, py, 1024, 3);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.2, 1.6);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const rough = new THREE.CanvasTexture(rc);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  rough.repeat.set(2.2, 1.6);
  return { map, rough };
}

function makeLeatherTexture(THREE: any): { map: any; bump: any } {
  const [c, ctx] = makeCanvas(512, 512);
  const [bc, bctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#221813";
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#666666";
  bctx.fillRect(0, 0, 512, 512);

  // Pebbled leather grain
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 1.5 + rand() * 2.6;
    const shade = Math.floor(24 + rand() * 22);
    ctx.fillStyle = `rgb(${shade + 10}, ${shade + 2}, ${shade - 2})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const b = Math.floor(110 + rand() * 120);
    bctx.fillStyle = `rgb(${b},${b},${b})`;
    bctx.beginPath();
    bctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
    bctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 2);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3, 2);
  return { map, bump };
}

function makeCrackleEnamelDeck(THREE: any): { map: any; bump: any } {
  const [c, ctx] = makeCanvas(1024, 1536);
  const [bc, bctx] = makeCanvas(512, 768);

  // Confident 1960s heritage sage-teal crackle enamel
  ctx.fillStyle = "#244941";
  ctx.fillRect(0, 0, 1024, 1536);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, 512, 768);

  let seed = 4209;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  // Fine wrinkle/crackle stipple
  for (let i = 0; i < 16000; i++) {
    const x = rand() * 1024;
    const y = rand() * 1536;
    const r = 0.8 + rand() * 1.6;
    const light = rand() > 0.5;
    ctx.fillStyle = light ? "rgba(62,112,100,0.18)" : "rgba(15,34,29,0.22)";
    ctx.fillRect(x, y, r * 1.4, r);
    const bv = light ? 158 : 98;
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x * 0.5, y * 0.5, 1.5, 1.5);
  }

  // Subtle recessed hairline border
  ctx.strokeStyle = "rgba(242,234,212,0.45)";
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, 976, 1488);

  // Section divider rules
  ctx.strokeStyle = "rgba(242,234,212,0.32)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(46, 610); ctx.lineTo(978, 610);
  ctx.moveTo(46, 1215); ctx.lineTo(978, 1215);
  ctx.moveTo(475, 628); ctx.lineTo(475, 1196);
  ctx.stroke();

  // Crisp engraved ivory legends (large enough to read effortlessly!)
  ctx.fillStyle = "#f4ebd4";
  ctx.textAlign = "center";

  // Top header above meter
  ctx.font = "700 38px Archivo, sans-serif";
  ctx.fillText("SMISHIELD 64-D", 512, 82);
  ctx.font = "600 22px 'Plex Mono', monospace";
  ctx.fillStyle = "rgba(244,235,212,0.82)";
  ctx.fillText("WORD POLYGRAPH  ·  ON-DEVICE MODEL", 512, 116);

  // Filter bay legend (middle-left)
  ctx.fillStyle = "#f4ebd4";
  ctx.font = "700 28px Archivo, sans-serif";
  ctx.fillText("FILTER", 300, 1165);

  // Knob section header (middle-right)
  ctx.fillStyle = "#f4ebd4";
  ctx.font = "700 28px Archivo, sans-serif";

  // Knob engraved radial tick arcs & labels
  const drawDial = (cx: number, cy: number, r: number, label: string, lo: string, hi: string) => {
    ctx.strokeStyle = "#f4ebd4";
    ctx.lineWidth = 3;
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      const r0 = i % 5 === 0 ? r - 18 : r - 10;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.fillStyle = "#f4ebd4";
    ctx.font = "700 26px 'Plex Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText(label, cx, cy + r + 32);
    ctx.font = "600 18px 'Plex Mono', monospace";
    ctx.fillStyle = "rgba(244,235,212,0.78)";
    ctx.fillText(lo, cx - r * 0.72, cy + r * 0.88);
    ctx.fillText(hi, cx + r * 0.72, cy + r * 0.88);
  };
  drawDial(738, 808, 108, "THRESHOLD", "25%", "75%");
  drawDial(606, 1068, 78, "SPEED", "LO", "HI");
  drawDial(862, 1068, 78, "GAIN", "0.4", "1.8");

  // Bottom mode strip legend
  ctx.fillStyle = "#f4ebd4";
  ctx.font = "700 26px Archivo, sans-serif";

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(bc);
  return { map, bump };
}

function makeLidPlacard(THREE: any): any {
  const [c, ctx] = makeCanvas(1024, 384);
  ctx.fillStyle = "#efe6ce";
  ctx.fillRect(0, 0, 1024, 384);
  ctx.strokeStyle = "#2b2419";
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, 996, 356);
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, 976, 336);

  // Brass rivets
  ctx.fillStyle = "#a8833e";
  for (const [x, y] of [[42, 42], [982, 42], [42, 342], [982, 342]] as [number, number][]) {
    ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
  }

  ctx.fillStyle = "#1f1912";
  ctx.font = "700 44px Archivo, sans-serif";
  ctx.fillText("SMISHIELD  ·  MODEL 64-D FIELD POLYGRAPH", 68, 92);
  ctx.fillStyle = "#244941";
  ctx.fillRect(68, 112, 888, 4);

  ctx.fillStyle = "#2a2318";
  ctx.font = "600 25px 'Plex Mono', monospace";
  ctx.fillText("PEN 1 (CRIMSON) : WORDING UNIGRAMS", 68, 166);
  ctx.fillText("PEN 2 (BLUE)    : LINKS, CURRENCY & LONG NUMBERS", 68, 206);
  ctx.fillText("PEN 3 (GREEN)   : ADJACENT WORD PAIRS (BIGRAMS)", 68, 246);

  ctx.fillStyle = "#6c3626";
  ctx.font = "700 24px Archivo, sans-serif";
  ctx.fillText("SCORES WORDS BY TF-IDF LOGISTIC REGRESSION (F1 0.9625). IT DOES NOT MEASURE HONESTY.", 68, 310);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeChannelLegend(THREE: any): any {
  const [c, ctx] = makeCanvas(256, 768);
  ctx.fillStyle = "#1d3a34";
  ctx.fillRect(0, 0, 256, 768);
  ctx.strokeStyle = "rgba(244,235,212,0.4)";
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 240, 752);

  const items = [
    { y: 170, color: "#cf3428", title: "PEN 1", sub: "WORDING" },
    { y: 384, color: "#2d72ad", title: "PEN 2", sub: "LINKS/NUM" },
    { y: 598, color: "#388c4b", title: "PEN 3", sub: "WORD PAIRS" },
  ];
  ctx.textAlign = "center";
  for (const it of items) {
    ctx.fillStyle = it.color;
    ctx.beginPath();
    ctx.arc(128, it.y - 44, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#f4ebd4";
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = "#f4ebd4";
    ctx.font = "700 26px 'Plex Mono', monospace";
    ctx.fillText(it.title, 128, it.y + 4);
    ctx.font = "600 24px Archivo, sans-serif";
    ctx.fillText(it.sub, 128, it.y + 38);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function drawMeterCanvas(ctx: CanvasRenderingContext2D, threshold: number): void {
  const w = 640;
  const h = 400;
  // Warm incandescent backlit cream face
  const grad = ctx.createRadialGradient(w / 2, h * 0.72, 30, w / 2, h * 0.52, 360);
  grad.addColorStop(0, "#fff8e4");
  grad.addColorStop(0.65, "#f5e6bf");
  grad.addColorStop(1, "#d9c292");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h * 0.94;
  const rOuter = 296;
  const rInner = 248;
  const aStart = Math.PI * 1.18; // left (~-148 deg)
  const aEnd = Math.PI * 1.82;   // right (~-32 deg)
  const angleFor = (p: number) => aStart + Math.max(0, Math.min(1, p)) * (aEnd - aStart);

  // Safe zone band (0 .. threshold)
  ctx.beginPath();
  ctx.arc(cx, cy, (rOuter + rInner) * 0.5, aStart, angleFor(threshold));
  ctx.strokeStyle = "rgba(36,73,65,0.22)";
  ctx.lineWidth = 28;
  ctx.stroke();

  // Bold crimson danger zone (threshold .. 1.0)
  ctx.beginPath();
  ctx.arc(cx, cy, (rOuter + rInner) * 0.5, angleFor(threshold), aEnd);
  ctx.strokeStyle = "#bf291e";
  ctx.lineWidth = 30;
  ctx.stroke();

  // Main scale arc
  ctx.beginPath();
  ctx.arc(cx, cy, rOuter, aStart, aEnd);
  ctx.strokeStyle = "#1c1710";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Ticks and crisp numbers
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i <= 20; i++) {
    const p = i / 20;
    const a = angleFor(p);
    const major = i % 5 === 0;
    const mid = i % 2 === 0;
    const inRed = p >= threshold - 0.001;
    const r0 = major ? rInner - 18 : mid ? rInner - 4 : rInner + 6;
    ctx.strokeStyle = inRed ? "#8c150d" : "#1c1710";
    ctx.lineWidth = major ? 5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * rOuter, cy + Math.sin(a) * rOuter);
    ctx.stroke();

    if (major) {
      const rTxt = rInner - 46;
      ctx.fillStyle = inRed ? "#9e1a12" : "#1c1710";
      ctx.font = "700 32px 'Plex Mono', monospace";
      ctx.fillText(String(i * 5), cx + Math.cos(a) * rTxt, cy + Math.sin(a) * rTxt);
    }
  }

  // Threshold marker triangle
  const aThr = angleFor(threshold);
  ctx.save();
  ctx.translate(cx + Math.cos(aThr) * (rOuter + 14), cy + Math.sin(aThr) * (rOuter + 14));
  ctx.rotate(aThr + Math.PI / 2);
  ctx.fillStyle = "#b8251c";
  ctx.beginPath();
  ctx.moveTo(0, 12); ctx.lineTo(-10, -8); ctx.lineTo(10, -8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Zone text labels
  ctx.font = "700 24px Archivo, sans-serif";
  ctx.fillStyle = "#244941";
  ctx.fillText("LEGIT", cx - 130, 224);
  ctx.fillStyle = "#a81d15";
  ctx.fillText("SPAM ZONE", cx + 118, 224);

  // Center legend
  ctx.fillStyle = "#1f1912";
  ctx.font = "700 30px 'Plex Mono', monospace";
  ctx.fillText("P(SPAM) %", cx, 294);
}

function makeButtonCapTexture(THREE: any, label: string, accent = false): any {
  const [c, ctx] = makeCanvas(256, 160);
  ctx.fillStyle = accent ? "#c7943e" : "#ebe2ca";
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = accent ? "#5e3e0f" : "#7e7460";
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 240, 144);
  ctx.fillStyle = "#1c1610";
  ctx.font = "700 44px Archivo, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 128, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeCartridgeLabel(THREE: any, active: boolean): any {
  const [c, ctx] = makeCanvas(384, 256);
  ctx.fillStyle = active ? "#ebe2ca" : "#e5d3c5";
  ctx.fillRect(0, 0, 384, 256);
  ctx.strokeStyle = active ? "#244941" : "#9c2319";
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 364, 236);

  ctx.fillStyle = "#1d1711";
  ctx.textAlign = "center";
  ctx.font = "700 46px 'Plex Mono', monospace";
  ctx.fillText("NORM-1", 192, 84);
  ctx.font = "700 28px Archivo, sans-serif";
  ctx.fillStyle = active ? "#1e5645" : "#9c2319";
  ctx.fillText(active ? "FILTER SLOTTED" : "BYPASSED (OUT)", 192, 148);
  ctx.font = "600 22px 'Plex Mono', monospace";
  ctx.fillStyle = "#3a3126";
  ctx.fillText(active ? "CLEANING ACTIVE" : "PLAIN MODEL ONLY", 192, 200);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildStudioEnvironment(THREE: any, renderer: any): any {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x1f1a15);

  const addPanel = (w: number, h: number, color: number, pos: [number, number, number], rot: [number, number, number]) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    );
    m.position.set(...pos);
    m.rotation.set(...rot);
    room.add(m);
  };
  // Warm overhead key softbox
  addPanel(8, 5, 0xfff0d6, [-1.5, 5.5, 1.5], [Math.PI / 2, 0, 0]);
  // Cool window fill on right
  addPanel(6, 4, 0xc8dcf0, [6.5, 2.5, 1.0], [0, -Math.PI / 2, 0]);
  // Warm desk lamp bounce on left
  addPanel(5, 3, 0xffd290, [-6.0, 2.2, -1.5], [0, Math.PI / 2, 0]);
  // Subtle front studio bounce card so chrome bezels sparkle
  addPanel(7, 2.5, 0xe8dfd0, [0, 2.8, 6.5], [0, Math.PI, 0]);

  const rt = pmrem.fromScene(room, 0.04);
  pmrem.dispose();
  return rt.texture;
}

/** Builds a curved 3D paper ribbon: flat platen under the pens, curling smoothly
 *  over the left/front lip of the case and resting in an organic curl on the desk.
 *  UV.x runs continuously from 0 (curled tail on desk) to 1 (right supply roller).
 *  UV.y runs from 0 (front edge) to 1 (back edge). */
function buildCurvedPaperGeometry(THREE: any): { geo: any; flatStartU: number; flatEndU: number } {
  // Sample points along the cross-section (x, y) from right supply roller (u=1)
  // across the flat platen (u=1..0.28), over the left chrome roller, down the side,
  // and curling forward/left onto the walnut desk (u=0.28..0).
  const profile: { x: number; y: number; zShift: number; u: number }[] = [];
  const segs = 72;
  const xRight = -0.26;
  const xLeft = -1.76;
  const yPlaten = 0.352;
  const flatEndFrac = 0.72; // 72% of ribbon is flat platen, 28% is curled spill on left-front desk

  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 = left curled tip on desk, 1 = right supply side
    if (t >= 1 - flatEndFrac) {
      // Flat platen region: t in [0.28, 1] -> x in [xLeft, xRight]
      const f = (t - (1 - flatEndFrac)) / flatEndFrac;
      profile.push({
        x: xLeft + f * (xRight - xLeft),
        y: yPlaten + Math.sin(f * Math.PI) * 0.002,
        zShift: 0,
        u: t,
      });
    } else {
      // Curled spill from xLeft down over the lip onto the walnut desk (y=0.015),
      // curving slightly forward (+z) and lifting gracefully at the torn edge!
      const s = 1 - t / (1 - flatEndFrac); // 0 at left roller -> 1 at loose curled tip
      if (s < 0.35) {
        // Rounding over the chrome guide bar (quarter circle drop)
        const a = (s / 0.35) * (Math.PI * 0.55);
        const r = 0.095;
        profile.push({
          x: xLeft - Math.sin(a) * r,
          y: yPlaten - r + Math.cos(a) * r,
          zShift: s * 0.08,
          u: t,
        });
      } else if (s < 0.72) {
        // Graceful cascade down to the walnut desk
        const k = (s - 0.35) / 0.37;
        const ease = k * k * (3 - 2 * k);
        const x0 = xLeft - 0.094;
        const y0 = yPlaten - 0.11;
        profile.push({
          x: x0 - k * 0.24,
          y: y0 * (1 - ease) + 0.016 * ease,
          zShift: 0.028 + ease * 0.09,
          u: t,
        });
      } else {
        // Organic gentle curl resting on the desk and turning up slightly at the tip
        const k = (s - 0.72) / 0.28;
        const x0 = xLeft - 0.334;
        const lift = Math.pow(k, 2.2) * 0.075;
        profile.push({
          x: x0 - k * 0.24 + Math.pow(k, 3) * 0.04,
          y: 0.016 + lift,
          zShift: 0.118 + k * 0.06,
          u: t,
        });
      }
    }
  }

  const depth = 1.18;
  const zHalf = depth / 2;
  const zCenter = 0.02;
  const zSegs = 6;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < profile.length; i++) {
    const p = profile[i]!;
    for (let j = 0; j <= zSegs; j++) {
      const v = j / zSegs; // 0 = front (+Z), 1 = back (-Z)
      const z = zCenter + zHalf - v * depth + p.zShift;
      // Subtle paper edge wave on the curled overhang
      const edgeCurl = p.u < 0.28 ? Math.sin(v * Math.PI) * 0.008 * (1 - p.u / 0.28) : 0;
      positions.push(p.x, p.y + edgeCurl, z);
      uvs.push(p.u, v);
    }
  }

  const stride = zSegs + 1;
  for (let i = 0; i < profile.length - 1; i++) {
    for (let j = 0; j < zSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  return { geo, flatStartU: 1 - flatEndFrac, flatEndU: 1 };
}

function buildFlutedKnob(THREE: any, radius: number, height: number, bakeliteMat: any, chromeMat: any, ivoryMat: any): any {
  const group = new THREE.Group();
  // Chrome bevel base collar
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.16, radius * 1.24, height * 0.26, 32), chromeMat);
  collar.position.y = height * 0.13;
  collar.castShadow = true;
  group.add(collar);

  // Main bakelite drum
  const core = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.92, radius * 1.02, height, 32), bakeliteMat);
  core.position.y = height * 0.58;
  core.castShadow = true;
  group.add(core);

  // 12 fluted grip ribs around circumference
  const flutes = 12;
  for (let i = 0; i < flutes; i++) {
    const a = (i / flutes) * Math.PI * 2;
    const rib = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.11, radius * 0.12, height * 0.9, 8), bakeliteMat);
    rib.position.set(Math.cos(a) * radius * 0.92, height * 0.56, Math.sin(a) * radius * 0.92);
    group.add(rib);
  }

  // Brushed aluminum top cap
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.68, radius * 0.72, height * 0.12, 32), chromeMat);
  cap.position.y = height * 1.08;
  group.add(cap);

  // Crisp ivory pointer line pointing toward -Z at 0 angle
  const pointer = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.15, height * 0.16, radius * 0.85), ivoryMat);
  pointer.position.set(0, height * 1.1, -radius * 0.42);
  group.add(pointer);

  return group;
}

export async function mountMachine(
  canvas: HTMLCanvasElement,
  cb: MachineCallbacks = {},
): Promise<MachineHandles | null> {
  let THREE: any;
  try {
    THREE = await import("../docs/three.module.min.js");
  } catch {
    return null;
  }
  let renderer: any;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  if (!renderer.getContext()) return null;

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  let isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  scene.background = new THREE.Color(isDark ? 0x1a1511 : 0x3b2d22);
  scene.environment = buildStudioEnvironment(THREE, renderer);

  const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 40);

  // Lighting: warm desk lamp spotlight + hemisphere studio fill + cool rim
  const hemi = new THREE.HemisphereLight(0xf6efe0, 0x3b2c20, isDark ? 0.55 : 0.92);
  scene.add(hemi);

  const lampSpot = new THREE.SpotLight(0xffdca6, isDark ? 17 : 11, 12, Math.PI * 0.36, 0.62, 1.35);
  lampSpot.position.set(-2.0, 2.05, -0.78);
  lampSpot.target.position.set(-0.2, 0.25, 0.08);
  lampSpot.castShadow = true;
  lampSpot.shadow.mapSize.set(2048, 2048);
  lampSpot.shadow.camera.near = 0.6;
  lampSpot.shadow.camera.far = 9.0;
  lampSpot.shadow.bias = -0.0004;
  lampSpot.shadow.normalBias = 0.018;
  scene.add(lampSpot);
  scene.add(lampSpot.target);

  const keyDir = new THREE.DirectionalLight(0xfff3de, isDark ? 0.65 : 1.15);
  keyDir.position.set(1.8, 4.4, 2.8);
  keyDir.castShadow = true;
  keyDir.shadow.mapSize.set(1024, 1024);
  keyDir.shadow.camera.left = -3.4;
  keyDir.shadow.camera.right = 3.4;
  keyDir.shadow.camera.top = 2.6;
  keyDir.shadow.camera.bottom = -2.6;
  keyDir.shadow.bias = -0.0005;
  scene.add(keyDir);

  const rimDir = new THREE.DirectionalLight(0xc2d5e8, isDark ? 0.35 : 0.5);
  rimDir.position.set(3.2, 1.8, -1.5);
  scene.add(rimDir);

  // Materials
  const woodDark = makeWoodTexture(THREE, true);
  const woodLight = makeWoodTexture(THREE, false);
  const woodMat = new THREE.MeshStandardMaterial({
    map: isDark ? woodDark.map : woodLight.map,
    roughnessMap: isDark ? woodDark.rough : woodLight.rough,
    roughness: 0.72,
    metalness: 0.04,
  });

  const leatherTex = makeLeatherTexture(THREE);
  const leatherMat = new THREE.MeshStandardMaterial({
    map: leatherTex.map,
    bumpMap: leatherTex.bump,
    bumpScale: 0.012,
    roughness: 0.74,
    metalness: 0.06,
  });
  const feltMat = new THREE.MeshStandardMaterial({ color: 0x1b1a18, roughness: 0.96, metalness: 0.0 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe6e4de, roughness: 0.14, metalness: 0.94, envMapIntensity: 1.35 });
  const brushedAluMat = new THREE.MeshStandardMaterial({ color: 0xc2c0b8, roughness: 0.32, metalness: 0.78, envMapIntensity: 1.0 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc89d4c, roughness: 0.24, metalness: 0.88, envMapIntensity: 1.25 });
  const copperMat = new THREE.MeshStandardMaterial({ color: 0xc47242, roughness: 0.28, metalness: 0.86, envMapIntensity: 1.1 });
  const bakeliteMat = new THREE.MeshStandardMaterial({ color: 0x191714, roughness: 0.28, metalness: 0.14, envMapIntensity: 0.9 });
  const ivoryMat = new THREE.MeshStandardMaterial({ color: 0xf4ebd4, roughness: 0.42, metalness: 0.04 });
  const cordMat = new THREE.MeshStandardMaterial({ color: 0x1e1c1a, roughness: 0.65, metalness: 0.08 });
  const phoneBodyMat = new THREE.MeshStandardMaterial({ color: 0x202326, roughness: 0.30, metalness: 0.72, envMapIntensity: 1.1 });
  const lampShadeMat = new THREE.MeshStandardMaterial({ color: 0x1e4038, roughness: 0.28, metalness: 0.35, envMapIntensity: 1.1 });

  const deckTex = makeCrackleEnamelDeck(THREE);
  const enamelMat = new THREE.MeshStandardMaterial({
    map: deckTex.map,
    bumpMap: deckTex.bump,
    bumpScale: 0.008,
    roughness: 0.46,
    metalness: 0.18,
    envMapIntensity: 0.85,
  });
  const enamelPlainMat = new THREE.MeshStandardMaterial({
    color: 0x244941,
    bumpMap: deckTex.bump,
    bumpScale: 0.008,
    roughness: 0.46,
    metalness: 0.18,
  });

  const add = (mesh: any, cast = true, receive = true) => {
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    scene.add(mesh);
    return mesh;
  };

  // Walnut desk
  const desk = add(new THREE.Mesh(new THREE.BoxGeometry(14, 0.16, 9), woodMat), false, true);
  desk.position.set(0, -0.08, 0);

  // Subtle brass desk lamp at back-left (grounding the warm lighting physically!)
  const lampGroup = new THREE.Group();
  lampGroup.position.set(-2.22, 0, -1.08);
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 0.07, 32), brassMat);
  lampBase.position.y = 0.035;
  lampBase.castShadow = true;
  lampGroup.add(lampBase);
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.48, 16), brassMat);
  lampStem.position.set(0, 0.76, 0);
  lampStem.rotation.z = -0.14;
  lampStem.rotation.x = 0.12;
  lampStem.castShadow = true;
  lampGroup.add(lampStem);
  const lampArm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.72, 16), brassMat);
  lampArm.position.set(0.32, 1.54, 0.22);
  lampArm.rotation.z = -1.25;
  lampArm.rotation.y = -0.45;
  lampGroup.add(lampArm);
  const shadeHead = new THREE.Group();
  shadeHead.position.set(0.54, 1.56, 0.36);
  shadeHead.rotation.set(0.32, -0.42, -0.48);
  const shadeCone = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.28, 0.24, 32, 1, true), lampShadeMat);
  shadeCone.material.side = THREE.DoubleSide;
  shadeCone.castShadow = true;
  shadeHead.add(shadeCone);
  const shadeCap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), brassMat);
  shadeCap.position.y = 0.12;
  shadeHead.add(shadeCap);
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff2cc, emissive: 0xffc978, emissiveIntensity: 3.2 });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), bulbMat);
  bulb.position.y = -0.02;
  shadeHead.add(bulb);
  lampGroup.add(shadeHead);
  // The lamp lights the paper, so it must not throw its own arm across the chart.
  lampGroup.traverse((o: any) => { o.castShadow = false; });
  scene.add(lampGroup);

  // =========================================================================
  // POLYGRAPH CASE (x = -1.94 .. +0.76, z = -0.82 .. +0.84)
  // =========================================================================
  const caseX = -0.58;
  const caseW = 2.72;
  const caseD = 1.66;
  const caseH = 0.34;

  // Solid base + recessed walls
  const caseBottom = add(new THREE.Mesh(new THREE.BoxGeometry(caseW, 0.14, caseD), leatherMat));
  caseBottom.position.set(caseX, 0.07, 0.01);

  const wallThick = 0.09;
  const wallH = caseH - 0.14;
  // Back wall
  const backWall = add(new THREE.Mesh(new THREE.BoxGeometry(caseW, wallH, wallThick), leatherMat));
  backWall.position.set(caseX, 0.14 + wallH / 2, 0.01 - caseD / 2 + wallThick / 2);
  // Right wall
  const rightWall = add(new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallH, caseD - wallThick * 2), leatherMat));
  rightWall.position.set(caseX + caseW / 2 - wallThick / 2, 0.14 + wallH / 2, 0.01);
  // Left wall (slightly lowered top lip so chart paper glides cleanly over it!)
  const leftWall = add(new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallH * 0.72, caseD - wallThick * 2), leatherMat));
  leftWall.position.set(caseX - caseW / 2 + wallThick / 2, 0.14 + wallH * 0.36, 0.01);
  // Front wall
  const frontWall = add(new THREE.Mesh(new THREE.BoxGeometry(caseW, wallH, wallThick), leatherMat));
  frontWall.position.set(caseX, 0.14 + wallH / 2, 0.01 + caseD / 2 - wallThick / 2);

  // Chrome perimeter bezel rim around top edge of case
  const rimMat = chromeMat;
  const rimBack = add(new THREE.Mesh(new THREE.BoxGeometry(caseW - 0.04, 0.018, 0.025), rimMat), false);
  rimBack.position.set(caseX, caseH + 0.004, 0.01 - caseD / 2 + 0.045);
  const rimFront = add(new THREE.Mesh(new THREE.BoxGeometry(caseW - 0.04, 0.018, 0.025), rimMat), false);
  rimFront.position.set(caseX, caseH + 0.004, 0.01 + caseD / 2 - 0.045);
  const rimRight = add(new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.018, caseD - 0.08), rimMat), false);
  rimRight.position.set(caseX + caseW / 2 - 0.045, caseH + 0.004, 0.01);

  // 4 Brushed-brass corner protectors
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const guard = add(new THREE.Mesh(new THREE.BoxGeometry(0.11, caseH + 0.01, 0.11), brassMat));
      guard.position.set(caseX + sx * (caseW / 2 - 0.04), caseH / 2, 0.01 + sz * (caseD / 2 - 0.04));
    }
  }

  // Front chrome draw-latches + leatherette carry handle
  for (const lx of [-1.42, 0.26]) {
    const latchPlate = add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.03), chromeMat));
    latchPlate.position.set(lx, 0.20, 0.85);
    const hasp = add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.10, 0.035), brassMat));
    hasp.position.set(lx, 0.22, 0.87);
  }
  const handleLoop = add(new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.026, 12, 28, Math.PI), leatherMat));
  handleLoop.rotation.x = Math.PI / 2;
  handleLoop.position.set(caseX, 0.13, 0.86);
  for (const hx of [caseX - 0.18, caseX + 0.18]) {
    const ring = add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 0.04), chromeMat));
    ring.position.set(hx, 0.15, 0.855);
  }

  // Open Hinged Lid with felt interior + readable brass-riveted calibration placard
  const lidGroup = new THREE.Group();
  lidGroup.position.set(caseX, caseH, 0.01 - caseD / 2 + 0.02);
  lidGroup.rotation.x = -1.26; // Open ~108 degrees
  const lidShell = new THREE.Mesh(new THREE.BoxGeometry(caseW, 0.08, 1.24), leatherMat);
  lidShell.position.set(0, 0.04, -0.62);
  lidShell.castShadow = true;
  lidShell.receiveShadow = true;
  lidGroup.add(lidShell);
  const lidFelt = new THREE.Mesh(new THREE.PlaneGeometry(caseW - 0.14, 1.12), feltMat);
  lidFelt.rotation.x = Math.PI / 2;
  lidFelt.position.set(0, -0.002, -0.62);
  lidGroup.add(lidFelt);
  const lidPlacard = new THREE.Mesh(
    new THREE.PlaneGeometry(2.02, 0.72),
    new THREE.MeshStandardMaterial({ map: makeLidPlacard(THREE), roughness: 0.62, metalness: 0.04 }),
  );
  lidPlacard.rotation.x = Math.PI / 2;
  lidPlacard.position.set(0, -0.005, -0.58);
  lidGroup.add(lidPlacard);
  scene.add(lidGroup);

  // Continuous chrome piano hinge + brass stay struts
  const hinge = add(new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, caseW - 0.16, 16), chromeMat));
  hinge.rotation.z = Math.PI / 2;
  hinge.position.set(caseX, caseH + 0.01, 0.01 - caseD / 2 + 0.02);

  for (const sx of [-1.18, 1.18]) {
    const strut = add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.56, 0.014), brassMat), false);
    strut.position.set(caseX + sx, 0.55, -0.72);
    strut.rotation.x = -0.34;
  }

  // Brushed aluminum inner sub-chassis floor
  const innerFloor = add(new THREE.Mesh(new THREE.BoxGeometry(caseW - 0.18, 0.18, caseD - 0.18), brushedAluMat), false, true);
  innerFloor.position.set(caseX, 0.23, 0.01);

  // =========================================================================
  // LEFT DECK: CHART PAPER PLATEN + CURLING RIBBON + 3 GALVANOMETER PENS
  // =========================================================================
  const platenBase = add(new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.03, 1.32), brushedAluMat), false, true);
  platenBase.position.set(-1.02, 0.335, 0.02);

  // Chrome guide roller on left lip (paper curves right over this!)
  const leftRoller = add(new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1.24, 24), chromeMat));
  leftRoller.rotation.x = Math.PI / 2;
  leftRoller.position.set(-1.78, 0.312, 0.02);

  // Chrome supply drum & chrome hold-down bar on right of platen
  const rightRoller = add(new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 1.24, 24), chromeMat));
  rightRoller.rotation.x = Math.PI / 2;
  rightRoller.position.set(-0.24, 0.355, 0.02);

  // Top & bottom thin chrome paper guide rails
  for (const rz of [-0.59, 0.63]) {
    const rail = add(new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.018, 0.032), chromeMat));
    rail.position.set(-1.02, 0.36, rz);
  }

  // Curved chart paper ribbon mesh with high-res 2048x1024 canvas texture!
  const [paperCanvas, paperCtx] = makeCanvas(2048, 1024);
  const paperTex = new THREE.CanvasTexture(paperCanvas);
  paperTex.colorSpace = THREE.SRGBColorSpace;
  paperTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);

  const { geo: paperGeo, flatStartU, flatEndU } = buildCurvedPaperGeometry(THREE);
  const paperMat = new THREE.MeshStandardMaterial({
    color: 0xbab6ac, // keeps the inks saturated under the lamp
    envMapIntensity: 0.35,
    map: paperTex,
    roughness: 0.84,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const paperMesh = add(new THREE.Mesh(paperGeo, paperMat), true, true);
  paperMesh.userData.paper = true;

  // Galvanometer housing & 3 inkwells on the right edge of the platen
  const galvoBlock = add(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 1.24), enamelPlainMat));
  galvoBlock.position.set(-0.20, 0.375, 0.02);
  const galvoLegend = add(new THREE.Mesh(
    new THREE.PlaneGeometry(0.21, 0.86),
    new THREE.MeshStandardMaterial({ map: makeChannelLegend(THREE), roughness: 0.5 }),
  ), false);
  galvoLegend.rotation.x = -Math.PI / 2;
  galvoLegend.position.set(-0.18, 0.422, 0.02);

  // 3 Galvanometer pivots, inkwells, counterweights, chrome arms, and colored nibs
  const penPivots: any[] = [];
  const penColors = [0xc22b20, 0x1e5c94, 0x2a7a3e];
  const penZ = [-0.30, 0.0, 0.30];
  for (let i = 0; i < 3; i++) {
    const z = penZ[i]!;
    // Miniature glass ink bottle with visible colored ink
    const inkBottle = add(new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.030, 0.068, 16),
      new THREE.MeshStandardMaterial({ color: penColors[i], roughness: 0.16, metalness: 0.15, envMapIntensity: 1.4 }),
    ));
    inkBottle.position.set(-0.14, 0.452, z - 0.11);
    const bottleCap = add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.018, 12), brassMat));
    bottleCap.position.set(-0.14, 0.492, z - 0.11);

    // Brass galvanometer coil barrel & pivot group (rotates around Y to sweep nib!)
    const pivotGroup = new THREE.Group();
    pivotGroup.position.set(-0.27, 0.41, z);

    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.056, 20), brassMat);
    coil.castShadow = true;
    pivotGroup.add(coil);
    const jewelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.068, 12), chromeMat);
    pivotGroup.add(jewelCap);

    // Counterweight behind pivot
    const weight = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.024, 12), brassMat);
    weight.rotation.z = Math.PI / 2;
    weight.position.set(0.06, 0.012, 0);
    pivotGroup.add(weight);

    // Slender stepped chrome capillary pen arm pointing LEFT (-X) onto the paper
    const armLen = 0.44;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0075, armLen, 12), chromeMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(-armLen / 2, 0.012, 0);
    arm.castShadow = true;
    pivotGroup.add(arm);

    // Colored capillary ink tip & nib dipping onto chart paper surface
    const nibCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.010, 0.026, 12), brassMat);
    nibCollar.position.set(-armLen, -0.005, 0);
    pivotGroup.add(nibCollar);
    const nibTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.011, 0.056, 12),
      new THREE.MeshStandardMaterial({ color: penColors[i], roughness: 0.25, metalness: 0.3 }),
    );
    nibTip.rotation.x = Math.PI;
    nibTip.position.set(-armLen, -0.034, 0);
    pivotGroup.add(nibTip);

    scene.add(pivotGroup);
    penPivots.push(pivotGroup);
  }

  // =========================================================================
  // RIGHT DECK: CRACKLE-ENAMEL PANEL, LIT METER, FILTER CARTRIDGE, KNOBS, KEYS
  // =========================================================================
  const deckW = 0.90;
  const deckD = 1.44;
  const deckX = 0.24;
  const deckZ = 0.02;

  const deckBody = add(new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.055, deckD), enamelPlainMat));
  deckBody.position.set(deckX, 0.34, deckZ);
  const deckFace = add(new THREE.Mesh(new THREE.PlaneGeometry(deckW - 0.01, deckD - 0.01), enamelMat), false, true);
  deckFace.rotation.x = -Math.PI / 2;
  deckFace.position.set(deckX, 0.369, deckZ);

  // Slotted chrome deck corner screws
  for (const [sx, sz] of [[-0.41, -0.68], [0.41, -0.68], [-0.41, 0.68], [0.41, 0.68]] as [number, number][]) {
    const screw = add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 16), chromeMat), false);
    screw.position.set(deckX + sx, 0.372, deckZ + sz);
  }

  // --- HERO LIT ANALOGUE VERDICT METER (Largest dial on the deck!) ---
  const meterGroup = new THREE.Group();
  meterGroup.position.set(deckX, 0.43, -0.34);
  meterGroup.rotation.x = 0.34; // Angled nicely toward camera!

  const meterHousing = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.09, 0.46), bakeliteMat);
  meterHousing.castShadow = true;
  meterHousing.receiveShadow = true;
  meterGroup.add(meterHousing);

  // Polished chrome perimeter bezel around meter window
  const meterBezelTop = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.024, 0.03), chromeMat);
  meterBezelTop.position.set(0, 0.048, -0.225);
  meterGroup.add(meterBezelTop);
  const meterBezelBot = meterBezelTop.clone();
  meterBezelBot.position.z = 0.225;
  meterGroup.add(meterBezelBot);
  const meterBezelL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.024, 0.48), chromeMat);
  meterBezelL.position.set(-0.375, 0.048, 0);
  meterGroup.add(meterBezelL);
  const meterBezelR = meterBezelL.clone();
  meterBezelR.position.x = 0.375;
  meterGroup.add(meterBezelR);

  // Lit backlit meter face (map + emissiveMap!)
  const [meterCanvas, meterCtx] = makeCanvas(640, 400);
  drawMeterCanvas(meterCtx, 0.5);
  const meterTex = new THREE.CanvasTexture(meterCanvas);
  meterTex.colorSpace = THREE.SRGBColorSpace;
  meterTex.anisotropy = 8;
  const meterFaceMat = new THREE.MeshStandardMaterial({
    map: meterTex,
    emissive: new THREE.Color(0xffe1b0),
    emissiveMap: meterTex,
    emissiveIntensity: 0.42,
    roughness: 0.45,
  });
  const meterFace = new THREE.Mesh(new THREE.PlaneGeometry(0.70, 0.40), meterFaceMat);
  meterFace.rotation.x = -Math.PI / 2;
  meterFace.position.y = 0.047;
  meterGroup.add(meterFace);

  // Precision crimson needle pivoting from bottom center hub
  const needlePivot = new THREE.Group();
  needlePivot.position.set(0, 0.056, 0.165);
  const needleBlade = new THREE.Mesh(
    new THREE.BoxGeometry(0.009, 0.005, 0.29),
    new THREE.MeshStandardMaterial({ color: 0xb82218, roughness: 0.3, metalness: 0.35 }),
  );
  needleBlade.position.set(0, 0, -0.14);
  needlePivot.add(needleBlade);
  const needleHub = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.030, 0.018, 20), brassMat);
  needlePivot.add(needleHub);
  meterGroup.add(needlePivot);

  // Subtle curved/flat glass cover catching specular reflection
  const meterGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.71, 0.41),
    new THREE.MeshPhysicalMaterial
      ? new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, roughness: 0.06, metalness: 0.1, reflectivity: 0.9 })
      : new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, roughness: 0.08, metalness: 0.2 }),
  );
  meterGlass.rotation.x = -Math.PI / 2;
  meterGlass.position.y = 0.064;
  meterGroup.add(meterGlass);

  // Pilot jewel lamp on bottom-right corner of meter housing
  const jewelMat = new THREE.MeshStandardMaterial({ color: 0xffd796, emissive: 0xffa638, emissiveIntensity: 1.6, roughness: 0.18 });
  const jewelMesh = new THREE.Mesh(new THREE.SphereGeometry(0.026, 20, 14), jewelMat);
  jewelMesh.position.set(0.32, 0.058, 0.17);
  meterGroup.add(jewelMesh);
  const jewelRing = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.007, 10, 24), chromeMat);
  jewelRing.rotation.x = Math.PI / 2;
  jewelRing.position.set(0.32, 0.054, 0.17);
  meterGroup.add(jewelRing);

  scene.add(meterGroup);

  // --- PHYSICAL INSERTABLE "NORMALISER" FILTER CARTRIDGE BAY ---
  const bayX = deckX - 0.22;
  const bayZ = 0.20;
  // Recessed dark bay socket + machined brass bezel
  const bayFrame = add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.026, 0.26), brassMat));
  bayFrame.position.set(bayX, 0.376, bayZ);
  const bayHole = add(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.028, 0.20), bakeliteMat), false);
  bayHole.position.set(bayX, 0.378, bayZ);

  // Filter status jewel lamp right beside bay
  const filterLedMat = new THREE.MeshStandardMaterial({ color: 0x62d98e, emissive: 0x2ec26b, emissiveIntensity: 1.5, roughness: 0.2 });
  const filterLed = add(new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 12), filterLedMat), false);
  filterLed.position.set(bayX + 0.14, 0.394, bayZ - 0.155);

  // The tactile insertable cartridge assembly!
  const cartridgeGroup = new THREE.Group();
  cartridgeGroup.position.set(bayX, 0.42, bayZ);

  const cartBody = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.16, 0.17), bakeliteMat);
  cartBody.castShadow = true;
  cartBody.userData.cartridge = true;
  cartridgeGroup.add(cartBody);

  // Copper edge-connector teeth visible at bottom when pulled out!
  for (let i = -3; i <= 3; i++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.055, 0.03), copperMat);
    tooth.position.set(i * 0.032, -0.095, 0.055);
    tooth.userData.cartridge = true;
    cartridgeGroup.add(tooth);
  }

  // Brass top pull-handle
  const handlePostL = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.045, 12), brassMat);
  handlePostL.position.set(-0.075, 0.10, -0.045);
  handlePostL.userData.cartridge = true;
  cartridgeGroup.add(handlePostL);
  const handlePostR = handlePostL.clone();
  handlePostR.position.x = 0.075;
  handlePostR.userData.cartridge = true;
  cartridgeGroup.add(handlePostR);
  const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.17, 16), brassMat);
  handleBar.rotation.z = Math.PI / 2;
  handleBar.position.set(0, 0.12, -0.045);
  handleBar.userData.cartridge = true;
  cartridgeGroup.add(handleBar);

  // High-contrast top nameplate on cartridge (swaps between ACTIVE and BYPASSED)
  const cartTexIn = makeCartridgeLabel(THREE, true);
  const cartTexOut = makeCartridgeLabel(THREE, false);
  const cartLabelMat = new THREE.MeshStandardMaterial({ map: cartTexIn, roughness: 0.4 });
  const cartLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.145), cartLabelMat);
  cartLabel.rotation.x = -Math.PI / 2;
  cartLabel.position.set(0, 0.082, 0.01);
  cartLabel.userData.cartridge = true;
  cartridgeGroup.add(cartLabel);

  scene.add(cartridgeGroup);

  // --- 3 KNURLED BAKELITE ROTARY KNOBS ---
  const knobPos: Record<KnobId, [number, number, number]> = {
    threshold: [deckX + 0.195, 0.37, 0.06],
    speed: [deckX + 0.08, 0.37, 0.305],
    gain: [deckX + 0.305, 0.37, 0.305],
  };
  const knobRadius: Record<KnobId, number> = { threshold: 0.074, speed: 0.054, gain: 0.054 };
  const knobValues: Record<KnobId, number> = { threshold: 0.5, speed: 0.55, gain: 0.43 };
  const knobGroups: Record<KnobId, any> = {} as any;
  const knobHitTargets: any[] = [];

  (["threshold", "speed", "gain"] as KnobId[]).forEach((id) => {
    const [kx, ky, kz] = knobPos[id];
    const g = buildFlutedKnob(THREE, knobRadius[id], 0.078, bakeliteMat, chromeMat, ivoryMat);
    g.position.set(kx, ky, kz);
    g.traverse((o: any) => { o.userData.knob = id; });
    scene.add(g);
    knobGroups[id] = g;
    knobHitTargets.push(g);
  });

  // --- 5 PHYSICAL ENGRAVED PIANO-KEY PUSH BUTTONS ON FRONT RAIL ---
  // FEED (brass accent) + READ + INTERRO + BEAT IT + NOTES
  const keyDefs: { id: "feed" | ModeId; label: string; accent?: boolean }[] = [
    { id: "feed", label: "FEED", accent: true },
    { id: "read", label: "READ" },
    { id: "interro", label: "QUIZ" },
    { id: "beat", label: "BEAT IT" },
    { id: "notes", label: "NOTES" },
  ];
  const keyMeshes: Record<string, { group: any; baseY: number; targetY: number; ledMat?: any }> = {};
  const keyHitTargets: any[] = [];
  const keyStartX = deckX - 0.34;
  const keyStepX = 0.17;
  const keyZ = 0.585;

  // Chrome surround bezel bar for the keys
  const keyBezel = add(new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.025, 0.15), chromeMat));
  keyBezel.position.set(deckX, 0.376, keyZ);

  keyDefs.forEach((kd, idx) => {
    const kx = keyStartX + idx * keyStepX;
    const g = new THREE.Group();
    const baseY = 0.405;
    g.position.set(kx, baseY, keyZ);

    const capW = 0.145;
    const capH = 0.044;
    const capD = 0.105;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(capW, capH, capD),
      kd.accent ? brassMat : ivoryMat,
    );
    body.castShadow = true;
    body.userData.key = kd.id;
    g.add(body);

    const topLabel = new THREE.Mesh(
      new THREE.PlaneGeometry(capW - 0.008, capD - 0.008),
      new THREE.MeshStandardMaterial({ map: makeButtonCapTexture(THREE, kd.label, !!kd.accent), roughness: 0.38 }),
    );
    topLabel.rotation.x = -Math.PI / 2;
    topLabel.position.y = capH / 2 + 0.001;
    topLabel.userData.key = kd.id;
    g.add(topLabel);

    scene.add(g);
    keyHitTargets.push(g);

    let ledMat: any;
    if (kd.id !== "feed") {
      ledMat = new THREE.MeshStandardMaterial({
        color: 0x666052,
        emissive: 0xffb347,
        emissiveIntensity: kd.id === "read" ? 1.8 : 0.0,
      });
      const dot = add(new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 10), ledMat), false);
      dot.position.set(kx, 0.39, keyZ - 0.095);
    }
    keyMeshes[kd.id] = { group: g, baseY, targetY: kd.id === "read" ? baseY - 0.014 : baseY, ledMat };
  });

  // =========================================================================
  // WIRED SMARTPHONE IN AN ANGLED WALNUT & BRUSHED-ALUMINUM DESK CRADLE
  // =========================================================================
  const phoneRig = new THREE.Group();
  phoneRig.position.set(1.42, 0.0, 0.10);
  phoneRig.rotation.y = -0.22; // Angled slightly inward toward viewer!

  // Heavy walnut + brushed-aluminum angled cradle stand
  const cradleBase = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.06, 0.86), brushedAluMat);
  cradleBase.position.set(0, 0.03, 0.05);
  cradleBase.castShadow = true;
  cradleBase.receiveShadow = true;
  phoneRig.add(cradleBase);
  const cradleBackRest = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.36, 0.07), bakeliteMat);
  cradleBackRest.position.set(0, 0.20, -0.22);
  cradleBackRest.rotation.x = -0.45;
  cradleBackRest.castShadow = true;
  phoneRig.add(cradleBackRest);
  const cradleLip = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.065, 0.05), chromeMat);
  cradleLip.position.set(0, 0.082, 0.46);
  phoneRig.add(cradleLip);

  // Smartphone assembly resting in cradle (tilted 28 deg up toward camera!)
  const phoneTilt = new THREE.Group();
  phoneTilt.position.set(0, 0.34, 0.04);
  phoneTilt.rotation.x = -1.04; // ~30 deg from horizontal -> large, crisp, facing viewer!

  const pW = 0.86;
  const pH = 1.48;
  const pT = 0.068;
  // Rounded phone chassis via ExtrudeGeometry
  const pr = 0.08;
  const ps = new THREE.Shape();
  ps.moveTo(-pW / 2 + pr, -pH / 2);
  ps.lineTo(pW / 2 - pr, -pH / 2);
  ps.quadraticCurveTo(pW / 2, -pH / 2, pW / 2, -pH / 2 + pr);
  ps.lineTo(pW / 2, pH / 2 - pr);
  ps.quadraticCurveTo(pW / 2, pH / 2, pW / 2 - pr, pH / 2);
  ps.lineTo(-pW / 2 + pr, pH / 2);
  ps.quadraticCurveTo(-pW / 2, pH / 2, -pW / 2, pH / 2 - pr);
  ps.lineTo(-pW / 2, -pH / 2 + pr);
  ps.quadraticCurveTo(-pW / 2, -pH / 2, -pW / 2 + pr, -pH / 2);
  const phoneGeo = new THREE.ExtrudeGeometry(ps, {
    depth: pT, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3,
  });
  phoneGeo.translate(0, 0, -pT / 2);
  const phoneChassis = new THREE.Mesh(phoneGeo, phoneBodyMat);
  phoneChassis.castShadow = true;
  phoneChassis.receiveShadow = true;
  phoneTilt.add(phoneChassis);

  // Subtle chrome earpiece bar & home indicator frame
  const earpiece = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.016, 0.008), chromeMat);
  earpiece.position.set(0, pH / 2 - 0.045, pT / 2 + 0.012);
  phoneTilt.add(earpiece);

  // High-res interactive phone screen mesh (540 x 960 CanvasTexture)
  const [phoneCanvas, phoneCtx] = makeCanvas(540, 960);
  const phoneTex = new THREE.CanvasTexture(phoneCanvas);
  phoneTex.colorSpace = THREE.SRGBColorSpace;
  phoneTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);

  const screenW = pW - 0.075;
  const screenH = pH - 0.14;
  const phoneScreenMat = new THREE.MeshStandardMaterial({
    map: phoneTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: phoneTex,
    emissiveIntensity: 0.34,
    roughness: 0.16,
    metalness: 0.05,
  });
  const phoneScreenMesh = new THREE.Mesh(new THREE.PlaneGeometry(screenW, screenH), phoneScreenMat);
  phoneScreenMesh.position.set(0, -0.01, pT / 2 + 0.014);
  phoneScreenMesh.userData.phone = true;
  phoneTilt.add(phoneScreenMesh);

  phoneRig.add(phoneTilt);
  scene.add(phoneRig);

  // Brass input jack on right case wall + coiled black telemetry cable to phone
  const caseJack = add(new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.07, 16), brassMat));
  caseJack.rotation.z = Math.PI / 2;
  caseJack.position.set(caseX + caseW / 2 + 0.025, 0.22, 0.34);

  const cordPts: any[] = [];
  const p0 = new THREE.Vector3(caseX + caseW / 2 + 0.06, 0.22, 0.34);
  const p1 = new THREE.Vector3(1.02, 0.05, 0.44);
  const p2 = new THREE.Vector3(1.06, 0.12, 0.20);
  const baseCurve = new THREE.CatmullRomCurve3([p0, new THREE.Vector3(0.92, 0.10, 0.48), p1, p2]);
  for (let i = 0; i <= 56; i++) {
    const t = i / 56;
    const pt = baseCurve.getPoint(t);
    if (t > 0.14 && t < 0.86) {
      const coilA = t * Math.PI * 18;
      pt.y += Math.sin(coilA) * 0.022;
      pt.z += Math.cos(coilA) * 0.022;
    }
    cordPts.push(pt);
  }
  const cordCurve = new THREE.CatmullRomCurve3(cordPts);
  const cord = add(new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 96, 0.011, 8, false), cordMat), true, false);

  // =========================================================================
  // CHART PAPER CANVAS RENDERER (2048x1024, WORDS UNDER SPIKES + STAMP!)
  // =========================================================================
  let lastSteps: PenStep[] = [];
  let lastUpto = 0;
  let lastGain = 1;
  let lastThreshold = 0.5;
  let lastStamp: VerdictStamp | null = null;
  let paperStartWord = 0;
  let hoveredWordIndex = -1;
  let selectedWordIndex = -1;
  const VISIBLE_WORDS = 10;

  // Map rendered canvas X coordinates back to step indices for 3D raycast hover/tap
  let visibleSlotXs: { index: number; cx: number; uCenter: number }[] = [];

  const redrawPaper = () => {
    const W = 2048;
    const H = 1024;
    const ctx = paperCtx;

    // Warm archival cream chart paper
    ctx.fillStyle = "#f4ecd4";
    ctx.fillRect(0, 0, W, H);

    // Subtle paper fiber shading on curled left tail (u < flatStartU)
    const flatLeftPx = Math.round(flatStartU * W);
    const tailGrad = ctx.createLinearGradient(0, 0, flatLeftPx, 0);
    tailGrad.addColorStop(0, "rgba(65,50,32,0.14)");
    tailGrad.addColorStop(1, "rgba(65,50,32,0.0)");
    ctx.fillStyle = tailGrad;
    ctx.fillRect(0, 0, flatLeftPx, H);

    // Classic green-grey millimeter polygraph grid
    ctx.strokeStyle = "rgba(62,108,82,0.18)";
    ctx.lineWidth = 2;
    for (let x = 0; x < W; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 42); ctx.lineTo(x, H - 150); ctx.stroke();
    }
    for (let y = 42; y <= H - 150; y += 32) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    // Heavier major grid lines every 4 squares
    ctx.strokeStyle = "rgba(52,96,72,0.34)";
    ctx.lineWidth = 2.5;
    for (let x = 0; x < W; x += 128) {
      ctx.beginPath(); ctx.moveTo(x, 42); ctx.lineTo(x, H - 150); ctx.stroke();
    }
    for (const y of [175, 430, 685]) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // Top sprocket margin & bottom word strip divider
    ctx.fillStyle = "#ebe0c2";
    ctx.fillRect(0, 0, W, 42);
    ctx.fillRect(0, H - 150, W, 150);
    ctx.strokeStyle = "#8a7c60";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 42); ctx.lineTo(W, 42);
    ctx.moveTo(0, H - 150); ctx.lineTo(W, H - 150);
    ctx.stroke();

    // Sprocket drive holes along top margin
    ctx.fillStyle = "#5c513f";
    for (let sx = 40; sx < W; sx += 96) {
      ctx.beginPath();
      ctx.arc(sx, 21, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Channel track labels along left edge of flat platen
    ctx.font = "700 30px 'Plex Mono', monospace";
    ctx.textAlign = "left";
    ctx.fillStyle = "#b0261c"; ctx.fillText("WORDING", flatLeftPx + 18, 86);
    ctx.fillStyle = "#1d568a"; ctx.fillText("LINKS & NUM", flatLeftPx + 18, 342);
    ctx.fillStyle = "#266e39"; ctx.fillText("WORD PAIRS", flatLeftPx + 18, 598);

    // Draw the active visible window across the platen, PLUS earlier overflow steps
    // flowing seamlessly onto the curled left tail!
    visibleSlotXs = [];
    const nTotal = lastSteps.length;
    const nDrawn = Math.min(nTotal, lastUpto + 1);
    if (nDrawn === 0) {
      paperTex.needsUpdate = true;
      return;
    }

    // Determine window on flat platen: flatLeftPx + 40 .. W - 155 (leaving room for pen nibs at right!)
    const plotLeft = flatLeftPx + 56;
    const plotRight = W - 165;
    const plotW = plotRight - plotLeft;
    const maxStart = Math.max(0, nTotal - VISIBLE_WORDS);
    const startIdx = Math.max(0, Math.min(paperStartWord, maxStart));
    const slots = Math.min(VISIBLE_WORDS, Math.max(6, nTotal));
    const colStep = plotW / slots;

    // Build x coordinates for EVERY drawn step (steps < startIdx flow out onto the curled left tail!)
    const stepX: number[] = [];
    for (let i = 0; i < nDrawn; i++) {
      const px = plotLeft + (i - startIdx + 0.5) * colStep;
      stepX.push(px);
      if (px >= flatLeftPx - 20 && px <= W - 40) {
        visibleSlotXs.push({ index: i, cx: px, uCenter: px / W });
      }
    }

    // Highlight hovered or selected spike column
    const activeHi = hoveredWordIndex >= 0 ? hoveredWordIndex : selectedWordIndex;
    if (activeHi >= 0 && activeHi < nDrawn) {
      const hx = stepX[activeHi]!;
      if (hx >= 20 && hx <= W - 20) {
        ctx.fillStyle = "rgba(224,162,64,0.28)";
        ctx.fillRect(hx - colStep * 0.42, 44, colStep * 0.84, H - 48);
        ctx.strokeStyle = "#b8741e";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(hx, 44); ctx.lineTo(hx, H - 150);
        ctx.stroke();
      }
    }

    // Draw the 3 ink pen traces!
    const tracks: { key: "wordingDelta" | "linksDelta" | "pairsDelta"; color: string; y0: number }[] = [
      { key: "wordingDelta", color: "#a80f08", y0: 175 },
      { key: "linksDelta", color: "#0b3f78", y0: 430 },
      { key: "pairsDelta", color: "#0d5523", y0: 685 },
    ];
    const amp = 125 * lastGain;
    const clampY = (y: number, y0: number) => Math.max(y0 - 118, Math.min(y0 + 118, y));

    for (const tr of tracks) {
      ctx.strokeStyle = tr.color;
      ctx.lineWidth = 11;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < nDrawn; i++) {
        const px = stepX[i]!;
        if (px < -colStep) continue;
        const val = lastSteps[i]![tr.key];
        const py = clampY(tr.y0 - val * amp, tr.y0);
        // Subtle pen impulse shape: return slightly toward baseline between spikes
        if (!started) {
          ctx.moveTo(px - colStep * 0.35, tr.y0);
          ctx.lineTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px - colStep * 0.35, tr.y0);
          ctx.lineTo(px, py);
        }
      }
      if (started) {
        // Connect straight to current pen nib resting position on the right!
        const lastPx = stepX[nDrawn - 1]!;
        const lastVal = lastSteps[nDrawn - 1]![tr.key];
        const tipX = Math.min(W - 92, lastPx + colStep * 0.45);
        ctx.lineTo(tipX, clampY(tr.y0 - lastVal * amp, tr.y0));
      }
      ctx.stroke();
    }

    // Print each word clearly UNDER its spike + weight tag on strong spikes!
    ctx.textAlign = "center";
    for (let i = 0; i < nDrawn; i++) {
      const px = stepX[i]!;
      if (px < 10 || px > W - 50) continue;
      const s = lastSteps[i]!;
      const mag = Math.abs(s.wordingDelta) + Math.abs(s.linksDelta) + Math.abs(s.pairsDelta);
      const isSpike = mag >= 0.22;

      // Vertical leader tick from word to grid
      ctx.strokeStyle = isSpike ? "rgba(180,45,32,0.55)" : "rgba(70,60,44,0.28)";
      ctx.lineWidth = isSpike ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(px, H - 150);
      ctx.lineTo(px, H - 126);
      ctx.stroke();

      // Word label printed crisp & upright directly under its spike
      const rawWord = s.surface.length > 10 ? `${s.surface.slice(0, 9)}..` : s.surface;
      ctx.fillStyle = isSpike ? "#8c1a12" : "#221c14";
      ctx.font = isSpike ? "700 40px 'Plex Mono', monospace" : "600 36px 'Plex Mono', monospace";
      const rowY = i % 2 === 0 ? H - 84 : H - 40;
      ctx.fillText(rawWord, px, rowY);

      // Peak weight badge for noticeable spikes
      if (mag >= 0.24) {
        const net = s.wordingDelta + s.linksDelta + s.pairsDelta;
        const sign = net >= 0 ? "+" : "";
        ctx.fillStyle = net >= 0 ? "#a81e15" : "#1f5a38";
        ctx.font = "700 32px 'Plex Mono', monospace";
        ctx.fillText(`${sign}${net.toFixed(2)}`, px, 84 + (i % 2) * 28);
      }
    }

    // Scroll indicator if message has more words than visible on platen
    if (nTotal > VISIBLE_WORDS) {
      ctx.fillStyle = "#5a4e3a";
      ctx.font = "600 22px 'Plex Mono', monospace";
      ctx.textAlign = "right";
      const endShown = Math.min(nTotal, startIdx + VISIBLE_WORDS);
      ctx.fillText(`WORDS ${startIdx + 1}-${endShown} OF ${nTotal}`, W - 40, 30);
    }

    // Rubber Verdict Stamp when feed completes!
    if (lastStamp && nDrawn >= nTotal) {
      ctx.save();
      ctx.translate(W - 320, 290);
      ctx.rotate(-0.14);
      const stampColor = lastStamp.kind === "spam" ? "#b31e16" : lastStamp.kind === "fooled" ? "#b85c14" : "#1e6338";
      ctx.strokeStyle = stampColor;
      ctx.fillStyle = "rgba(244,236,212,0.88)";
      ctx.fillRect(-190, -78, 380, 156);
      ctx.lineWidth = 10;
      ctx.strokeRect(-190, -78, 380, 156);
      ctx.lineWidth = 3;
      ctx.strokeRect(-178, -66, 356, 132);
      ctx.fillStyle = stampColor;
      ctx.textAlign = "center";
      ctx.font = "800 54px Archivo, sans-serif";
      ctx.fillText(lastStamp.label, 0, -4);
      ctx.font = "700 30px 'Plex Mono', monospace";
      ctx.fillText(lastStamp.sublabel, 0, 44);
      ctx.restore();
    }

    paperTex.needsUpdate = true;
  };

  // =========================================================================
  // PHONE SCREEN CANVAS RENDERER (540x960, LIVE WORD-BY-WORD HIGHLIGHTING!)
  // =========================================================================
  const drawPhoneScreen = (d: PhoneDisplay) => {
    const W = 540;
    const H = 960;
    const ctx = phoneCtx;

    // Soft daylight-readable phone messaging backdrop
    ctx.fillStyle = "#e6ebe2";
    ctx.fillRect(0, 0, W, H);

    // Top status bar
    ctx.fillStyle = "#1d2622";
    ctx.fillRect(0, 0, W, 62);
    ctx.fillStyle = "#eef2ea";
    ctx.font = "600 22px 'Plex Mono', monospace";
    ctx.textAlign = "left";
    ctx.fillText("OFFLINE", 26, 40);
    ctx.textAlign = "right";
    ctx.fillText("ON-DEVICE", W - 26, 40);

    // Contact / Sender header
    ctx.fillStyle = "#f4f6f1";
    ctx.fillRect(0, 62, W, 94);
    ctx.strokeStyle = "#c4cdc0";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 156); ctx.lineTo(W, 156); ctx.stroke();

    // Sender avatar circle
    ctx.fillStyle = "#244941";
    ctx.beginPath(); ctx.arc(54, 109, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#f4ebd4";
    ctx.font = "700 24px Archivo, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("SMS", 54, 118);

    ctx.textAlign = "left";
    ctx.fillStyle = "#18201c";
    ctx.font = "700 27px Archivo, sans-serif";
    const senderLabel = d.sender ? d.sender : "Incoming Message";
    ctx.fillText(senderLabel.length > 24 ? `${senderLabel.slice(0, 23)}..` : senderLabel, 96, 104);
    ctx.fillStyle = "#4d5c54";
    ctx.font = "600 19px 'Plex Mono', monospace";
    ctx.fillText(d.normalized ? "FILTER: NORM-1 IN" : "FILTER: BYPASSED (OUT)", 96, 136);

    // Incoming SMS Bubble
    const bubbleX = 24;
    const bubbleY = 186;
    const bubbleW = W - 48;
    const padX = 24;
    const padY = 28;
    const fontSize = d.text.length > 155 ? 25 : 29;
    const lineH = fontSize + 13;
    ctx.font = `500 ${fontSize}px Archivo, sans-serif`;

    // Split into display words preserving spaces so we can highlight word-by-word!
    const rawWords = (d.text || "Tap here to type a message...").split(/(\s+)/);
    const activeSurface = d.activeStepIndex >= 0 && d.steps[d.activeStepIndex]
      ? d.steps[d.activeStepIndex]!.surface.toLowerCase()
      : "";

    // Layout lines first to size bubble nicely
    interface LaidWord { text: string; x: number; y: number; w: number; wordIdx: number; }
    const laid: LaidWord[] = [];
    let cx = bubbleX + padX;
    let cy = bubbleY + padY + fontSize;
    let wordCounter = 0;
    const maxLineX = bubbleX + bubbleW - padX;

    for (const part of rawWords) {
      if (!part) continue;
      const isSpace = /^\s+$/.test(part);
      const displayPart = part.replace(/[\u200B-\u200F\uFEFF]/g, "");
      const w = ctx.measureText(displayPart).width;
      if (!isSpace && cx + w > maxLineX && cx > bubbleX + padX) {
        cx = bubbleX + padX;
        cy += lineH;
      }
      laid.push({ text: displayPart, x: cx, y: cy, w, wordIdx: isSpace ? -1 : wordCounter });
      if (!isSpace) wordCounter += 1;
      cx += w;
    }

    const bubbleH = Math.min(540, Math.max(190, cy - bubbleY + 34));

    // Rounded bubble fill + crisp shadow border
    ctx.fillStyle = "#fcfaf3";
    ctx.strokeStyle = "#b8c2b3";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(bubbleX, bubbleY, bubbleW, bubbleH, 22);
    ctx.fill();
    ctx.stroke();

    // Draw words with live highlighting for the active word under the pens!
    const activeWordStep = d.activeStepIndex >= 0 && d.steps[d.activeStepIndex] ? d.steps[d.activeStepIndex]! : null;
    // Map step index proportionally to word index (handles multi-token words cleanly)
    const activeRatio = d.steps.length > 0 && d.activeStepIndex >= 0
      ? d.activeStepIndex / Math.max(1, d.steps.length - 1)
      : -1;
    const approxWordIdx = activeRatio >= 0 ? Math.round(activeRatio * Math.max(0, wordCounter - 1)) : -1;

    ctx.save();
    ctx.beginPath();
    ctx.rect(bubbleX + 8, bubbleY + 8, bubbleW - 16, bubbleH - 16);
    ctx.clip();

    for (const lw of laid) {
      if (lw.wordIdx >= 0 && activeWordStep) {
        const cleanLow = lw.text.toLowerCase().replace(/[^a-z0-9£$€\u0400-\u04FF]/g, "");
        const exactMatch =
          Math.abs(lw.wordIdx - approxWordIdx) <= 2 &&
          (cleanLow === activeSurface || (activeSurface.length >= 2 && cleanLow.includes(activeSurface)));
        if (exactMatch || lw.wordIdx === approxWordIdx) {
          ctx.fillStyle = "#f2c15a";
          ctx.beginPath();
          ctx.roundRect(lw.x - 4, lw.y - fontSize + 2, lw.w + 8, fontSize + 8, 6);
          ctx.fill();
        }
      }
      ctx.fillStyle = "#161a17";
      ctx.fillText(lw.text, lw.x, lw.y);
    }
    ctx.restore();

    // Disguise / normaliser annotation strip beneath bubble when relevant
    if (d.disguiseSummary) {
      const stripY = bubbleY + bubbleH + 18;
      ctx.fillStyle = d.normalized ? "#1e4b40" : "#8f251b";
      ctx.beginPath();
      ctx.roundRect(bubbleX, stripY, bubbleW, 68, 12);
      ctx.fill();
      ctx.fillStyle = "#f7f1e0";
      ctx.font = "600 20px 'Plex Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText(d.disguiseSummary, W / 2, stripY + 42);
    }

    // Bottom composer prompt bar (unmistakably the place to type!)
    const barY = H - 106;
    ctx.fillStyle = "#f7f9f5";
    ctx.fillRect(0, barY - 14, W, 120);
    ctx.strokeStyle = "#bcc5b7";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, barY - 14); ctx.lineTo(W, barY - 14); ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#244941";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(24, barY + 4, W - 48, 72, 36);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#244941";
    ctx.font = "700 24px Archivo, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(d.isEditing ? "Editing message..." : "Tap screen to type or edit message", W / 2, barY + 48);

    phoneTex.needsUpdate = true;
  };

  // =========================================================================
  // ANIMATION STATE & STRICT RENDER-ON-DEMAND LOOP
  // =========================================================================
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const penTarget = [0, 0, 0];
  const penNow = [0, 0, 0];
  let meterTarget = 0;
  let meterNow = 0;
  let normalizerInserted = true;
  let cartridgeLiftNow = 0;
  let cartridgeLiftTarget = 0;
  let hidden = document.hidden;
  let raf = 0;

  const applyKnobRot = (id: KnobId) => {
    const v = knobValues[id];
    const angle = 2.35 - v * 4.7; // rotates smoothly from 7:30 (-2.35) to 4:30 (+2.35)
    knobGroups[id].rotation.y = angle;
  };
  (["threshold", "speed", "gain"] as KnobId[]).forEach(applyKnobRot);

  const renderOnce = () => {
    // Update pen pivot rotations
    for (let i = 0; i < 3; i++) {
      penPivots[i].rotation.y = -(penNow[i] ?? 0) * 0.24;
    }
    // Update verdict needle angle: 0 -> left (+1.0), 1 -> right (-1.0)
    const aNeedle = 1.0 - meterNow * 2.0;
    needlePivot.rotation.y = aNeedle;

    // Update cartridge vertical lift & gentle pull tilt
    cartridgeGroup.position.y = 0.415 + cartridgeLiftNow;
    cartridgeGroup.rotation.x = cartridgeLiftNow * 0.68;

    // Update piano-key heights
    for (const k of Object.values(keyMeshes)) {
      k.group.position.y += (k.targetY - k.group.position.y) * 0.3;
    }

    renderer.render(scene, camera);
  };

  const stepFrame = () => {
    raf = 0;
    if (hidden) return;
    let moving = false;
    const lerp = reduced() ? 1 : 0.22;

    for (let i = 0; i < 3; i++) {
      const diff = (penTarget[i] ?? 0) - (penNow[i] ?? 0);
      if (Math.abs(diff) > 0.001) {
        penNow[i] = (penNow[i] ?? 0) + diff * lerp;
        moving = true;
      } else {
        penNow[i] = penTarget[i] ?? 0;
      }
    }
    const mDiff = meterTarget - meterNow;
    if (Math.abs(mDiff) > 0.001) {
      meterNow += mDiff * (reduced() ? 1 : 0.16);
      moving = true;
    } else {
      meterNow = meterTarget;
    }
    const cDiff = cartridgeLiftTarget - cartridgeLiftNow;
    if (Math.abs(cDiff) > 0.001) {
      cartridgeLiftNow += cDiff * (reduced() ? 1 : 0.18);
      moving = true;
    } else {
      cartridgeLiftNow = cartridgeLiftTarget;
    }
    for (const k of Object.values(keyMeshes)) {
      if (Math.abs(k.targetY - k.group.position.y) > 0.0005) moving = true;
    }

    renderOnce();
    if (moving && !reduced()) {
      raf = requestAnimationFrame(stepFrame);
    }
  };

  const kick = () => {
    if (hidden) return;
    if (reduced()) {
      for (let i = 0; i < 3; i++) penNow[i] = penTarget[i] ?? 0;
      meterNow = meterTarget;
      cartridgeLiftNow = cartridgeLiftTarget;
      for (const k of Object.values(keyMeshes)) k.group.position.y = k.targetY;
      renderOnce();
      return;
    }
    if (!raf) raf = requestAnimationFrame(stepFrame);
  };

  // =========================================================================
  // RESPONSIVE CAMERA FRAMING (1440x900 DESKTOP vs 390x844 MOBILE)
  // =========================================================================
  // On a phone-sized canvas the handset sits in front of the case, not beside it.
  const FRAME_NARROW: [number, number, number][] = [
    [-1.98, 0.36, -0.82], [0.82, 0.6, -0.7], [-1.98, 0, 0.98], [0.82, 0, 0.98],
    [-0.95, 0.05, 2.35], [-0.2, 0.05, 2.35],
  ];
  const FRAME_POINTS: [number, number, number][] = [
    [-1.94, 0.36, -0.82], [0.78, 0.6, -0.7], [-1.98, 0, 0.98], [0.82, 0, 0.98],
    [1.06, 0.75, -0.3], [1.86, 0.75, -0.2], [1.1, 0.05, 0.62], [1.92, 0.05, 0.7],
  ];
  const frameScene = (points: [number, number, number][], dir: number[], free: { x: number; top: number; bottom: number }) => {
    const back = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
    const target = new THREE.Vector3(0, 0.2, 0.05);
    let dist = 5;
    for (let pass = 0; pass < 24; pass++) {
      camera.position.copy(target).addScaledVector(back, dist);
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const q of points) {
        const v = new THREE.Vector3(q[0], q[1], q[2]).project(camera);
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x);
        y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      }
      const halfH = Math.tan((camera.fov * Math.PI) / 360) * dist;
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      target.addScaledVector(right, ((x0 + x1) / 2) * halfH * camera.aspect);
      target.addScaledVector(up, ((y0 + y1) / 2 - (free.top + free.bottom) / 2) * halfH);
      const over = Math.max((x1 - x0) / (2 * free.x), (y1 - y0) / (free.top - free.bottom));
      dist *= 1 + (over - 1) * 0.8;
    }
  };
  const resize = () => {
    const w = canvas.clientWidth || 800;
    const h = canvas.clientHeight || 500;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h, false);
    const aspect = w / Math.max(1, h);
    camera.aspect = aspect;

    // Fit the case and the phone inside the part of the canvas the panels leave free.
    const small = w < 680;
    camera.fov = 28;
    const free = small
      ? { x: 0.97, top: 0.93, bottom: -0.93 }
      : { x: 0.95, top: 1 - (2 * 100) / h, bottom: -1 + (2 * 128) / h };
    cord.visible = !small;
    phoneRig.position.set(small ? -0.58 : 1.42, 0, small ? 1.72 : 0.1);
    phoneRig.rotation.y = small ? 0 : -0.22;
    frameScene(small ? FRAME_NARROW : FRAME_POINTS, small ? [0, 1.5, 1] : [0, 1.14, 1], free);
    camera.updateProjectionMatrix();
    renderOnce();
  };
  resize();

  // =========================================================================
  // INTERACTIVE 3D RAYCASTING (KNOBS, CARTRIDGE, KEYS, PHONE, CHART PAPER!)
  // =========================================================================
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let dragKnob: { id: KnobId; y: number; start: number } | null = null;
  let dragPaper: { x: number; startWord: number; moved: boolean } | null = null;

  const updatePointer = (ev: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
  };

  const spikeFromHit = (hit: any, ev: PointerEvent): SpikeHover | null => {
    if (!hit?.uv || visibleSlotXs.length === 0) return null;
    const u = hit.uv.x as number;
    let best = visibleSlotXs[0]!;
    let dist = Math.abs(best.uCenter - u);
    for (const slot of visibleSlotXs) {
      const d = Math.abs(slot.uCenter - u);
      if (d < dist) { dist = d; best = slot; }
    }
    if (dist > 0.09) return null;
    const step = lastSteps[best.index];
    if (!step) return null;
    return { index: best.index, step, clientX: ev.clientX, clientY: ev.clientY };
  };

  const onPointerDown = (ev: PointerEvent) => {
    updatePointer(ev);
    raycaster.setFromCamera(pointer, camera);

    // 1. Check knobs
    const kHits = raycaster.intersectObjects(knobHitTargets, true);
    if (kHits.length > 0 && kHits[0]!.object.userData.knob) {
      const id = kHits[0]!.object.userData.knob as KnobId;
      dragKnob = { id, y: ev.clientY, start: knobValues[id] };
      canvas.setPointerCapture(ev.pointerId);
      return;
    }

    // 2. Check filter cartridge
    const cHits = raycaster.intersectObject(cartridgeGroup, true);
    if (cHits.length > 0) {
      cb.onCartridgeToggle?.();
      return;
    }

    // 3. Check physical mode & feed keys
    const keyHits = raycaster.intersectObjects(keyHitTargets, true);
    if (keyHits.length > 0 && keyHits[0]!.object.userData.key) {
      const k = keyHits[0]!.object.userData.key as "feed" | ModeId;
      if (k === "feed") {
        // Tactile key press bounce
        const entry = keyMeshes.feed!;
        entry.targetY = entry.baseY - 0.016;
        kick();
        window.setTimeout(() => { entry.targetY = entry.baseY; kick(); }, 180);
        cb.onFeed?.();
      } else {
        cb.onMode?.(k);
      }
      return;
    }

    // 4. Check phone screen
    const pHits = raycaster.intersectObject(phoneScreenMesh, false);
    if (pHits.length > 0) {
      cb.onPhoneClick?.();
      return;
    }

    // 5. Check chart paper (click spike or drag to scroll!)
    const paperHits = raycaster.intersectObject(paperMesh, false);
    if (paperHits.length > 0) {
      dragPaper = { x: ev.clientX, startWord: paperStartWord, moved: false };
      canvas.setPointerCapture(ev.pointerId);
    }
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (dragKnob) {
      const next = Math.max(0, Math.min(1, dragKnob.start + (dragKnob.y - ev.clientY) / 140));
      knobValues[dragKnob.id] = next;
      applyKnobRot(dragKnob.id);
      cb.onKnob?.(dragKnob.id, next);
      kick();
      return;
    }
    if (dragPaper) {
      const dx = ev.clientX - dragPaper.x;
      if (Math.abs(dx) > 6) dragPaper.moved = true;
      if (dragPaper.moved && lastSteps.length > VISIBLE_WORDS) {
        const shift = Math.round(-dx / 38);
        const maxStart = Math.max(0, lastSteps.length - VISIBLE_WORDS);
        const nextStart = Math.max(0, Math.min(maxStart, dragPaper.startWord + shift));
        if (nextStart !== paperStartWord) {
          paperStartWord = nextStart;
          redrawPaper();
          kick();
        }
      }
      return;
    }

    // Hover feedback + spike tooltip
    updatePointer(ev);
    raycaster.setFromCamera(pointer, camera);

    if (raycaster.intersectObject(phoneScreenMesh, false).length > 0) {
      canvas.style.cursor = "text";
      if (hoveredWordIndex !== -1) { hoveredWordIndex = -1; redrawPaper(); kick(); cb.onSpikeHover?.(null); }
      return;
    }
    if (
      raycaster.intersectObject(cartridgeGroup, true).length > 0 ||
      raycaster.intersectObjects(keyHitTargets, true).length > 0
    ) {
      canvas.style.cursor = "pointer";
      if (hoveredWordIndex !== -1) { hoveredWordIndex = -1; redrawPaper(); kick(); cb.onSpikeHover?.(null); }
      return;
    }
    if (raycaster.intersectObjects(knobHitTargets, true).length > 0) {
      canvas.style.cursor = "ns-resize";
      if (hoveredWordIndex !== -1) { hoveredWordIndex = -1; redrawPaper(); kick(); cb.onSpikeHover?.(null); }
      return;
    }

    const paperHits = raycaster.intersectObject(paperMesh, false);
    if (paperHits.length > 0) {
      canvas.style.cursor = "crosshair";
      const info = spikeFromHit(paperHits[0], ev);
      const nextIdx = info ? info.index : -1;
      if (nextIdx !== hoveredWordIndex) {
        hoveredWordIndex = nextIdx;
        redrawPaper();
        kick();
      }
      cb.onSpikeHover?.(info);
      return;
    }

    canvas.style.cursor = "default";
    if (hoveredWordIndex !== -1) {
      hoveredWordIndex = -1;
      redrawPaper();
      kick();
      cb.onSpikeHover?.(null);
    }
  };

  const onPointerUp = (ev: PointerEvent) => {
    if (dragPaper && !dragPaper.moved) {
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const paperHits = raycaster.intersectObject(paperMesh, false);
      const info = paperHits.length > 0 ? spikeFromHit(paperHits[0], ev) : null;
      if (info) {
        selectedWordIndex = info.index;
        redrawPaper();
        kick();
        cb.onSpikeSelect?.(info);
      }
    }
    dragKnob = null;
    dragPaper = null;
  };

  const onWheel = (ev: WheelEvent) => {
    if (lastSteps.length <= VISIBLE_WORDS) return;
    updatePointer(ev);
    raycaster.setFromCamera(pointer, camera);
    if (raycaster.intersectObject(paperMesh, false).length > 0) {
      ev.preventDefault();
      const dir = (ev.deltaX || ev.deltaY) > 0 ? 1 : -1;
      const maxStart = Math.max(0, lastSteps.length - VISIBLE_WORDS);
      paperStartWord = Math.max(0, Math.min(maxStart, paperStartWord + dir));
      redrawPaper();
      kick();
    }
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointerleave", () => {
    if (hoveredWordIndex !== -1) {
      hoveredWordIndex = -1;
      redrawPaper();
      kick();
      cb.onSpikeHover?.(null);
    }
  });
  canvas.addEventListener("wheel", onWheel, { passive: false });

  const onVis = () => {
    hidden = document.hidden;
    if (hidden && raf) { cancelAnimationFrame(raf); raf = 0; }
    else if (!hidden) kick();
  };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("resize", resize);

  const phoneRect = (): PhoneRect | null => {
    phoneTilt.updateWorldMatrix(true, false);
    phoneScreenMesh.updateWorldMatrix(true, false);
    const v = new THREE.Vector3();
    const hw = screenW / 2;
    const hh = screenH / 2;
    const pts = [
      new THREE.Vector3(-hw, hh, 0),
      new THREE.Vector3(hw, hh, 0),
      new THREE.Vector3(hw, -hh, 0),
      new THREE.Vector3(-hw, -hh, 0),
    ].map((local) => {
      v.copy(local).applyMatrix4(phoneScreenMesh.matrixWorld).project(camera);
      return v.clone();
    });
    const r = canvas.getBoundingClientRect();
    const xs = pts.map((p) => (p.x * 0.5 + 0.5) * r.width);
    const ys = pts.map((p) => (-p.y * 0.5 + 0.5) * r.height);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  };

  redrawPaper();
  renderOnce();

  return {
    setPens(w, l, p) {
      penTarget[0] = Math.max(-1.2, Math.min(1.2, w));
      penTarget[1] = Math.max(-1.2, Math.min(1.2, l));
      penTarget[2] = Math.max(-1.2, Math.min(1.2, p));
      kick();
    },
    setTrace(steps, upto, gain, threshold, stamp, highlightIndex) {
      lastSteps = steps;
      lastUpto = upto;
      lastGain = gain;
      lastThreshold = threshold;
      lastStamp = stamp;
      if (highlightIndex !== undefined) selectedWordIndex = highlightIndex;
      // Auto-scroll paper smoothly as words feed through!
      if (steps.length > VISIBLE_WORDS) {
        const targetStart = Math.max(0, Math.min(steps.length - VISIBLE_WORDS, upto - VISIBLE_WORDS + 2));
        paperStartWord = targetStart;
      } else {
        paperStartWord = 0;
      }
      redrawPaper();
      kick();
    },
    setMeter(p, threshold) {
      meterTarget = Math.max(0, Math.min(1, p));
      const thr = threshold ?? lastThreshold;
      if (threshold !== undefined && Math.abs(threshold - lastThreshold) > 0.001) {
        lastThreshold = threshold;
        drawMeterCanvas(meterCtx, threshold);
        meterTex.needsUpdate = true;
      }
      // Shift pilot jewel to crimson alert above threshold
      const alarm = meterTarget >= thr;
      jewelMat.color.setHex(alarm ? 0xff9b8a : 0xffd796);
      jewelMat.emissive.setHex(alarm ? 0xe02e1f : 0xffa638);
      jewelMat.emissiveIntensity = alarm ? 2.1 : 1.4;
      kick();
    },
    setPhone(display) {
      drawPhoneScreen(display);
      kick();
    },
    setKnob(id, value) {
      knobValues[id] = Math.max(0, Math.min(1, value));
      applyKnobRot(id);
      kick();
    },
    setMode(m) {
      (["read", "interro", "beat", "notes"] as ModeId[]).forEach((id) => {
        const entry = keyMeshes[id]!;
        entry.targetY = id === m ? entry.baseY - 0.014 : entry.baseY;
        if (entry.ledMat) entry.ledMat.emissiveIntensity = id === m ? 1.8 : 0.0;
      });
      kick();
    },
    setNormalizer(inserted) {
      normalizerInserted = inserted;
      cartridgeLiftTarget = inserted ? 0.0 : 0.16;
      cartLabelMat.map = inserted ? cartTexIn : cartTexOut;
      cartLabelMat.needsUpdate = true;
      filterLedMat.color.setHex(inserted ? 0x62d98e : 0xff705c);
      filterLedMat.emissive.setHex(inserted ? 0x2ec26b : 0xd93020);
      filterLedMat.emissiveIntensity = inserted ? 1.6 : 1.8;
      kick();
    },
    setLamp(on) {
      lampSpot.intensity = on ? (isDark ? 17 : 11) : 2.5;
      bulbMat.emissiveIntensity = on ? 3.2 : 0.2;
      meterFaceMat.emissiveIntensity = on ? 0.42 : 0.1;
      kick();
    },
    setTheme(dark) {
      isDark = dark;
      scene.background = new THREE.Color(dark ? 0x1a1511 : 0x3b2d22);
      hemi.intensity = dark ? 0.55 : 0.92;
      keyDir.intensity = dark ? 0.65 : 1.15;
      lampSpot.intensity = dark ? 17 : 11;
      woodMat.map = dark ? woodDark.map : woodLight.map;
      woodMat.roughnessMap = dark ? woodDark.rough : woodLight.rough;
      woodMat.needsUpdate = true;
      kick();
    },
    scrollPaperBy(deltaWords) {
      if (lastSteps.length <= VISIBLE_WORDS) return;
      const maxStart = Math.max(0, lastSteps.length - VISIBLE_WORDS);
      paperStartWord = Math.max(0, Math.min(maxStart, paperStartWord + deltaWords));
      redrawPaper();
      kick();
    },
    setPaperScroll(startWord) {
      const maxStart = Math.max(0, lastSteps.length - VISIBLE_WORDS);
      paperStartWord = Math.max(0, Math.min(maxStart, startWord));
      redrawPaper();
      kick();
    },
    getPaperScroll() {
      return { start: paperStartWord, visible: VISIBLE_WORDS, total: lastSteps.length };
    },
    phoneRect,
    resize,
    dispose() {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("resize", resize);
      if (raf) cancelAnimationFrame(raf);
      renderer.dispose();
    },
  };
}
