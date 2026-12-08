import * as THREE from 'three';
import type { SceneEnvMode } from '../sim/types';

export interface EnvSceneHandle {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  applyEnv: (mode: SceneEnvMode, isDyno: boolean) => void;
  step: (dt: number, dist: number, speedMs: number, mode: SceneEnvMode, isDyno: boolean) => void;
  dispose: () => void;
}

function makeAsphaltTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3a3e43';
  ctx.fillRect(0, 0, size, size);

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const bctx = b.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  let seed = 1973;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6500; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const shade = 44 + Math.floor(rand() * 42);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    const r = 1 + rand() * 2;
    ctx.fillRect(x, y, r, r);

    const bShade = 92 + Math.floor(rand() * 82);
    bctx.fillStyle = `rgb(${bShade},${bShade},${bShade})`;
    bctx.fillRect(x, y, r, r);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(16, 4);

  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(16, 4);
  return { map, bump };
}

function makePosterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f4efe6';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#c1272d';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 240, 176);
  ctx.fillStyle = '#c1272d';
  ctx.fillRect(18, 20, 220, 32);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('УЗАМ-412 · ИЖ-2125', 128, 43);
  ctx.fillStyle = '#2b2b2b';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('1478 СМ³ · 75 Л.С.', 128, 86);
  ctx.fillText('ЗАЗОР КЛАПАНОВ 0.15 ММ', 128, 114);
  ctx.fillText('ЗА РУЛЁМ · 1973', 128, 152);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBrickTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#6c7072';
  ctx.fillRect(0, 0, 256, 256);
  const rows = 12;
  const cols = 6;
  const rh = 256 / rows;
  const cw = 256 / cols;
  let seed = 412;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let r = 0; r < rows; r += 1) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col += 1) {
      const shade = 78 + Math.floor(rand() * 26);
      ctx.fillStyle = `rgb(${shade + 8},${shade + 4},${shade})`;
      ctx.fillRect(col * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
  return tex;
}

function drawGridSheetBase(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stepMinor: number,
  stepMajor: number
): void {
  ctx.fillStyle = '#f1e9d5';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(122,108,82,0.20)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += stepMinor) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += stepMinor) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(94,82,60,0.44)';
  ctx.lineWidth = 1.6;
  for (let x = 0; x <= w; x += stepMajor) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += stepMajor) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(18, 18, w - 36, h - 36);
}

function makeBlueprintMatTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  drawGridSheetBase(ctx, 1024, 512, 16, 64);

  // Subtle floor wheelbase & center axis ticks along lower border
  ctx.strokeStyle = 'rgba(180,38,38,0.45)';
  ctx.setLineDash([10, 8]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(40, 256);
  ctx.lineTo(984, 256);
  ctx.stroke();
  ctx.setLineDash([]);

  // Scale ruler along front border
  ctx.fillStyle = '#3b352c';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'center';
  for (let gx = 128; gx <= 896; gx += 128) {
    ctx.fillRect(gx - 1, 480, 2, 12);
    const mm = Math.round(((gx - 512) / 128) * 1000);
    ctx.fillText(`${mm > 0 ? `+${mm}` : mm} ММ`, gx, 474);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBlueprintWallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  drawGridSheetBase(ctx, 1024, 512, 16, 64);

  // Subtle drafting datum lines for car height reference (1425mm roof)
  ctx.strokeStyle = 'rgba(43,43,43,0.34)';
  ctx.setLineDash([8, 8]);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(28, 321);
  ctx.lineTo(996, 321);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#473f33';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'left';
  ctx.fillText('H = 1425 ММ', 34, 314);

  // GOST 2.104 title block ("основная надпись") in bottom-right corner
  ctx.fillStyle = '#f6f0e1';
  ctx.fillRect(720, 408, 286, 86);
  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(720, 408, 286, 86);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(720, 444);
  ctx.lineTo(1006, 444);
  ctx.moveTo(860, 444);
  ctx.lineTo(860, 494);
  ctx.stroke();

  ctx.fillStyle = '#1f1d1a';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ИЖ-2125 «КОМБИ» · 1973', 863, 432);
  ctx.font = 'bold 13px monospace';
  ctx.fillText('ЧЕРТЁЖ · М 1:10', 790, 474);
  ctx.fillText('ГОСТ 2.104', 933, 474);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSkyTexture(topHex: string, midHex: string, horHex: string, stars = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.38, midHex);
  grad.addColorStop(0.54, horHex);
  grad.addColorStop(1, horHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  if (stars) {
    let seed = 8801;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 160; i += 1) {
      const sx = rand() * 256;
      const sy = rand() * 110;
      const a = 0.25 + rand() * 0.75;
      ctx.fillStyle = `rgba(235,244,255,${a.toFixed(2)})`;
      ctx.fillRect(sx, sy, rand() > 0.85 ? 2 : 1, rand() > 0.85 ? 2 : 1);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeGlowDiscTexture(innerRgba: string, midRgba: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.35, midRgba);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeHeadlightPoolTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);

  // Soft elliptical dipped/high beam pools fading smoothly to alpha=0 well inside canvas bounds
  // Right (u -> 1) sits near front bumper (-2.05m), left (u -> 0) projects ahead (-13m)
  const drawSoftBeam = (cx: number, cy: number, rx: number, ry: number, coreAlpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0.45, 0, 0.04, 0, 0, 1.0);
    g.addColorStop(0.0, `rgba(255, 246, 212, ${coreAlpha})`);
    g.addColorStop(0.32, `rgba(255, 236, 178, ${coreAlpha * 0.54})`);
    g.addColorStop(0.68, `rgba(255, 224, 152, ${coreAlpha * 0.16})`);
    g.addColorStop(1.0, 'rgba(255, 212, 132, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Left & right main beam washes + central merged throw + gentle European right-curb fill
  drawSoftBeam(310, 96, 175, 42, 0.56);
  drawSoftBeam(310, 160, 175, 42, 0.56);
  drawSoftBeam(235, 128, 215, 68, 0.34);
  drawSoftBeam(185, 146, 165, 58, 0.18);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeDynoConsoleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0e1714';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#38d399';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, 236, 172);
  ctx.beginPath();
  ctx.moveTo(24, 152);
  ctx.quadraticCurveTo(110, 52, 226, 68);
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#e5e7eb';
  ctx.font = 'bold 16px monospace';
  ctx.fillText('DIN 70020 · WHP', 24, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildRichEnvironments(
  scene: THREE.Scene,
  roadMat: THREE.MeshStandardMaterial,
  roadMesh: THREE.Mesh,
  isSoftwareGl: boolean
): EnvSceneHandle {
  const texturesToDispose: THREE.Texture[] = [];
  const { map: asphaltMap, bump: asphaltBump } = makeAsphaltTextures();
  texturesToDispose.push(asphaltMap, asphaltBump);
  roadMat.map = asphaltMap;
  roadMat.bumpMap = asphaltBump;

  // Sky Dome for rich outdoor horizons (never an empty flat rectangle)
  const skyTexMap = {
    road: makeSkyTexture('#5593c8', '#9ec9e6', '#d8ebf5', false),
    night: makeSkyTexture('#03050c', '#091124', '#16233b', true),
    rain: makeSkyTexture('#2f3944', '#4a5664', '#697682', false),
    winter: makeSkyTexture('#8eb3cb', '#c1d6e3', '#e1ebf0', false),
    sunset: makeSkyTexture('#4b3556', '#c56747', '#f5ae68', false),
  };
  Object.values(skyTexMap).forEach((t) => texturesToDispose.push(t));
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTexMap.road,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(54, 24, 14), skyMat);
  scene.add(skyDome);

  // Warm sunset solar disc visible only in sunset mode
  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(3.8, 24),
    new THREE.MeshBasicMaterial({ color: 0xffd280, fog: false })
  );
  sunDisc.position.set(-42, 7.5, -14);
  sunDisc.lookAt(0, 1, 0);
  scene.add(sunDisc);

  // Dashed centerline & continuous white outer lane edge lines
  const dashGroup = new THREE.Group();
  const dashMat = new THREE.MeshStandardMaterial({ color: 0xebe3ca, roughness: 0.88, metalness: 0 });
  const dashGeo = new THREE.BoxGeometry(2.6, 0.008, 0.13);
  for (let i = -6; i <= 6; i += 1) {
    const dash = new THREE.Mesh(dashGeo, dashMat);
    dash.position.set(i * 6.5, 0.006, 0);
    dashGroup.add(dash);
  }
  const edgeLineGeo = new THREE.BoxGeometry(76, 0.008, 0.12);
  for (const ez of [-3.65, 3.65]) {
    const line = new THREE.Mesh(edgeLineGeo, dashMat);
    line.position.set(0, 0.006, ez);
    dashGroup.add(line);
  }
  scene.add(dashGroup);

  // Gravel & verge ground extensions on both sides
  const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x5c5b4f, roughness: 0.96, metalness: 0 });
  const vergeMat = new THREE.MeshStandardMaterial({ color: 0x45583a, roughness: 0.96, metalness: 0 });
  const shoulderL = new THREE.Mesh(new THREE.PlaneGeometry(78, 2.2), shoulderMat);
  shoulderL.rotation.x = -Math.PI / 2;
  shoulderL.position.set(0, -0.012, -5.0);
  scene.add(shoulderL);
  const shoulderR = shoulderL.clone();
  shoulderR.position.z = 5.0;
  scene.add(shoulderR);

  const vergeL = new THREE.Mesh(new THREE.PlaneGeometry(88, 36), vergeMat);
  vergeL.rotation.x = -Math.PI / 2;
  vergeL.position.set(0, -0.025, -24);
  scene.add(vergeL);
  const vergeR = vergeL.clone();
  vergeR.position.z = 24;
  scene.add(vergeR);

  // Outdoor Roadside Furniture & Nature Group (guardrail, km posts, trees, hills)
  const outdoorGroup = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x8f99a3, roughness: 0.45, metalness: 0.7 });
  const railBeam = new THREE.Mesh(new THREE.BoxGeometry(62, 0.2, 0.06), steelMat);
  railBeam.position.set(0, 0.56, -4.95);
  outdoorGroup.add(railBeam);
  const railPostGeo = new THREE.BoxGeometry(0.08, 0.72, 0.08);
  const railPostMeshes: { mesh: THREE.Mesh; baseX: number }[] = [];
  for (let gx = -27; gx <= 27; gx += 4.5) {
    const post = new THREE.Mesh(railPostGeo, steelMat);
    post.position.set(gx, 0.36, -5.0);
    outdoorGroup.add(post);
    railPostMeshes.push({ mesh: post, baseX: gx });
  }

  // Soviet black-and-white roadside kilometer / reflector posts
  const kmPostMat = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.85, metalness: 0.05 });
  const kmCapMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.85 });
  const kmReflectorMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const kmBodyGeo = new THREE.BoxGeometry(0.11, 0.78, 0.09);
  const kmCapGeo = new THREE.BoxGeometry(0.12, 0.18, 0.1);
  const kmRefGeo = new THREE.BoxGeometry(0.04, 0.09, 0.095);
  const kmPostNodes: { group: THREE.Group; baseX: number }[] = [];
  for (const [kx, kz] of [
    [-12, -4.25],
    [10, -4.25],
    [-4, 4.35],
    [16, 4.35],
  ] as const) {
    const pGroup = new THREE.Group();
    pGroup.position.set(kx, 0, kz);
    const body = new THREE.Mesh(kmBodyGeo, kmPostMat);
    body.position.y = 0.39;
    pGroup.add(body);
    const cap = new THREE.Mesh(kmCapGeo, kmCapMat);
    cap.position.y = 0.72;
    pGroup.add(cap);
    const ref = new THREE.Mesh(kmRefGeo, kmReflectorMat);
    ref.position.y = 0.62;
    pGroup.add(ref);
    outdoorGroup.add(pGroup);
    kmPostNodes.push({ group: pGroup, baseX: kx });
  }

  // Multi-tier Pine & Birch trees framing far highway shoulders (never obstructing camera orbit)
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.92, metalness: 0 });
  const birchMat = new THREE.MeshStandardMaterial({ color: 0xebe6da, roughness: 0.86, metalness: 0 });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0x24472c, roughness: 0.9, metalness: 0 });
  const birchLeafMat = new THREE.MeshStandardMaterial({ color: 0x48763c, roughness: 0.88, metalness: 0 });
  const snowCapMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.9, metalness: 0.02 });
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x3b4d37, roughness: 0.96, metalness: 0 });

  const trunkGeo = new THREE.CylinderGeometry(0.11, 0.16, 1.4, 7);
  const cone1Geo = new THREE.ConeGeometry(1.15, 2.0, 8);
  const cone2Geo = new THREE.ConeGeometry(0.9, 1.7, 8);
  const cone3Geo = new THREE.ConeGeometry(0.6, 1.3, 8);
  const birchCanopyGeo = new THREE.DodecahedronGeometry(1.15, 0);

  const treeSpots: [number, number, number, boolean][] = [
    [-26, -9.2, 1.15, false],
    [-21, -12.5, 0.95, true],
    [-16, -8.8, 1.25, false],
    [-11, -13.2, 1.05, true],
    [-6, -9.0, 0.9, false],
    [-1, -11.8, 1.3, false],
    [4.5, -8.6, 1.0, true],
    [9.5, -12.6, 1.2, false],
    [15, -9.4, 1.1, true],
    [21, -11.5, 1.25, false],
    [27, -9.5, 1.0, false],
    [-24, 12.2, 1.1, false],
    [-14, 13.5, 1.0, true],
    [-3, 14.2, 1.2, false],
    [8, 12.8, 1.05, true],
    [19, 13.4, 1.15, false],
  ];
  const snowTreeCaps: THREE.Mesh[] = [];
  const treeNodes: { group: THREE.Group; baseX: number }[] = [];
  for (const [tx, tz, sc, isBirch] of treeSpots) {
    const tree = new THREE.Group();
    tree.position.set(tx, -0.02, tz);
    tree.scale.setScalar(sc);
    const tr = new THREE.Mesh(trunkGeo, isBirch ? birchMat : trunkMat);
    tr.position.y = 0.7;
    tree.add(tr);
    if (isBirch) {
      const c1 = new THREE.Mesh(birchCanopyGeo, birchLeafMat);
      c1.position.set(0, 2.2, 0);
      c1.scale.set(1.0, 1.25, 0.95);
      tree.add(c1);
      const c2 = new THREE.Mesh(birchCanopyGeo, birchLeafMat);
      c2.position.set(0.45, 1.85, 0.2);
      c2.scale.set(0.75, 0.9, 0.75);
      tree.add(c2);
    } else {
      const l1 = new THREE.Mesh(cone1Geo, pineMat);
      l1.position.y = 1.9;
      tree.add(l1);
      const l2 = new THREE.Mesh(cone2Geo, pineMat);
      l2.position.y = 2.95;
      tree.add(l2);
      const l3 = new THREE.Mesh(cone3Geo, pineMat);
      l3.position.y = 3.85;
      tree.add(l3);
      const cap = new THREE.Mesh(cone3Geo, snowCapMat);
      cap.position.y = 3.92;
      cap.scale.set(0.95, 0.8, 0.95);
      cap.visible = false;
      tree.add(cap);
      snowTreeCaps.push(cap);
    }
    outdoorGroup.add(tree);
    treeNodes.push({ group: tree, baseX: tx });
  }

  // Rolling horizon terrain hills
  const hillGeo = new THREE.SphereGeometry(11, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
  for (const [hx, hz, sx, sy, sz] of [
    [-22, -26, 1.5, 0.28, 0.85],
    [2, -29, 1.8, 0.34, 0.9],
    [24, -25, 1.4, 0.25, 0.85],
  ] as const) {
    const hill = new THREE.Mesh(hillGeo, hillMat);
    hill.position.set(hx, -0.05, hz);
    hill.scale.set(sx, sy, sz);
    outdoorGroup.add(hill);
  }
  scene.add(outdoorGroup);

  // Snowbanks along shoulders (visible in winter mode)
  const snowGroup = new THREE.Group();
  const snowBankGeo = new THREE.CylinderGeometry(0.32, 0.48, 66, 8);
  snowBankGeo.rotateZ(Math.PI / 2);
  for (const sz of [-4.25, 4.25]) {
    const bank = new THREE.Mesh(snowBankGeo, snowCapMat);
    bank.position.set(0, 0.04, sz);
    bank.scale.set(1, 0.45, 1.2);
    snowGroup.add(bank);
  }
  scene.add(snowGroup);

  // Night Highway Streetlamps + warm ground sodium pools (visible in night mode)
  const nightLampsGroup = new THREE.Group();
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x3b424b, roughness: 0.6, metalness: 0.5 });
  const lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  const lampPoolTex = makeGlowDiscTexture('rgba(255,212,125,0.48)', 'rgba(255,180,85,0.16)');
  texturesToDispose.push(lampPoolTex);
  const lampPoolMat = new THREE.MeshBasicMaterial({
    map: lampPoolTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const nightPoleNodes: { group: THREE.Group; baseX: number }[] = [];
  for (const lx of [-18, -9, 0, 9, 18]) {
    const pole = new THREE.Group();
    pole.position.set(lx, 0, -5.45);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.8, 8), lampPoleMat);
    mast.position.y = 2.4;
    pole.add(mast);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.45), lampPoleMat);
    arm.position.set(0, 4.7, 0.68);
    pole.add(arm);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.44), lampPoleMat);
    head.position.set(0, 4.68, 1.38);
    pole.add(head);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.34), lampBulbMat);
    bulb.position.set(0, 4.63, 1.38);
    pole.add(bulb);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 4.8), lampPoolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, 0.018, 2.2);
    pole.add(pool);
    nightLampsGroup.add(pole);
    nightPoleNodes.push({ group: pole, baseX: lx });
  }
  scene.add(nightLampsGroup);

  // Rain streaks particle lines (lightweight LineSegments, zero per-frame allocations)
  const rainCount = 130;
  const rainPositions = new Float32Array(rainCount * 2 * 3);
  let rSeed = 2125;
  const rRand = () => {
    rSeed = (rSeed * 1664525 + 1013904223) >>> 0;
    return rSeed / 4294967296;
  };
  for (let i = 0; i < rainCount; i += 1) {
    const rx = (rRand() - 0.5) * 14;
    const ry = rRand() * 5.2;
    const rz = (rRand() - 0.5) * 10;
    rainPositions[i * 6] = rx;
    rainPositions[i * 6 + 1] = ry;
    rainPositions[i * 6 + 2] = rz;
    rainPositions[i * 6 + 3] = rx + 0.08;
    rainPositions[i * 6 + 4] = ry - 0.42;
    rainPositions[i * 6 + 5] = rz;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainLines = new THREE.LineSegments(
    rainGeo,
    new THREE.LineBasicMaterial({ color: 0xcbd8e6, transparent: true, opacity: 0.42 })
  );
  scene.add(rainLines);

  // Rich 3D Soviet Garage Workshop Box (visible in box mode)
  const garageGroup = new THREE.Group();
  const brickTex = makeBrickTexture();
  const posterTex = makePosterTexture();
  texturesToDispose.push(brickTex, posterTex);

  const wallMat = new THREE.MeshStandardMaterial({
    map: brickTex,
    color: 0xd0d4d6,
    roughness: 0.9,
    metalness: 0.04,
  });
  const wainscotMat = new THREE.MeshStandardMaterial({ color: 0x254b42, roughness: 0.68, metalness: 0.06 });
  const gateMat = new THREE.MeshStandardMaterial({ color: 0x2f433b, roughness: 0.58, metalness: 0.35 });

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(14.4, 4.3, 0.26), wallMat);
  backWall.position.set(0, 2.15, -4.45);
  garageGroup.add(backWall);
  const backWainscot = new THREE.Mesh(new THREE.BoxGeometry(14.3, 1.3, 0.28), wainscotMat);
  backWainscot.position.set(0, 0.65, -4.42);
  garageGroup.add(backWainscot);

  // Rear brick wall (+X behind car) with double Soviet steel garage gates
  const rearWall = new THREE.Mesh(new THREE.BoxGeometry(0.26, 4.3, 10.6), wallMat);
  rearWall.position.set(6.8, 2.15, 0);
  garageGroup.add(rearWall);
  const gateFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 2.55, 3.2),
    new THREE.MeshStandardMaterial({ color: 0x1c2022, roughness: 0.7, metalness: 0.4 })
  );
  gateFrame.position.set(6.66, 1.28, 0);
  garageGroup.add(gateFrame);
  for (const gz of [-0.76, 0.76]) {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.42, 1.46), gateMat);
    leaf.position.set(6.62, 1.22, gz);
    garageGroup.add(leaf);
  }

  const poster = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 1.12),
    new THREE.MeshBasicMaterial({ map: posterTex })
  );
  poster.position.set(-1.6, 2.2, -4.28);
  garageGroup.add(poster);

  // Workbench + vise + red 4-drawer Soviet tool chest
  const benchFrameMat = new THREE.MeshStandardMaterial({ color: 0x45565a, roughness: 0.65, metalness: 0.4 });
  const woodTopMat = new THREE.MeshStandardMaterial({ color: 0x7c5836, roughness: 0.84, metalness: 0.04 });
  const benchBase = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.82, 0.74), benchFrameMat);
  benchBase.position.set(2.4, 0.41, -3.88);
  garageGroup.add(benchBase);
  const benchTop = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.06, 0.8), woodTopMat);
  benchTop.position.set(2.4, 0.85, -3.86);
  garageGroup.add(benchTop);
  const vise = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.16, 0.24),
    new THREE.MeshStandardMaterial({ color: 0x2a4562, roughness: 0.45, metalness: 0.65 })
  );
  vise.position.set(1.2, 0.96, -3.6);
  garageGroup.add(vise);

  const cabMat = new THREE.MeshStandardMaterial({ color: 0xb92b27, roughness: 0.48, metalness: 0.4 });
  const toolCab = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.95, 0.56), cabMat);
  toolCab.position.set(0.1, 0.475, -3.9);
  garageGroup.add(toolCab);
  for (let d = 0; d < 4; d += 1) {
    const drawerPull = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.02, 0.03),
      new THREE.MeshStandardMaterial({ color: 0xd9dee3, metalness: 0.85, roughness: 0.2 })
    );
    drawerPull.position.set(0.1, 0.22 + d * 0.2, -3.61);
    garageGroup.add(drawerPull);
  }

  // Red 20L steel jerrycan, blue oil drum, and stacked spare tire
  const jerrycan = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.46, 0.17), cabMat);
  jerrycan.position.set(-0.75, 0.23, -3.96);
  garageGroup.add(jerrycan);

  const drumMat = new THREE.MeshStandardMaterial({ color: 0x204d74, roughness: 0.55, metalness: 0.45 });
  const oilDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.88, 18), drumMat);
  oilDrum.position.set(4.85, 0.44, -3.75);
  garageGroup.add(oilDrum);

  const spareTireMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.9, metalness: 0.04 });
  const spareTireGeo = new THREE.TorusGeometry(0.22, 0.08, 10, 20);
  spareTireGeo.rotateX(Math.PI / 2);
  for (let st = 0; st < 2; st += 1) {
    const tire = new THREE.Mesh(spareTireGeo, spareTireMat);
    tire.position.set(-3.3, 0.09 + st * 0.165, -3.75);
    garageGroup.add(tire);
  }

  // Steel shelf rack on left-back wall
  const shelfFrame = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, 0.46), benchFrameMat);
  shelfFrame.position.set(-3.9, 0.9, -4.0);
  garageGroup.add(shelfFrame);

  // Floor inspection pit rim, steel grate & subtle garage oil-sheen mat under car
  const pitGrate = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.012, 0.95),
    new THREE.MeshStandardMaterial({ color: 0x191b1d, roughness: 0.72, metalness: 0.6 })
  );
  pitGrate.position.set(0, 0.01, 0);
  garageGroup.add(pitGrate);

  const concreteSheen = new THREE.Mesh(
    new THREE.PlaneGeometry(11.6, 8.2),
    new THREE.MeshStandardMaterial({ color: 0x2c3035, roughness: 0.54, metalness: 0.12 })
  );
  concreteSheen.rotation.x = -Math.PI / 2;
  concreteSheen.position.set(0.2, 0.004, -0.4);
  concreteSheen.receiveShadow = !isSoftwareGl;
  garageGroup.add(concreteSheen);

  // Wall-mounted galvanized ventilation pipe behind workbench
  const ductPipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 11.4, 14),
    new THREE.MeshStandardMaterial({ color: 0x6f7780, roughness: 0.45, metalness: 0.65 })
  );
  ductPipe.rotation.z = Math.PI / 2;
  ductPipe.position.set(0.2, 3.38, -4.18);
  garageGroup.add(ductPipe);

  // Overhead twin fluorescent shop lamps
  const lampBarMat = new THREE.MeshStandardMaterial({
    color: 0xf4f9ff,
    emissive: 0xdbeeff,
    emissiveIntensity: 1.45,
  });
  for (const lx of [-1.5, 1.5]) {
    const fixture = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.08, 0.24), benchFrameMat);
    fixture.position.set(lx, 3.65, -0.3);
    garageGroup.add(fixture);
    const tube = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.03, 0.14), lampBarMat);
    tube.position.set(lx, 3.6, -0.3);
    garageGroup.add(tube);
  }

  // Hanging Soviet inspection worklamp ("переноска") — natural glowing bulb + subtle filament bloom (zero fake cone!)
  const dropCord = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, 2.25, 6),
    new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.9 })
  );
  dropCord.position.set(-1.35, 3.05, -1.35);
  garageGroup.add(dropCord);
  const dropHood = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.088, 0.11, 14),
    benchFrameMat
  );
  dropHood.position.set(-1.35, 1.94, -1.35);
  garageGroup.add(dropHood);
  const dropLampGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.048, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe4a8 })
  );
  dropLampGlow.position.set(-1.35, 1.86, -1.35);
  garageGroup.add(dropLampGlow);

  const bulbBloomTex = makeGlowDiscTexture('rgba(255,226,160,0.68)', 'rgba(255,176,72,0.14)');
  texturesToDispose.push(bulbBloomTex);
  const bulbBloomSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: bulbBloomTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  bulbBloomSprite.position.set(-1.35, 1.85, -1.35);
  bulbBloomSprite.scale.set(0.48, 0.48, 1);
  garageGroup.add(bulbBloomSprite);
  scene.add(garageGroup);

  // Photo Studio Group (Curved cyclorama sweep + seamless floor + ceiling softboxes + turntable plinth ring)
  const studioGroup = new THREE.Group();
  const cycMat = new THREE.MeshStandardMaterial({
    color: 0xe6e1d7,
    roughness: 0.74,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const studioFloor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), cycMat);
  studioFloor.rotation.x = -Math.PI / 2;
  studioFloor.position.y = 0.001;
  studioFloor.receiveShadow = !isSoftwareGl;
  studioGroup.add(studioFloor);
  const cycCurvePts: THREE.Vector2[] = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(-3.2, 0),
    new THREE.Vector2(-4.4, 0.3),
    new THREE.Vector2(-5.2, 1.15),
    new THREE.Vector2(-5.5, 2.4),
    new THREE.Vector2(-5.5, 4.8),
  ];
  const cycShape = new THREE.Shape(cycCurvePts);
  const cycWallGeo = new THREE.PlaneGeometry(18, 5.2, 1, 14);
  const cPos = cycWallGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i += 1) {
    const py = cPos.getY(i) + 2.6; // 0..5.2
    const t = py / 5.2;
    const zBack = -4.2 - Math.min(1, t * 2.2) * 1.4;
    const yOut = py < 1.2 ? Math.pow(py / 1.2, 1.6) * 0.85 : 0.85 + (py - 1.2);
    cPos.setY(i, yOut);
    cPos.setZ(i, zBack);
  }
  cycWallGeo.computeVertexNormals();
  const cycWall = new THREE.Mesh(cycWallGeo, cycMat);
  studioGroup.add(cycWall);
  void cycShape;

  // Subtle brushed aluminum turntable border flush on studio cyclorama floor
  const plinthRing = new THREE.Mesh(
    new THREE.RingGeometry(2.58, 2.66, 64),
    new THREE.MeshStandardMaterial({ color: 0x9b968c, roughness: 0.42, metalness: 0.48, side: THREE.DoubleSide })
  );
  plinthRing.rotation.x = -Math.PI / 2;
  plinthRing.position.set(0, 0.011, 0);
  studioGroup.add(plinthRing);

  // Elevated overhead studio softboxes (kept above camera sightlines so side/3/4 views stay clean)
  const softboxMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const softboxFrameMat = new THREE.MeshStandardMaterial({ color: 0x1d2023, roughness: 0.7, metalness: 0.3 });
  for (const sx of [-1.7, 1.7]) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 1.3), softboxFrameMat);
    box.position.set(sx, 4.15, 0);
    box.rotation.x = 0.12;
    studioGroup.add(box);
    const diffuser = new THREE.Mesh(new THREE.PlaneGeometry(2.25, 1.15), softboxMat);
    diffuser.rotation.x = Math.PI / 2 + 0.12;
    diffuser.position.set(sx, 4.1, 0.01);
    studioGroup.add(diffuser);
  }
  scene.add(studioGroup);

  // Blueprint Paper L-shaped Drafting Sheet & Vertical Graph-Paper Wall (visible in paper mode)
  const paperGroup = new THREE.Group();
  const paperTex = makeBlueprintMatTexture();
  const paperWallTex = makeBlueprintWallTexture();
  texturesToDispose.push(paperTex, paperWallTex);
  const paperMat = new THREE.MeshStandardMaterial({
    map: paperTex,
    roughness: 0.94,
    metalness: 0,
    color: 0xffffff,
  });
  const paperWallMat = new THREE.MeshStandardMaterial({
    map: paperWallTex,
    roughness: 0.94,
    metalness: 0,
    color: 0xffffff,
    side: THREE.FrontSide,
  });
  const paperSheet = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 4.6), paperMat);
  paperSheet.rotation.x = -Math.PI / 2;
  paperSheet.position.set(0, 0.011, 0);
  paperGroup.add(paperSheet);

  const paperWall = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 3.8), paperWallMat);
  paperWall.position.set(0, 1.911, -2.30);
  paperGroup.add(paperWall);

  const paperCrease = new THREE.Mesh(
    new THREE.BoxGeometry(8.6, 0.012, 0.014),
    new THREE.MeshBasicMaterial({ color: 0x3b352c })
  );
  paperCrease.position.set(0, 0.015, -2.295);
  paperGroup.add(paperCrease);
  scene.add(paperGroup);

  // Dyno Bay Back Wall & Operator Console Cabinet (visible in rollers/dyno mode)
  const dynoBackdropGroup = new THREE.Group();
  const dynoWall = new THREE.Mesh(
    new THREE.BoxGeometry(14, 4.2, 0.2),
    new THREE.MeshStandardMaterial({ color: 0x252b32, roughness: 0.85, metalness: 0.1 })
  );
  dynoWall.position.set(0, 2.1, -4.5);
  dynoBackdropGroup.add(dynoWall);
  const consoleCab = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 1.35, 0.6),
    new THREE.MeshStandardMaterial({ color: 0x323942, roughness: 0.55, metalness: 0.45 })
  );
  consoleCab.position.set(-2.35, 0.675, -3.2);
  consoleCab.rotation.y = 0.42;
  dynoBackdropGroup.add(consoleCab);
  const consoleTex = makeDynoConsoleTexture();
  texturesToDispose.push(consoleTex);
  const consoleScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.48),
    new THREE.MeshBasicMaterial({ map: consoleTex })
  );
  consoleScreen.position.set(-2.22, 1.05, -2.93);
  consoleScreen.rotation.y = 0.42;
  dynoBackdropGroup.add(consoleScreen);
  const dynoLampBar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.05, 0.2), softboxMat);
  dynoLampBar.position.set(0, 3.55, -0.4);
  dynoBackdropGroup.add(dynoLampBar);
  scene.add(dynoBackdropGroup);

  const applyEnv = (mode: SceneEnvMode, isDyno: boolean) => {
    const isOutdoor = mode === 'road' || mode === 'night' || mode === 'rain' || mode === 'winter' || mode === 'sunset';
    skyDome.visible = isOutdoor;
    if (isOutdoor) {
      skyMat.map = skyTexMap[mode];
      skyMat.needsUpdate = true;
    }
    sunDisc.visible = mode === 'sunset';
    dashGroup.visible = mode === 'road' || mode === 'night' || mode === 'rain' || mode === 'sunset';
    outdoorGroup.visible = isOutdoor;
    shoulderL.visible = isOutdoor;
    shoulderR.visible = isOutdoor;
    vergeL.visible = isOutdoor;
    vergeR.visible = isOutdoor;
    snowGroup.visible = mode === 'winter';
    nightLampsGroup.visible = mode === 'night';
    rainLines.visible = mode === 'rain';

    garageGroup.visible = mode === 'box';
    studioGroup.visible = mode === 'studio';
    paperGroup.visible = mode === 'paper';
    dynoBackdropGroup.visible = mode === 'rollers' || isDyno;

    roadMesh.visible = mode !== 'paper' && mode !== 'studio';

    // Seasonal verge & pine snow caps
    if (mode === 'winter') {
      vergeMat.color.setHex(0xdce5ec);
      shoulderMat.color.setHex(0xc7d2db);
      hillMat.color.setHex(0xb8c5cf);
      pineMat.color.setHex(0x213b2d);
      birchLeafMat.color.setHex(0xa8b4bc);
      for (const cap of snowTreeCaps) cap.visible = true;
    } else if (mode === 'sunset') {
      vergeMat.color.setHex(0x524c2f);
      shoulderMat.color.setHex(0x665645);
      hillMat.color.setHex(0x3a2e2c);
      pineMat.color.setHex(0x233822);
      birchLeafMat.color.setHex(0x8c6d2c);
      for (const cap of snowTreeCaps) cap.visible = false;
    } else if (mode === 'night') {
      vergeMat.color.setHex(0x162018);
      shoulderMat.color.setHex(0x26292e);
      hillMat.color.setHex(0x10161e);
      pineMat.color.setHex(0x132218);
      birchLeafMat.color.setHex(0x1e2c1e);
      for (const cap of snowTreeCaps) cap.visible = false;
    } else {
      vergeMat.color.setHex(0x45583a);
      shoulderMat.color.setHex(0x5c5b4f);
      hillMat.color.setHex(0x3b4d37);
      pineMat.color.setHex(0x24472c);
      birchLeafMat.color.setHex(0x48763c);
      for (const cap of snowTreeCaps) cap.visible = false;
    }
    if (isSoftwareGl) {
      // Keep software GL crisp and fast
      void isSoftwareGl;
    }
  };

  const wrapX = (x: number, span: number) => {
    const half = span * 0.5;
    return ((((x + half) % span) + span) % span) - half;
  };

  const step = (dt: number, dist: number, speedMs: number, mode: SceneEnvMode, isDyno: boolean) => {
    if (!isDyno && Math.abs(speedMs) > 0.04) {
      if (dashGroup.visible) {
        dashGroup.position.x = (((dist % 6.5) + 6.5) % 6.5) - 3.25;
      }
      // Road plane width is 78 m and repeat.x is 16 -> exact UV step is 16 / 78 per meter
      const uvStep = dist * (16 / 78);
      asphaltMap.offset.x = -(uvStep % 1);
      asphaltBump.offset.x = -(uvStep % 1);

      if (outdoorGroup.visible) {
        for (const p of railPostMeshes) p.mesh.position.x = wrapX(p.baseX + dist, 58.5);
        for (const k of kmPostNodes) k.group.position.x = wrapX(k.baseX + dist, 44);
        for (const tr of treeNodes) tr.group.position.x = wrapX(tr.baseX + dist, 60);
      }
      if (nightLampsGroup.visible) {
        for (const np of nightPoleNodes) np.group.position.x = wrapX(np.baseX + dist, 45);
      }
    }
    if (mode === 'rain' && rainLines.visible) {
      const posAttr = rainGeo.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const dropY = dt * 11.5;
      const driftX = dt * (1.8 + Math.min(8, Math.abs(speedMs) * 0.35));
      for (let i = 0; i < rainCount; i += 1) {
        const idx = i * 6;
        arr[idx + 1] -= dropY;
        arr[idx + 4] -= dropY;
        arr[idx] += driftX;
        arr[idx + 3] += driftX;
        if (arr[idx + 1] < 0) {
          arr[idx + 1] += 5.2;
          arr[idx + 4] = arr[idx + 1] - 0.42;
        }
        if (arr[idx] > 7) {
          arr[idx] -= 14;
          arr[idx + 3] = arr[idx] + 0.08;
        }
      }
      posAttr.needsUpdate = true;
    }
  };

  const dispose = () => {
    for (const tex of texturesToDispose) {
      tex.dispose();
    }
  };

  return { asphaltMap, asphaltBump, applyEnv, step, dispose };
}
