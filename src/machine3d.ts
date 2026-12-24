// 1960s field polygraph: leatherette case, engraved panels, chromed pens,
// jewel lamp, meter, and a phone whose screen is the input.
// Pauses when hidden. Pixel ratio capped at 2.

export interface TraceRow {
  wordingDelta: number;
  linksDelta: number;
  pairsDelta: number;
}

export type KnobId = "threshold" | "speed" | "gain";

export interface PhoneRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MachineHandles {
  setPens: (wording: number, links: number, pairs: number) => void;
  setPaper: (offset: number) => void;
  setTrace: (rows: TraceRow[], upto: number, gain: number) => void;
  setMeter: (p: number) => void;
  setPhone: (text: string, mark: string) => void;
  setKnob: (id: KnobId, value: number) => void;
  phoneRect: () => PhoneRect | null;
  setLamp: (on: boolean) => void;
  resize: () => void;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function leatherTexture(THREE: any): any {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#2a211c";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const x = (i * 47) % 256;
    const y = (i * 91) % 256;
    ctx.fillStyle = i % 3 === 0 ? "#3a2c24" : "#231c18";
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.strokeStyle = "#c4b49a";
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(8, 8, 240, 240);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function panelTexture(THREE: any, title: string, lines: string[]): any {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = "#c8c4b6";
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = "#2a261c";
  ctx.font = "600 28px Plex Mono, monospace";
  ctx.fillText(title, 18, 40);
  ctx.font = "18px Plex Mono, monospace";
  lines.forEach((line, i) => ctx.fillText(line, 18, 78 + i * 28));
  ctx.strokeStyle = "#6a6558";
  ctx.strokeRect(6, 6, 500, 244);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

function knobTexture(THREE: any, label: string): any {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#c8c4b6";
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#2a261c";
  ctx.fillStyle = "#2a261c";
  ctx.font = "600 16px Plex Mono, monospace";
  ctx.textAlign = "center";
  ctx.fillText(label, 128, 28);
  for (let i = 0; i <= 10; i++) {
    const a = -Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    const r0 = i % 5 === 0 ? 78 : 88;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
    ctx.lineTo(128 + Math.cos(a) * 108, 128 + Math.sin(a) * 108);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

function meterTexture(THREE: any): any {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#f3ead2";
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#2a261c";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 78, 128 + Math.sin(a) * 78);
    ctx.lineTo(128 + Math.cos(a) * 108, 128 + Math.sin(a) * 108);
    ctx.stroke();
  }
  ctx.fillStyle = "#2a261c";
  ctx.font = "600 18px Plex Mono, monospace";
  ctx.textAlign = "center";
  ctx.fillText("P(spam)", 128, 168);
  ctx.fillText("0", 52, 200);
  ctx.fillText("100", 200, 200);
  return new THREE.CanvasTexture(c);
}

function envMap(THREE: any): any {
  const [c, ctx] = makeCanvas(256, 128);
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, "#d8d2c4");
  g.addColorStop(0.45, "#8a8478");
  g.addColorStop(1, "#3a342c");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = "#f2ead8";
  ctx.fillRect(20, 18, 50, 22);
  ctx.fillRect(170, 30, 40, 16);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

function roundedPanel(THREE: any, w: number, d: number, h: number, mat: any): any {
  const r = 0.03;
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -d / 2);
  s.lineTo(w / 2 - r, -d / 2);
  s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  s.lineTo(w / 2, d / 2 - r);
  s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
  s.lineTo(-w / 2 + r, d / 2);
  s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
  s.lineTo(-w / 2, -d / 2 + r);
  s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: h, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geo, mat);
}

export async function mountMachine(
  canvas: HTMLCanvasElement,
  onKnob?: (id: KnobId, value: number) => void,
): Promise<MachineHandles | null> {
  let THREE: any;
  try {
    THREE = await import("../docs/three.module.min.js");
  } catch {
    return null;
  }
  let renderer: any;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  } catch {
    return null;
  }
  if (!renderer.getContext()) return null;

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace ?? renderer.outputColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2b261e);
  scene.environment = envMap(THREE);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40);
  camera.position.set(0.08, 2.85, 2.05);
  camera.lookAt(0.05, 0.22, 0.08);

  scene.add(new THREE.HemisphereLight(0xf4efe4, 0x3a3228, 0.7));
  const key = new THREE.DirectionalLight(0xfff1d2, 0.55);
  key.position.set(1.6, 3.6, 2.0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  scene.add(key);
  const deskLamp = new THREE.PointLight(0xffd7a0, 1.15, 7, 1.6);
  deskLamp.position.set(-1.8, 1.6, 1.4);
  scene.add(deskLamp);
  scene.add(new THREE.DirectionalLight(0xb9c6d4, 0.22).translateX(-2));

  const leather = new THREE.MeshStandardMaterial({
    map: leatherTexture(THREE), color: 0x3a2c24, roughness: 0.72, metalness: 0.06,
  });
  const metal = new THREE.MeshStandardMaterial({ color: 0xb7b4aa, roughness: 0.32, metalness: 0.72, envMapIntensity: 1 });
  const metalDark = new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.38, metalness: 0.62 });
  const panelMat = new THREE.MeshStandardMaterial({ color: 0xc9c6bb, roughness: 0.46, metalness: 0.22 });
  const bakelite = new THREE.MeshStandardMaterial({ color: 0x1a1814, roughness: 0.38, metalness: 0.12 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08d4a, roughness: 0.3, metalness: 0.78 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd8d6d0, roughness: 0.18, metalness: 0.9, envMapIntensity: 1.2 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a3424, roughness: 0.78, metalness: 0.04 });
  const phoneMat = new THREE.MeshStandardMaterial({ color: 0x161816, roughness: 0.32, metalness: 0.4 });
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.6, metalness: 0.08 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x2c2824, roughness: 0.85, metalness: 0.02 });

  const table = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.1, 4.6), wood);
  table.position.y = -0.05;
  table.receiveShadow = true;
  scene.add(table);

  const add = (mesh: any, cast = true) => {
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };

  const body = add(new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.3, 1.7), leather));
  body.position.set(-0.12, 0.15, 0);
  const well = add(roundedPanel(THREE, 2.42, 1.5, 0.05, metalDark));
  well.position.set(-0.12, 0.28, 0);
  const lid = add(new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.08, 1.7), leather));
  lid.position.set(-0.12, 0.82, -1.18);
  lid.rotation.x = -1.38;
  const hinge = add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 16), chrome));
  hinge.rotation.z = Math.PI / 2;
  hinge.position.set(-0.12, 0.32, -0.82);

  for (const x of [-1.08, 0.84]) {
    const latch = add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.07), chrome));
    latch.position.set(x, 0.18, 0.86);
    const pin = add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.08, 12), brass));
    pin.rotation.x = Math.PI / 2;
    pin.position.set(x, 0.18, 0.9);
  }
  const handle = add(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 10, 24, Math.PI), rubber));
  handle.rotation.x = Math.PI / 2;
  handle.position.set(-0.12, 0.08, 0.96);

  for (const [x, z] of [[-1.28, -0.72], [1.04, -0.72], [-1.28, 0.72], [1.04, 0.72]] as [number, number][]) {
    const screw = add(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 16), chrome));
    screw.position.set(x, 0.31, z);
  }

  const paperCanvas = document.createElement("canvas");
  paperCanvas.width = 512;
  paperCanvas.height = 256;
  const paperTex = new THREE.CanvasTexture(paperCanvas);
  paperTex.anisotropy = 4;
  const paperBed = add(new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.012, 1.18), new THREE.MeshStandardMaterial({ color: 0x6a5a48, roughness: 0.9 })), false);
  paperBed.position.set(-0.78, 0.325, 0.02);
  const paperMat = new THREE.MeshBasicMaterial({ map: paperTex, side: THREE.DoubleSide });
  const paper = add(new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.14), paperMat), false);
  paper.rotation.x = -Math.PI / 2;
  paper.rotation.z = Math.PI / 2;
  paper.position.set(-0.78, 0.342, 0.02);

  let gainNow = 1;
  const drawPaperTex = (rows: TraceRow[], upto: number, gain: number) => {
    const ctx = paperCanvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#f4efe0";
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = "rgba(70,110,80,0.28)";
    for (let x = 0; x < 512; x += 16) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
    }
    for (let y = 0; y < 256; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
    }
    const pens = [
      { key: "wordingDelta" as const, color: "#b42318", y0: 48 },
      { key: "linksDelta" as const, color: "#1f4e79", y0: 128 },
      { key: "pairsDelta" as const, color: "#2f6b3a", y0: 208 },
    ];
    const n = Math.min(Math.max(0, upto + 1), rows.length);
    for (const pen of pens) {
      ctx.strokeStyle = pen.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = 18 + (i / Math.max(1, rows.length - 1)) * 476;
        const y = pen.y0 - rows[i]![pen.key] * 22 * gain;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    paperTex.needsUpdate = true;
  };
  drawPaperTex([], 0, 1);

  const roller = add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.2, 32), chrome));
  roller.rotation.x = Math.PI / 2;
  roller.position.set(-1.32, 0.34, 0.02);
  const takeup = roller.clone();
  takeup.position.set(-0.24, 0.34, 0.02);
  scene.add(takeup);

  const penArms: any[] = [];
  const penTips: any[] = [];
  const penColors = [0xb42318, 0x1f4e79, 0x2f6b3a];
  const penZ = [-0.32, 0, 0.32];
  for (let i = 0; i < 3; i++) {
    const z = penZ[i]!;
    const pivot = add(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 24), brass));
    pivot.position.set(-0.22, 0.4, z);
    const arm = add(new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.78, 16), chrome));
    arm.rotation.z = Math.PI / 2;
    arm.position.set(-0.6, 0.39, z);
    const tip = add(new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.06, 12), new THREE.MeshStandardMaterial({ color: penColors[i], roughness: 0.3, metalness: 0.4 })));
    tip.rotation.x = Math.PI;
    tip.position.set(-0.98, 0.368, z);
    penArms.push(arm);
    penTips.push(tip);
  }

  const deck = add(roundedPanel(THREE, 0.74, 1.3, 0.05, panelMat));
  deck.position.set(0.18, 0.3, 0);
  const deckLabel = add(new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.34),
    new THREE.MeshStandardMaterial({ map: panelTexture(THREE, "CHANNELS", ["WORDING", "LINKS AND NUMBERS", "WORD PAIRS"]), roughness: 0.55 }),
  ), false);
  deckLabel.rotation.x = -Math.PI / 2;
  deckLabel.position.set(0.18, 0.36, -0.28);

  const knobPanel = add(roundedPanel(THREE, 0.72, 1.3, 0.05, panelMat));
  knobPanel.position.set(0.92, 0.3, 0);

  const knobIds: KnobId[] = ["threshold", "speed", "gain"];
  const knobValues: Record<KnobId, number> = { threshold: 0.5, speed: 0.55, gain: 0.5 };
  const knobMeshes: Record<KnobId, any> = {} as any;
  const knobPos: Record<KnobId, [number, number]> = {
    threshold: [0.78, -0.38],
    speed: [1.06, -0.38],
    gain: [0.92, -0.08],
  };
  for (const id of knobIds) {
    const [x, z] = knobPos[id];
    const plate = add(new THREE.Mesh(
      new THREE.CircleGeometry(0.11, 48),
      new THREE.MeshStandardMaterial({ map: knobTexture(THREE, id.toUpperCase()), roughness: 0.5 }),
    ), false);
    plate.rotation.x = -Math.PI / 2;
    plate.position.set(x, 0.355, z);
    const skirt = add(new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.028, 48), bakelite));
    skirt.position.set(x, 0.38, z);
    const k = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.052, 0.045, 48), bakelite));
    k.position.set(x, 0.41, z);
    const index = add(new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.012, 0.04), chrome));
    index.position.set(x, 0.435, z - 0.02);
    k.userData.knob = id;
    skirt.userData.knob = id;
    knobMeshes[id] = k;
    (k as any).index = index;
  }
  for (const [x, z] of [[0.78, 0.22], [1.06, 0.22]] as [number, number][]) {
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.044, 0.04, 48), bakelite)).position.set(x, 0.39, z);
  }

  const meterFace = add(new THREE.Mesh(
    new THREE.CircleGeometry(0.1, 48),
    new THREE.MeshStandardMaterial({ map: meterTexture(THREE), roughness: 0.45 }),
  ), false);
  meterFace.rotation.x = -Math.PI / 2;
  meterFace.position.set(0.92, 0.358, 0.48);
  const bezel = add(new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.012, 12, 48), chrome));
  bezel.rotation.x = Math.PI / 2;
  bezel.position.set(0.92, 0.36, 0.48);
  const needle = add(new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.08), new THREE.MeshStandardMaterial({ color: 0xb42318 })));
  needle.position.set(0.92, 0.37, 0.48);

  const plate = add(new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.16),
    new THREE.MeshStandardMaterial({
      map: panelTexture(THREE, "SMISHIELD", ["FIELD POLYGRAPH", "SER. 1964-D", "WORDS, NOT HONESTY"]),
      roughness: 0.5,
    }),
  ), false);
  plate.rotation.x = -Math.PI / 2;
  plate.position.set(0.18, 0.362, 0.42);

  const front = add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.16, 0.08), metalDark));
  front.position.set(-0.12, 0.2, 0.8);
  const power = add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.05), bakelite));
  power.position.set(-0.95, 0.22, 0.86);
  for (let i = 0; i < 6; i++) {
    const vent = add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.012, 0.02), metal));
    vent.position.set(-0.55 + i * 0.12, 0.22, 0.86);
  }

  const jewel = add(new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 24, 16),
    new THREE.MeshStandardMaterial({ color: 0xffe1a8, emissive: 0xffb45a, emissiveIntensity: 1.1 }),
  ), false);
  jewel.position.set(0.55, 0.24, 0.84);
  const jewelBezel = add(new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 10, 24), chrome));
  jewelBezel.position.copy(jewel.position);

  const phone = add(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.88), phoneMat));
  phone.position.set(1.58, 0.08, 0.2);
  const [phoneCanvas, phoneCtx] = makeCanvas(256, 480);
  const phoneTex = new THREE.CanvasTexture(phoneCanvas);
  const screen = add(new THREE.Mesh(
    new THREE.PlaneGeometry(0.4, 0.74),
    new THREE.MeshStandardMaterial({ map: phoneTex, roughness: 0.28, metalness: 0.05 }),
  ), false);
  screen.rotation.x = -Math.PI / 2;
  screen.position.set(1.58, 0.115, 0.18);
  screen.userData.phone = true;

  const drawPhone = (text: string, mark: string) => {
    phoneCtx.fillStyle = "#d5ddcf";
    phoneCtx.fillRect(0, 0, 256, 480);
    phoneCtx.fillStyle = "#1a1c18";
    phoneCtx.font = "18px Archivo, sans-serif";
    const words = text.split(/(\s+)/);
    let x = 12;
    let y = 36;
    for (const w of words) {
      const width = phoneCtx.measureText(w).width;
      if (x + width > 244) { x = 12; y += 24; }
      if (mark && w.trim() === mark) {
        phoneCtx.fillStyle = "#f3ead2";
        phoneCtx.fillRect(x - 1, y - 16, width + 2, 20);
        phoneCtx.fillStyle = "#1a1c18";
      }
      phoneCtx.fillText(w, x, y);
      x += width;
    }
    phoneTex.needsUpdate = true;
  };
  drawPhone("", "");

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.44, 0.1, 0.2),
    new THREE.Vector3(1.18, 0.16, 0.44),
    new THREE.Vector3(0.98, 0.28, 0.56),
  ]);
  add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.012, 8, false), wireMat), false);

  const applyKnob = (id: KnobId) => {
    const v = knobValues[id];
    const angle = -Math.PI * 0.75 + v * Math.PI * 1.5;
    knobMeshes[id].rotation.y = angle;
    const index = (knobMeshes[id] as any).index;
    const [x, z] = knobPos[id];
    index.position.set(x + Math.sin(angle) * 0.02, 0.435, z - Math.cos(angle) * 0.02);
    index.rotation.y = angle;
  };
  knobIds.forEach(applyKnob);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let drag: { id: KnobId; y: number; start: number } | null = null;
  const setPointer = (ev: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
  };
  const hitKnob = (): KnobId | null => {
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(Object.values(knobMeshes), false);
    return (hits[0]?.object.userData.knob as KnobId) ?? null;
  };
  canvas.addEventListener("pointerdown", (ev) => {
    setPointer(ev);
    const id = hitKnob();
    if (!id) return;
    drag = { id, y: ev.clientY, start: knobValues[id] };
    canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const next = Math.max(0, Math.min(1, drag.start + (drag.y - ev.clientY) / 140));
    knobValues[drag.id] = next;
    applyKnob(drag.id);
    onKnob?.(drag.id, next);
    kick();
  });
  canvas.addEventListener("pointerup", () => { drag = null; });

  let hidden = document.hidden;
  let raf = 0;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const penTarget = [0, 0, 0];
  const penNow = [0, 0, 0];
  let meterP = 0;

  const resize = () => {
    const w = canvas.clientWidth || 640;
    const h = canvas.clientHeight || 360;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    if (w < 520) {
      camera.fov = 50;
      camera.position.set(0.35, 5.1, 3.6);
      camera.lookAt(0.25, 0.1, 0.05);
    } else {
      camera.fov = 32;
      camera.position.set(0.08, 2.85, 2.05);
      camera.lookAt(0.05, 0.22, 0.08);
    }
    camera.updateProjectionMatrix();
  };
  resize();

  const applyPens = () => {
    penTips.forEach((tip, i) => {
      const lift = (penNow[i] ?? 0) * 0.07 * gainNow;
      tip.position.z = penZ[i]! + lift;
      tip.position.x = -0.98;
      tip.position.y = 0.368;
      penArms[i]!.position.z = penZ[i]! + lift * 0.35;
      penArms[i]!.position.x = -0.6;
    });
    const a = Math.PI * 0.75 + meterP * Math.PI * 1.5;
    needle.rotation.y = -a;
  };

  const draw = () => {
    raf = 0;
    if (hidden) return;
    if (!reduced) {
      for (let i = 0; i < 3; i++) penNow[i] = (penNow[i] ?? 0) + ((penTarget[i] ?? 0) - (penNow[i] ?? 0)) * 0.2;
    } else {
      for (let i = 0; i < 3; i++) penNow[i] = penTarget[i] ?? 0;
    }
    applyPens();
    renderer.render(scene, camera);
    if (!reduced) raf = requestAnimationFrame(draw);
  };
  const kick = () => {
    if (!raf && !hidden) raf = requestAnimationFrame(draw);
  };
  const onVis = () => {
    hidden = document.hidden;
    if (hidden) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    } else kick();
  };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("resize", resize);
  kick();
  if (reduced) renderer.render(scene, camera);

  const phoneRect = (): PhoneRect | null => {
    const v = new THREE.Vector3();
    const corners = [
      [-0.2, 0, -0.37], [0.2, 0, -0.37], [0.2, 0, 0.37], [-0.2, 0, 0.37],
    ].map(([x, y, z]) => {
      v.set(screen.position.x + x, screen.position.y + y, screen.position.z + z);
      v.project(camera);
      return v.clone();
    });
    const r = canvas.getBoundingClientRect();
    const xs = corners.map((p) => (p.x * 0.5 + 0.5) * r.width);
    const ys = corners.map((p) => (-p.y * 0.5 + 0.5) * r.height);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  };

  return {
    setPens(w, l, p) {
      penTarget[0] = Math.max(-1, Math.min(1, w));
      penTarget[1] = Math.max(-1, Math.min(1, l));
      penTarget[2] = Math.max(-1, Math.min(1, p));
      kick();
    },
    setPaper() { kick(); },
    setTrace(rows, upto, gain) {
      gainNow = gain;
      drawPaperTex(rows, upto, gain);
      kick();
    },
    setMeter(p) {
      meterP = Math.max(0, Math.min(1, p));
      kick();
    },
    setPhone(text, mark) {
      drawPhone(text, mark);
      kick();
    },
    setKnob(id, value) {
      knobValues[id] = Math.max(0, Math.min(1, value));
      applyKnob(id);
      kick();
    },
    phoneRect,
    setLamp(on) {
      deskLamp.intensity = on ? 1.15 : 0.2;
      (jewel.material as any).emissiveIntensity = on ? 1.1 : 0.08;
      kick();
    },
    resize,
    dispose() {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("resize", resize);
      if (raf) cancelAnimationFrame(raf);
      renderer.dispose();
    },
  };
}
