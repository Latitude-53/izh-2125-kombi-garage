import * as THREE from 'three';

/**
 * Generates a high-contrast procedural automotive studio environment map via PMREMGenerator.
 * Crisp overhead softbox bands, warm key panel, cool horizon sky dome, and dark ground bounce
 * produce realistic clearcoat & mirror-chrome reflections across curved body panels and metalwork.
 */
export function createAutomotiveEnvTexture(
  renderer: THREE.WebGLRenderer,
  variant: 'garage' | 'engine' = 'garage'
): THREE.Texture {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(variant === 'garage' ? 0x1b222c : 0x161a20);

  // High-res sky / automotive studio dome gradient sphere
  const domeCanvas = document.createElement('canvas');
  domeCanvas.width = 512;
  domeCanvas.height = 256;
  const ctx = domeCanvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  if (variant === 'garage') {
    grad.addColorStop(0.0, '#78a5d6');
    grad.addColorStop(0.34, '#dceaf7');
    grad.addColorStop(0.49, '#fff9ee');
    grad.addColorStop(0.515, '#59616c');
    grad.addColorStop(0.68, '#383d45');
    grad.addColorStop(1.0, '#1e2228');
  } else {
    grad.addColorStop(0.0, '#3a4659');
    grad.addColorStop(0.45, '#7c8ba1');
    grad.addColorStop(0.53, '#252930');
    grad.addColorStop(1.0, '#0f1114');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Crisp bright horizon reflection band for curved door beltlines & chrome bumpers
  ctx.fillStyle = 'rgba(255, 252, 245, 0.88)';
  ctx.fillRect(0, 121, 512, 6);
  ctx.fillStyle = 'rgba(220, 234, 248, 0.45)';
  ctx.fillRect(0, 112, 512, 5);

  const domeTex = new THREE.CanvasTexture(domeCanvas);
  domeTex.colorSpace = THREE.SRGBColorSpace;
  const domeMat = new THREE.MeshBasicMaterial({ map: domeTex, side: THREE.BackSide });
  const domeGeo = new THREE.SphereGeometry(28, 36, 18);
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Emissive studio softbox strips & accent panels (create crisp clearcoat & chrome highlights)
  const softboxes: Array<{
    pos: [number, number, number];
    rot: [number, number, number];
    size: [number, number];
    color: number;
  }> =
    variant === 'garage'
      ? [
          { pos: [0, 10.5, 0], rot: [Math.PI / 2, 0, 0], size: [16, 2.8], color: 0xffffff },
          { pos: [0, 9.8, 4.2], rot: [Math.PI / 2 + 0.25, 0, 0], size: [14, 1.8], color: 0xf7fbff },
          { pos: [-7.5, 7.2, 6.2], rot: [0.65, -0.5, 0], size: [10, 2.3], color: 0xfff4df },
          { pos: [7.5, 7.2, -6.2], rot: [-0.65, 0.5, 0], size: [10, 2.3], color: 0xd6ecff },
          { pos: [0, 3.2, 11.5], rot: [0, Math.PI, 0], size: [18, 1.5], color: 0xffffff },
          { pos: [0, 3.2, -11.5], rot: [0, 0, 0], size: [18, 1.5], color: 0xe6f2ff },
          { pos: [-11.5, 2.4, 0], rot: [0, Math.PI / 2, 0], size: [14, 1.4], color: 0xffefd6 },
          { pos: [11.5, 2.4, 0], rot: [0, -Math.PI / 2, 0], size: [14, 1.4], color: 0xedf6ff },
          { pos: [-10, -1.5, 2], rot: [-0.25, Math.PI / 2, 0], size: [14, 3.5], color: 0xbec8d6 },
        ]
      : [
          { pos: [0, 9, 2], rot: [Math.PI / 2.2, 0, 0], size: [10, 3.5], color: 0xffffff },
          { pos: [-6, 5, 6], rot: [0.5, -0.7, 0], size: [6, 3], color: 0xffefd6 },
          { pos: [6, 4, -5], rot: [-0.4, 0.7, 0], size: [6, 3], color: 0xcbe3ff },
          { pos: [0, 1.5, 8], rot: [0, Math.PI, 0], size: [10, 1.6], color: 0xf5f9ff },
        ];

  const boxGeos: THREE.PlaneGeometry[] = [];
  const boxMats: THREE.MeshBasicMaterial[] = [];
  for (const sb of softboxes) {
    const g = new THREE.PlaneGeometry(sb.size[0], sb.size[1]);
    const m = new THREE.MeshBasicMaterial({ color: sb.color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(sb.pos[0], sb.pos[1], sb.pos[2]);
    mesh.rotation.set(sb.rot[0], sb.rot[1], sb.rot[2]);
    envScene.add(mesh);
    boxGeos.push(g);
    boxMats.push(m);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromScene(envScene, 0.015);
  pmrem.dispose();
  domeGeo.dispose();
  domeMat.dispose();
  domeTex.dispose();
  for (const g of boxGeos) g.dispose();
  for (const m of boxMats) m.dispose();

  return target.texture;
}

/**
 * Generates high-contrast FG-140 / DDR-Ruhla optical glass color, emissive, normal & roughness maps
 * with vertical Fresnel prisms, asymmetric European 15-deg dipped-beam cut, and molded edge rim.
 */
export function makeHeadlightGlassTextures(): {
  colorMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const hc = document.createElement('canvas');
  hc.width = size;
  hc.height = size;
  const hctx = hc.getContext('2d')!;
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, size, size);

  // Albedo/color map for subtle crystal glass groove tint & molded perimeter gasket rim
  const cc = document.createElement('canvas');
  cc.width = size;
  cc.height = size;
  const cctx = cc.getContext('2d')!;
  cctx.fillStyle = '#d8e4ee';
  cctx.fillRect(0, 0, size, size);

  // Emissive map so illuminated FG-140 glass reveals vertical flutes & hot center instead of flat white
  const ec = document.createElement('canvas');
  ec.width = size;
  ec.height = size;
  const ectx = ec.getContext('2d')!;
  const eBase = ectx.createRadialGradient(size * 0.5, size * 0.5, size * 0.04, size * 0.5, size * 0.5, size * 0.52);
  eBase.addColorStop(0, '#fff7dc');
  eBase.addColorStop(0.32, '#ffd98e');
  eBase.addColorStop(0.7, '#b5843a');
  eBase.addColorStop(1, '#2a1d0b');
  ectx.fillStyle = eBase;
  ectx.fillRect(0, 0, size, size);

  // Vertical Fresnel cylindrical ribs (stronger in outer & upper bands, clearer optical window in middle)
  const colW = 14;
  for (let x = 0; x < size; x += colW) {
    const u = x / size;
    const ctrDist = Math.abs(u - 0.5);
    const amp = 32 + ctrDist * 55;
    const g = hctx.createLinearGradient(x, 0, x + colW, 0);
    g.addColorStop(0, `rgb(${128 - amp},${128 - amp},${128 - amp})`);
    g.addColorStop(0.5, `rgb(${128 + amp},${128 + amp},${128 + amp})`);
    g.addColorStop(1, `rgb(${128 - amp},${128 - amp},${128 - amp})`);
    hctx.fillStyle = g;
    hctx.fillRect(x, 0, colW, size);

    // Crisp glass prism ridge refraction streaks on colorMap & emissiveMap
    const cg = cctx.createLinearGradient(x, 0, x + colW, 0);
    cg.addColorStop(0, 'rgba(92,114,134,0.62)');
    cg.addColorStop(0.45, 'rgba(248,253,255,0.36)');
    cg.addColorStop(1, 'rgba(92,114,134,0.62)');
    cctx.fillStyle = cg;
    cctx.fillRect(x, 0, colW, size);

    const eg = ectx.createLinearGradient(x, 0, x + colW, 0);
    eg.addColorStop(0, 'rgba(20,14,6,0.38)');
    eg.addColorStop(0.5, 'rgba(255,246,214,0.32)');
    eg.addColorStop(1, 'rgba(20,14,6,0.38)');
    ectx.fillStyle = eg;
    ectx.fillRect(x, 0, colW, size);
  }

  // Horizontal optical band & lower-right ~15deg dipped-beam prism sector (FG-140 / DDR-Ruhla)
  for (const ctxTarget of [hctx, cctx, ectx]) {
    ctxTarget.save();
    ctxTarget.beginPath();
    ctxTarget.moveTo(size * 0.5, size * 0.52);
    ctxTarget.lineTo(size, size * 0.42);
    ctxTarget.lineTo(size, size);
    ctxTarget.lineTo(size * 0.5, size);
    ctxTarget.closePath();
    ctxTarget.clip();
    ctxTarget.translate(size * 0.72, size * 0.72);
    ctxTarget.rotate(-0.24);
    for (let x = -size; x < size; x += 12) {
      if (ctxTarget === hctx) {
        const g = ctxTarget.createLinearGradient(x, 0, x + 12, 0);
        g.addColorStop(0, 'rgba(65,65,65,0.65)');
        g.addColorStop(0.5, 'rgba(215,215,215,0.65)');
        g.addColorStop(1, 'rgba(65,65,65,0.65)');
        ctxTarget.fillStyle = g;
      } else if (ctxTarget === cctx) {
        ctxTarget.fillStyle = (Math.floor(x / 12) % 2 === 0) ? 'rgba(235,244,252,0.28)' : 'rgba(120,138,154,0.32)';
      } else {
        ctxTarget.fillStyle = (Math.floor(x / 12) % 2 === 0) ? 'rgba(255,238,195,0.28)' : 'rgba(40,25,10,0.25)';
      }
      ctxTarget.fillRect(x, -size, 12, size * 2);
    }
    ctxTarget.restore();
  }

  // Horizontal optical separator lines across glass + molded glass rim ring
  hctx.fillStyle = 'rgba(225,225,225,0.55)';
  hctx.fillRect(0, size * 0.36, size, 3);
  hctx.fillRect(0, size * 0.68, size, 3);

  cctx.strokeStyle = 'rgba(235,245,255,0.55)';
  cctx.lineWidth = 2;
  cctx.beginPath();
  cctx.moveTo(0, size * 0.36);
  cctx.lineTo(size, size * 0.36);
  cctx.moveTo(0, size * 0.68);
  cctx.lineTo(size, size * 0.68);
  cctx.stroke();
  cctx.strokeStyle = 'rgba(210,224,236,0.72)';
  cctx.lineWidth = 18;
  cctx.strokeRect(9, 9, size - 18, size - 18);

  ectx.strokeStyle = 'rgba(255,232,175,0.45)';
  ectx.lineWidth = 3;
  ectx.beginPath();
  ectx.moveTo(0, size * 0.36);
  ectx.lineTo(size, size * 0.36);
  ectx.moveTo(0, size * 0.68);
  ectx.lineTo(size, size * 0.68);
  ectx.stroke();

  // Convert height canvas into true tangent-space RGB normal map
  const hData = hctx.getImageData(0, 0, size, size).data;
  const nc = document.createElement('canvas');
  nc.width = size;
  nc.height = size;
  const nctx = nc.getContext('2d')!;
  const nImg = nctx.createImageData(size, size);
  const strength = 2.6;
  for (let y = 0; y < size; y += 1) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(size - 1, y + 1);
    for (let x = 0; x < size; x += 1) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(size - 1, x + 1);
      const dX = (hData[(y * size + xp) * 4] - hData[(y * size + xm) * 4]) / 255;
      const dY = (hData[(yp * size + x) * 4] - hData[(ym * size + x) * 4]) / 255;
      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);

  // Subtle roughness map (valleys frosted 0.24, prism faces glossy 0.04)
  const rc = document.createElement('canvas');
  rc.width = size;
  rc.height = size;
  const rctx = rc.getContext('2d')!;
  rctx.fillStyle = '#141414';
  rctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#3d3d3d';
  for (let x = 0; x < size; x += colW) {
    rctx.fillRect(x, 0, 2, size);
  }

  const colorMap = new THREE.CanvasTexture(cc);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(nc);
  const roughnessMap = new THREE.CanvasTexture(rc);
  return { colorMap, emissiveMap, normalMap, roughnessMap };
}

/**
 * Generates radial parabolic reflector bowl illumination texture (bright around bulb socket, soft chrome rim).
 */
export function makeReflectorGlowTexture(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s * 0.5);
  g.addColorStop(0, '#fff7dc');
  g.addColorStop(0.28, '#ffd98a');
  g.addColorStop(0.68, '#8a622a');
  g.addColorStop(1, '#1a1207');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft atmospheric corona texture with restrained core so optical lens ribs stay crisp behind the glow.
 */
export function makeHeadlightCoronaTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 8, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,244,210,0.42)');
  g.addColorStop(0.28, 'rgba(255,228,162,0.28)');
  g.addColorStop(0.62, 'rgba(255,210,132,0.09)');
  g.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeHeadlightLensTexture(): { bumpMap: THREE.CanvasTexture; alphaMap: THREE.CanvasTexture } {
  const { normalMap, roughnessMap } = makeHeadlightGlassTextures();
  return { bumpMap: normalMap, alphaMap: roughnessMap };
}

/**
 * Fluted vertical ribs for white parking lens + waffle prism grid for amber turn lens.
 */
export function makeCornerLensTextures(): {
  whiteMap: THREE.CanvasTexture;
  whiteEmissiveMap: THREE.CanvasTexture;
  whiteNormal: THREE.CanvasTexture;
  amberMap: THREE.CanvasTexture;
  amberEmissiveMap: THREE.CanvasTexture;
  amberNormal: THREE.CanvasTexture;
} {
  const makeNormalFromHeight = (draw: (ctx: CanvasRenderingContext2D, s: number) => void, strength: number) => {
    const s = 256;
    const hc = document.createElement('canvas');
    hc.width = s;
    hc.height = s;
    const hctx = hc.getContext('2d')!;
    hctx.fillStyle = '#808080';
    hctx.fillRect(0, 0, s, s);
    draw(hctx, s);
    const hd = hctx.getImageData(0, 0, s, s).data;
    const nc = document.createElement('canvas');
    nc.width = s;
    nc.height = s;
    const nctx = nc.getContext('2d')!;
    const out = nctx.createImageData(s, s);
    for (let y = 0; y < s; y += 1) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(s - 1, y + 1);
      for (let x = 0; x < s; x += 1) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(s - 1, x + 1);
        const dX = (hd[(y * s + xp) * 4] - hd[(y * s + xm) * 4]) / 255;
        const dY = (hd[(yp * s + x) * 4] - hd[(ym * s + x) * 4]) / 255;
        let nx = -dX * strength;
        let ny = -dY * strength;
        let nz = 1;
        const len = Math.hypot(nx, ny, nz);
        nx /= len;
        ny /= len;
        nz /= len;
        const i = (y * s + x) * 4;
        out.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
        out.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        out.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        out.data[i + 3] = 255;
      }
    }
    nctx.putImageData(out, 0, 0);
    return new THREE.CanvasTexture(nc);
  };

  const s = 256;
  const wc = document.createElement('canvas');
  wc.width = s;
  wc.height = s;
  const wctx = wc.getContext('2d')!;
  wctx.fillStyle = '#dde2e6';
  wctx.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x += 10) {
    const g = wctx.createLinearGradient(x, 0, x + 10, 0);
    g.addColorStop(0, '#9aa4ad');
    g.addColorStop(0.5, '#f6f8fa');
    g.addColorStop(1, '#9aa4ad');
    wctx.fillStyle = g;
    wctx.fillRect(x, 0, 10, s);
  }
  const whiteMap = new THREE.CanvasTexture(wc);
  whiteMap.colorSpace = THREE.SRGBColorSpace;

  const wec = document.createElement('canvas');
  wec.width = s;
  wec.height = s;
  const wectx = wec.getContext('2d')!;
  const wg = wectx.createRadialGradient(s / 2, s / 2, 8, s / 2, s / 2, s * 0.65);
  wg.addColorStop(0, '#fff7dc');
  wg.addColorStop(0.55, '#e8cf94');
  wg.addColorStop(1, '#6e5832');
  wectx.fillStyle = wg;
  wectx.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x += 10) {
    wectx.fillStyle = 'rgba(40,25,8,0.22)';
    wectx.fillRect(x, 0, 2, s);
  }
  const whiteEmissiveMap = new THREE.CanvasTexture(wec);
  whiteEmissiveMap.colorSpace = THREE.SRGBColorSpace;

  const ac = document.createElement('canvas');
  ac.width = s;
  ac.height = s;
  const actx = ac.getContext('2d')!;
  actx.fillStyle = '#d46900';
  actx.fillRect(0, 0, s, s);
  const step = 12;
  for (let y = 0; y < s; y += step) {
    for (let x = 0; x < s; x += step) {
      actx.fillStyle = ((x + y) / step) % 2 === 0 ? 'rgba(255,188,65,0.28)' : 'rgba(95,38,0,0.32)';
      actx.fillRect(x, y, step - 1, step - 1);
    }
  }
  const amberMap = new THREE.CanvasTexture(ac);
  amberMap.colorSpace = THREE.SRGBColorSpace;

  const aec = document.createElement('canvas');
  aec.width = s;
  aec.height = s;
  const aectx = aec.getContext('2d')!;
  const ag = aectx.createRadialGradient(s / 2, s / 2, 10, s / 2, s / 2, s * 0.62);
  ag.addColorStop(0, '#ffb442');
  ag.addColorStop(0.55, '#c95c00');
  ag.addColorStop(1, '#4a1c00');
  aectx.fillStyle = ag;
  aectx.fillRect(0, 0, s, s);
  const amberEmissiveMap = new THREE.CanvasTexture(aec);
  amberEmissiveMap.colorSpace = THREE.SRGBColorSpace;

  const whiteNormal = makeNormalFromHeight((ctx, sz) => {
    for (let x = 0; x < sz; x += 8) {
      const g = ctx.createLinearGradient(x, 0, x + 8, 0);
      g.addColorStop(0, '#4a4a4a');
      g.addColorStop(0.5, '#e2e2e2');
      g.addColorStop(1, '#4a4a4a');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 8, sz);
    }
  }, 2.2);

  const amberNormal = makeNormalFromHeight((ctx, sz) => {
    for (let y = 0; y < sz; y += step) {
      for (let x = 0; x < sz; x += step) {
        const g = ctx.createRadialGradient(x + step / 2, y + step / 2, 1, x + step / 2, y + step / 2, step * 0.65);
        g.addColorStop(0, '#f0f0f0');
        g.addColorStop(1, '#444444');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, step, step);
      }
    }
  }, 2.4);

  return { whiteMap, whiteEmissiveMap, whiteNormal, amberMap, amberEmissiveMap, amberNormal };
}

/**
 * Generates crisp ribbed 3-cell ruby red + central cat's-eye reflector texture
 * and waffle amber upper lens texture matching 1973 ИЖ-2125 ФП-133 taillights.
 */
export function makeTaillightTextures(): {
  amberMap: THREE.CanvasTexture;
  redMap: THREE.CanvasTexture;
  redEmissiveMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 128;

  const ac = document.createElement('canvas');
  ac.width = w;
  ac.height = h;
  const actx = ac.getContext('2d')!;
  actx.fillStyle = '#cf7804';
  actx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 12) {
    for (let x = 0; x < w; x += 12) {
      actx.fillStyle = ((x + y) / 12) % 2 === 0 ? 'rgba(255,215,90,0.22)' : 'rgba(110,48,0,0.28)';
      actx.fillRect(x, y, 11, 11);
    }
  }
  const amberMap = new THREE.CanvasTexture(ac);
  amberMap.colorSpace = THREE.SRGBColorSpace;

  const rc = document.createElement('canvas');
  rc.width = w;
  rc.height = h;
  const rctx = rc.getContext('2d')!;
  rctx.fillStyle = '#8b0b12';
  rctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 12) {
    for (let x = 0; x < w; x += 12) {
      rctx.fillStyle = ((x + y) / 12) % 2 === 0 ? 'rgba(230,36,42,0.28)' : 'rgba(65,4,8,0.34)';
      rctx.fillRect(x, y, 11, 11);
    }
  }
  // Center bright square cat's-eye reflector (катафот) matching real ФП-133
  rctx.fillStyle = '#d4121b';
  rctx.fillRect(w * 0.39, 8, w * 0.22, h - 16);
  for (let y = 8; y < h - 8; y += 10) {
    for (let x = Math.floor(w * 0.39); x < w * 0.61; x += 10) {
      rctx.fillStyle = ((x + y) / 10) % 2 === 0 ? 'rgba(255,105,95,0.45)' : 'rgba(130,8,14,0.35)';
      rctx.fillRect(x, y, 9, 9);
    }
  }
  rctx.strokeStyle = 'rgba(40,4,6,0.75)';
  rctx.lineWidth = 4;
  rctx.strokeRect(w * 0.39, 8, w * 0.22, h - 16);
  const redMap = new THREE.CanvasTexture(rc);
  redMap.colorSpace = THREE.SRGBColorSpace;

  // Emissive map: left & right tail/brake compartments glow brightly while center cat's-eye stays darker
  const rec = document.createElement('canvas');
  rec.width = w;
  rec.height = h;
  const rectx = rec.getContext('2d')!;
  rectx.fillStyle = '#2a0204';
  rectx.fillRect(0, 0, w, h);
  for (const cx of [w * 0.195, w * 0.805]) {
    const g = rectx.createRadialGradient(cx, h * 0.5, 6, cx, h * 0.5, w * 0.22);
    g.addColorStop(0, '#ff4536');
    g.addColorStop(0.55, '#c91212');
    g.addColorStop(1, '#3b0406');
    rectx.fillStyle = g;
    rectx.fillRect(cx - w * 0.19, 4, w * 0.38, h - 8);
  }
  // Center retro-reflector stays unlit/dim so the 3-compartment silhouette reads crisply when lit
  rectx.fillStyle = '#380508';
  rectx.fillRect(w * 0.39, 8, w * 0.22, h - 16);
  const redEmissiveMap = new THREE.CanvasTexture(rec);
  redEmissiveMap.colorSpace = THREE.SRGBColorSpace;

  // Normal map for prism grid
  const hc = document.createElement('canvas');
  hc.width = 256;
  hc.height = 64;
  const hctx = hc.getContext('2d')!;
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 256, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 256; x += 8) {
      const g = hctx.createRadialGradient(x + 4, y + 4, 0.5, x + 4, y + 4, 5);
      g.addColorStop(0, '#f0f0f0');
      g.addColorStop(1, '#404040');
      hctx.fillStyle = g;
      hctx.fillRect(x, y, 8, 8);
    }
  }
  const hd = hctx.getImageData(0, 0, 256, 64).data;
  const nc = document.createElement('canvas');
  nc.width = 256;
  nc.height = 64;
  const nctx = nc.getContext('2d')!;
  const out = nctx.createImageData(256, 64);
  for (let y = 0; y < 64; y += 1) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(63, y + 1);
    for (let x = 0; x < 256; x += 1) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(255, x + 1);
      const dX = (hd[(y * 256 + xp) * 4] - hd[(y * 256 + xm) * 4]) / 255;
      const dY = (hd[(yp * 256 + x) * 4] - hd[(ym * 256 + x) * 4]) / 255;
      let nx = -dX * 2.2;
      let ny = -dY * 2.2;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * 256 + x) * 4;
      out.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out.data[i + 3] = 255;
    }
  }
  nctx.putImageData(out, 0, 0);
  const normalMap = new THREE.CanvasTexture(nc);

  return { amberMap, redMap, redEmissiveMap, normalMap };
}

/**
 * Generates crisp brushed-chrome + red accent shield "ИЖ 1500" tailgate emblem texture.
 */
export function makeIzh1500BadgeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, '#eef2f6');
  grad.addColorStop(0.5, '#c7ced6');
  grad.addColorStop(1, '#e6ebf2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#6f7782';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);
  // Black recessed interior plate + red export ИЖ badge block
  ctx.fillStyle = '#1d2024';
  ctx.fillRect(8, 8, 240, 48);
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(10, 10, 74, 44);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 31px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ИЖ', 47, 33);
  ctx.fillStyle = '#f3f6fa';
  ctx.font = 'bold 34px monospace';
  ctx.fillText('1500', 166, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates procedural radial rubber tread/sidewall texture for tires.
 */
export function makeTireTreadTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#787878';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#343434';
  for (let y = 0; y < size; y += 20) {
    ctx.fillRect(0, y, size, 6);
    for (let x = 0; x < size; x += 40) {
      ctx.fillRect(x + ((y / 20) % 2) * 20, y + 6, 12, 11);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 2);
  return tex;
}

/**
 * Generates multi-lobe automotive contact shadow with darker under-chassis core & 4 wheel contact patches.
 */
export function makeContactShadowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Soft outer ambient footprint centered around (w*0.5, h*0.5) so alpha hits 0 well inside edges
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(1, 0.48);
  const bodyGrad = ctx.createRadialGradient(0, 0, 14, 0, 0, w * 0.44);
  bodyGrad.addColorStop(0, 'rgba(0,0,0,0.46)');
  bodyGrad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  bodyGrad.addColorStop(0.86, 'rgba(0,0,0,0.06)');
  bodyGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.44, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Inner dark underbody sill core + 4 tire contact patches (front ~ x=0.22, rear ~ x=0.77)
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(1, 0.52);
  const coreGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, w * 0.34);
  coreGrad.addColorStop(0, 'rgba(0,0,0,0.54)');
  coreGrad.addColorStop(0.75, 'rgba(0,0,0,0.34)');
  coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  for (const wx of [w * 0.23, w * 0.76]) {
    for (const wy of [h * 0.25, h * 0.75]) {
      const wg = ctx.createRadialGradient(wx, wy, 2, wx, wy, 20);
      wg.addColorStop(0, 'rgba(0,0,0,0.82)');
      wg.addColorStop(0.55, 'rgba(0,0,0,0.38)');
      wg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.arc(wx, wy, 20, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
