// 1960s portable polygraph after the Lafayette/Stoelting briefcase machines:
// silver case, paper bed on the left, three pen arms, channel deck, knob panel.
// Pauses when hidden. Pixel ratio capped at 2.

export interface TraceRow {
  wordingDelta: number;
  linksDelta: number;
  pairsDelta: number;
}

export interface MachineHandles {
  setPens: (wording: number, links: number, pairs: number) => void;
  setPaper: (offset: number) => void;
  setTrace: (rows: TraceRow[], upto: number) => void;
  setLamp: (on: boolean) => void;
  resize: () => void;
  dispose: () => void;
}

export async function mountMachine(canvas: HTMLCanvasElement): Promise<MachineHandles | null> {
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
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40);
  camera.position.set(0.05, 3.15, 1.85);
  camera.lookAt(0.02, 0.22, 0.02);

  scene.add(new THREE.HemisphereLight(0xfff3dc, 0x3a3228, 0.95));
  const key = new THREE.DirectionalLight(0xfff1d2, 1.15);
  key.position.set(1.4, 3.4, 2.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  scene.add(key);
  const lamp = new THREE.PointLight(0xffc27a, 2.6, 8, 1.5);
  lamp.position.set(-1.05, 0.72, 0.72);
  scene.add(lamp);
  scene.add(new THREE.DirectionalLight(0xb9c6d4, 0.28).translateX(-2));

  const metal = new THREE.MeshStandardMaterial({ color: 0xb7b4aa, roughness: 0.38, metalness: 0.62 });
  const metalDark = new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.42, metalness: 0.55 });
  const panel = new THREE.MeshStandardMaterial({ color: 0xc9c6bb, roughness: 0.48, metalness: 0.28 });
  const bakelite = new THREE.MeshStandardMaterial({ color: 0x1a1814, roughness: 0.4, metalness: 0.12 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08d4a, roughness: 0.32, metalness: 0.75 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd8d6d0, roughness: 0.22, metalness: 0.85 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a3424, roughness: 0.78, metalness: 0.04 });
  const phoneMat = new THREE.MeshStandardMaterial({ color: 0x161816, roughness: 0.35, metalness: 0.35 });
  const screenMat = new THREE.MeshStandardMaterial({ color: 0x9aaa96, roughness: 0.28, metalness: 0.08 });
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

  // Case body, lid, latches, handle: the Lafayette photo is a silver briefcase.
  const body = add(new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.28, 1.62), metal));
  body.position.set(-0.12, 0.14, 0);
  const well = add(new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.08, 1.46), metalDark));
  well.position.set(-0.12, 0.26, 0);
  const lid = add(new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.07, 1.62), metal));
  lid.position.set(-0.12, 0.78, -1.12);
  lid.rotation.x = -1.42;
  const lidLip = add(new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.04, 1.48), metalDark));
  lidLip.position.set(-0.12, 0.98, -0.88);
  lidLip.rotation.x = -1.22;

  for (const x of [-1.05, 0.82]) {
    const latch = add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.06), chrome));
    latch.position.set(x, 0.16, 0.82);
  }
  const handle = add(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 8, 18, Math.PI), rubber));
  handle.rotation.x = Math.PI / 2;
  handle.position.set(-0.12, 0.08, 0.92);

  // Paper bed on the left, matching the museum close-up.
  const paperCanvas = document.createElement("canvas");
  paperCanvas.width = 512;
  paperCanvas.height = 256;
  const paperTex = new THREE.CanvasTexture(paperCanvas);
  paperTex.anisotropy = 4;
  const paperMat = new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.88, metalness: 0 });
  const paper = add(new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.012, 1.18), paperMat), false);
  paper.position.set(-0.78, 0.32, 0.02);

  const drawPaperTex = (rows: TraceRow[], upto: number) => {
    const ctx = paperCanvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#f4efe0";
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = "rgba(70,110,80,0.28)";
    ctx.lineWidth = 1;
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
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = 18 + (i / Math.max(1, rows.length - 1)) * 476;
        const y = pen.y0 - rows[i]![pen.key] * 22;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    paperTex.needsUpdate = true;
  };
  drawPaperTex([], 0);

  const roller = add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.2, 20), chrome));
  roller.rotation.x = Math.PI / 2;
  roller.position.set(-1.28, 0.34, 0.02);
  const takeup = roller.clone();
  takeup.position.set(-0.28, 0.34, 0.02);
  scene.add(takeup);

  // Three pen arms over the paper.
  const penArms: any[] = [];
  const penTips: any[] = [];
  const penColors = [0xb42318, 0x1f4e79, 0x2f6b3a];
  for (let i = 0; i < 3; i++) {
    const z = -0.32 + i * 0.32;
    const pivot = add(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.06, 12), brass));
    pivot.position.set(-0.22, 0.4, z);
    const arm = add(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.018, 0.018), chrome));
    arm.position.set(-0.52, 0.4, z);
    const wellInk = add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 10), bakelite));
    wellInk.position.set(-0.78, 0.42, z);
    const tip = add(new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.004, 0.1, 8), new THREE.MeshStandardMaterial({ color: penColors[i], roughness: 0.35 })));
    tip.position.set(-0.82, 0.36, z);
    penArms.push(arm);
    penTips.push(tip);
  }

  // Channel deck and knob panel, as on the Lafayette top plate.
  const deck = add(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 1.28), panel));
  deck.position.set(0.18, 0.33, 0);
  for (let i = 0; i < 4; i++) {
    const card = add(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.035, 0.26), metal));
    card.position.set(0.18, 0.38, -0.45 + i * 0.3);
    const centre = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 14), bakelite));
    centre.position.set(0.38, 0.42, -0.45 + i * 0.3);
  }

  const knobPanel = add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 1.28), panel));
  knobPanel.position.set(0.92, 0.33, 0);
  const knobs: any[] = [];
  const knobXY: [number, number][] = [[0.78, -0.38], [0.78, -0.08], [0.78, 0.22], [1.05, -0.38], [1.05, -0.08], [1.05, 0.22]];
  for (const [x, z] of knobXY) {
    const k = add(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.05, 18), bakelite));
    k.position.set(x, 0.39, z);
    const cap = add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 12), chrome));
    cap.position.set(x, 0.425, z);
    knobs.push(k);
  }
  const gauge = add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 24), chrome));
  gauge.position.set(0.92, 0.38, 0.48);
  const face = add(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.032, 24), new THREE.MeshStandardMaterial({ color: 0xf2ead4, roughness: 0.6 })));
  face.position.set(0.92, 0.39, 0.48);

  // Front control strip.
  const front = add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.16, 0.08), metalDark));
  front.position.set(-0.12, 0.2, 0.78);
  for (let i = 0; i < 5; i++) {
    const fk = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 14), bakelite));
    fk.rotation.x = Math.PI / 2;
    fk.position.set(-0.85 + i * 0.28, 0.2, 0.84);
  }

  const bulb = add(new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0xffe1a8, emissive: 0xffb45a, emissiveIntensity: 1.5 }),
  ), false);
  bulb.position.copy(lamp.position);

  // Phone beside the case, wired in.
  const phone = add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.82), phoneMat));
  phone.position.set(1.62, 0.08, 0.18);
  const screen = add(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.012, 0.66), screenMat), false);
  screen.position.set(1.62, 0.12, 0.16);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.4, 0.1, 0.18),
    new THREE.Vector3(1.15, 0.16, 0.42),
    new THREE.Vector3(0.95, 0.28, 0.55),
  ]);
  add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.012, 6, false), wireMat), false);

  let hidden = document.hidden;
  let raf = 0;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const penTarget = [0, 0, 0];
  const penNow = [0, 0, 0];

  const resize = () => {
    const w = canvas.clientWidth || 640;
    const h = canvas.clientHeight || 360;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    if (w < 520) {
      camera.position.set(0.02, 3.35, 2.05);
      camera.lookAt(0.0, 0.2, 0.0);
    } else {
      camera.position.set(0.05, 3.15, 1.85);
      camera.lookAt(0.02, 0.22, 0.02);
    }
  };
  resize();

  const applyPens = () => {
    penTips.forEach((tip, i) => {
      const lift = (penNow[i] ?? 0) * 0.05;
      tip.position.y = 0.36 + lift;
      penArms[i]!.rotation.z = -(penNow[i] ?? 0) * 0.08;
    });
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

  return {
    setPens(w, l, p) {
      penTarget[0] = Math.max(-1, Math.min(1, w));
      penTarget[1] = Math.max(-1, Math.min(1, l));
      penTarget[2] = Math.max(-1, Math.min(1, p));
      kick();
      if (reduced) {
        applyPens();
        renderer.render(scene, camera);
      }
    },
    setPaper() { kick(); },
    setTrace(rows, upto) {
      drawPaperTex(rows, upto);
      kick();
      if (reduced) renderer.render(scene, camera);
    },
    setLamp(on) {
      lamp.intensity = on ? 2.6 : 0.15;
      (bulb.material as any).emissiveIntensity = on ? 1.5 : 0.08;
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
