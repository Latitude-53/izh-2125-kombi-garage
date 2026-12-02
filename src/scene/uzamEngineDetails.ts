import * as THREE from 'three';

/**
 * Shared procedural 3D hardware builders for the Soviet UZAM-412 inline-4 engine.
 * Used both in the standalone 3D cutaway showcase and under the hood of the IZH-2125.
 */

export function createUzamValveCoverGeometry(length: number, heightScale = 1): THREE.ExtrudeGeometry {
  // Authentic rounded cross-flow arch profile of the cast-aluminum UZAM-412 valve cover
  const s = new THREE.Shape();
  const hw = 0.068;
  const hFlange = 0.011 * heightScale;
  const hCrown = 0.056 * heightScale;
  s.moveTo(-hw, 0);
  s.lineTo(-hw, hFlange);
  s.quadraticCurveTo(-hw * 0.94, hCrown * 0.86, -hw * 0.42, hCrown);
  s.quadraticCurveTo(0, hCrown * 1.08, hw * 0.42, hCrown);
  s.quadraticCurveTo(hw * 0.94, hCrown * 0.86, hw, hFlange);
  s.lineTo(hw, 0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 14,
  });
  // Rotate so length runs along X and dome sits in +Y, centered on X & Z
  geo.translate(0, 0, -length * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function createUzamHalfValveCoverGeometry(
  length: number,
  side: 'front' | 'back',
  heightScale = 1
): THREE.ExtrudeGeometry {
  // Note: ExtrudeGeometry along +Z then rotateY(+PI/2) maps shape +X -> +Z, shape -X -> -Z
  const s = new THREE.Shape();
  const hw = 0.068;
  const hFlange = 0.011 * heightScale;
  const hCrown = 0.056 * heightScale;
  if (side === 'back') {
    // Shape X in [-hw .. 0] maps to engine Z in [-hw .. 0] (upper/intake back half)
    s.moveTo(-hw, 0);
    s.lineTo(-hw, hFlange);
    s.quadraticCurveTo(-hw * 0.94, hCrown * 0.86, -hw * 0.42, hCrown);
    s.quadraticCurveTo(-hw * 0.15, hCrown * 1.06, 0, hCrown * 1.06);
    s.lineTo(0, 0);
    s.closePath();
  } else {
    // Shape X in [0 .. +hw] maps to engine Z in [0 .. +hw] (cutaway front half)
    s.moveTo(0, 0);
    s.lineTo(0, hCrown * 1.06);
    s.quadraticCurveTo(hw * 0.15, hCrown * 1.06, hw * 0.42, hCrown);
    s.quadraticCurveTo(hw * 0.94, hCrown * 0.86, hw, hFlange);
    s.lineTo(hw, 0);
    s.closePath();
  }
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.translate(0, 0, -length * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function createUzamOilCapGroup(
  capMat: THREE.Material,
  neckMat: THREE.Material,
  scale = 1
): THREE.Group {
  const g = new THREE.Group();
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015 * scale, 0.017 * scale, 0.014 * scale, 18),
    neckMat
  );
  neck.position.y = 0.007 * scale;
  g.add(neck);

  // Classic Moskvitch 8-lobed cast aluminum filler cap
  const baseCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.021 * scale, 0.02 * scale, 0.01 * scale, 16),
    capMat
  );
  baseCap.position.y = 0.016 * scale;
  g.add(baseCap);

  const lobeGeo = new THREE.CylinderGeometry(0.0042 * scale, 0.0042 * scale, 0.01 * scale, 8);
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI * 2) / 6;
    const lobe = new THREE.Mesh(lobeGeo, capMat);
    lobe.position.set(Math.cos(a) * 0.019 * scale, 0.016 * scale, Math.sin(a) * 0.019 * scale);
    g.add(lobe);
  }
  return g;
}

export function createFinnedSumpGroup(
  sumpMat: THREE.Material,
  brassMat: THREE.Material,
  cutawayOpen = false,
  finCount = 7
): THREE.Group {
  const g = new THREE.Group();

  // Contoured deep cast-aluminum sump (tapered belly + flange rim)
  const s = new THREE.Shape();
  s.moveTo(-0.084, 0.0);
  s.lineTo(0.084, 0.0);
  s.lineTo(0.076, -0.028);
  s.quadraticCurveTo(0.068, -0.068, 0.044, -0.074);
  s.lineTo(-0.044, -0.074);
  s.quadraticCurveTo(-0.068, -0.068, -0.076, -0.028);
  s.closePath();

  const panLength = cutawayOpen ? 0.40 : 0.425;
  const sumpGeo = new THREE.ExtrudeGeometry(s, {
    depth: panLength,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 12,
  });
  sumpGeo.translate(0, 0, -panLength * 0.5);
  sumpGeo.rotateY(Math.PI / 2);
  sumpGeo.computeVertexNormals();

  const sumpMesh = new THREE.Mesh(sumpGeo, sumpMat);
  sumpMesh.position.set(0, -0.064, cutawayOpen ? -0.022 : 0);
  if (cutawayOpen) {
    sumpMesh.scale.z = 0.72;
  }
  g.add(sumpMesh);

  // Sump top mounting flange rim
  const flange = new THREE.Mesh(
    new THREE.BoxGeometry(0.435, 0.008, cutawayOpen ? 0.13 : 0.174),
    sumpMat
  );
  flange.position.set(0, -0.064, cutawayOpen ? -0.018 : 0);
  g.add(flange);

  // Longitudinal + transverse cast belly cooling fins (as seen in UZAM-412 blueprint & museum cutaway)
  const finGeo = new THREE.BoxGeometry(0.005, 0.01, cutawayOpen ? 0.115 : 0.145);
  for (let i = -finCount; i <= finCount; i += 1) {
    const fin = new THREE.Mesh(finGeo, sumpMat);
    fin.position.set(i * (0.37 / (finCount * 2)), -0.141, cutawayOpen ? -0.018 : 0);
    g.add(fin);
  }
  for (const fz of [-0.036, 0, 0.024]) {
    const longFin = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.008, 0.0045), sumpMat);
    longFin.position.set(0, -0.140, cutawayOpen ? fz - 0.012 : fz);
    g.add(longFin);
  }

  // Brass magnetic drain plug at rear belly
  const drainPlug = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.011, 6), brassMat);
  drainPlug.position.set(0.145, -0.142, cutawayOpen ? -0.015 : 0);
  g.add(drainPlug);

  // Internal oil pickup strainer & suction tube tucked cleanly inside the cutaway sump cavity
  const pickupGroup = new THREE.Group();
  const pickupTubeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.075, -0.052, -0.008),
    new THREE.Vector3(-0.035, -0.084, -0.002),
    new THREE.Vector3(0.015, -0.102, -0.002),
  ]);
  pickupGroup.add(new THREE.Mesh(new THREE.TubeGeometry(pickupTubeCurve, 12, 0.005, 8, false), brassMat));
  const strainerBell = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.01, 18), brassMat);
  strainerBell.position.set(0.015, -0.104, -0.002);
  pickupGroup.add(strainerBell);
  g.add(pickupGroup);

  return g;
}

export function createUzamAirCleanerGroup(
  housingMat: THREE.Material,
  chromeMat: THREE.Material,
  accentMat: THREE.Material,
  options: { scale?: number; cutawayHalf?: boolean; snorkelYaw?: number } = {}
): THREE.Group {
  const { scale = 1, cutawayHalf = false, snorkelYaw = 0.25 } = options;
  const g = new THREE.Group();

  // Stepped stamped steel pancake housing ("кастрюля") from real IZH-2125/412 photos
  const pts = [
    new THREE.Vector2(0.025 * scale, 0),
    new THREE.Vector2(0.138 * scale, 0),
    new THREE.Vector2(0.156 * scale, 0.016 * scale),
    new THREE.Vector2(0.156 * scale, 0.054 * scale),
    new THREE.Vector2(0.148 * scale, 0.068 * scale),
    new THREE.Vector2(0.122 * scale, 0.072 * scale),
    new THREE.Vector2(0.106 * scale, 0.076 * scale),
    new THREE.Vector2(0.048 * scale, 0.076 * scale),
    new THREE.Vector2(0.038 * scale, 0.072 * scale),
    new THREE.Vector2(0, 0.074 * scale),
  ];

  const shellGeo = new THREE.LatheGeometry(
    pts,
    36,
    cutawayHalf ? Math.PI * 0.35 : 0,
    cutawayHalf ? Math.PI * 1.25 : Math.PI * 2
  );
  const shell = new THREE.Mesh(shellGeo, housingMat);
  g.add(shell);

  // Subtle embossed outer bead rim
  const beadGeo = new THREE.TorusGeometry(
    0.153 * scale,
    0.004 * scale,
    8,
    36,
    cutawayHalf ? Math.PI * 1.25 : Math.PI * 2
  );
  beadGeo.rotateX(Math.PI / 2);
  if (cutawayHalf) beadGeo.rotateY(-Math.PI * 0.35);
  const bead = new THREE.Mesh(beadGeo, housingMat);
  bead.position.y = 0.058 * scale;
  g.add(bead);

  if (!cutawayHalf) {
    // 3 chrome stud nuts in authentic Soviet equilateral triangle on lid (photo 1 & 2!)
    const studGeo = new THREE.CylinderGeometry(0.0055 * scale, 0.0065 * scale, 0.011 * scale, 10);
    for (let i = 0; i < 3; i += 1) {
      const a = (i * Math.PI * 2) / 3 + 0.3;
      const nut = new THREE.Mesh(studGeo, chromeMat);
      nut.position.set(Math.cos(a) * 0.076 * scale, 0.079 * scale, Math.sin(a) * 0.076 * scale);
      g.add(nut);
    }
    // Central badge rivet & inner lid ring
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.034 * scale, 0.003 * scale, 0.022 * scale), accentMat);
    badge.position.set(0.02 * scale, 0.076 * scale, 0);
    g.add(badge);
  } else {
    // Expose warm orange pleated paper filter ring inside cutaway housing
    const paperRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.132 * scale, 0.132 * scale, 0.048 * scale, 28, 1, false, Math.PI * 0.35, Math.PI * 1.25),
      accentMat
    );
    paperRing.position.y = 0.036 * scale;
    g.add(paperRing);
  }

  // Tapered stamped snorkel intake horn reaching forward-right toward radiator/alternator
  const snorkelPivot = new THREE.Group();
  snorkelPivot.rotation.y = snorkelYaw;
  const snorkel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.019 * scale, 0.028 * scale, 0.175 * scale, 16),
    housingMat
  );
  snorkel.rotation.z = Math.PI / 2;
  snorkel.position.set(-0.205 * scale, 0.034 * scale, 0);
  snorkel.scale.set(0.76, 1, 1.18);
  snorkelPivot.add(snorkel);
  g.add(snorkelPivot);

  return g;
}

export function createCoolingFanGroup(
  bladeCount: number,
  radius: number,
  yellowPlasticMat: THREE.Material,
  hubMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();

  // Molded fan spider pulley hub with 4 mounting bolts (photo 2 & 5)
  const hubRing = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.34, radius * 0.36, 0.018, 24),
    yellowPlasticMat
  );
  hubRing.rotation.z = Math.PI / 2;
  g.add(hubRing);

  const centerBoss = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, 0.024, 18),
    hubMat
  );
  centerBoss.rotation.z = Math.PI / 2;
  g.add(centerBoss);

  const boltGeo = new THREE.CylinderGeometry(0.0032, 0.0032, 0.026, 6);
  boltGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const b = new THREE.Mesh(boltGeo, hubMat);
    b.position.set(0, Math.cos(a) * radius * 0.24, Math.sin(a) * radius * 0.24);
    g.add(b);
  }

  // Tapered rounded-tip Soviet fan blades
  const bladeLen = radius * 0.68;
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.011, 0);
  bladeShape.lineTo(0.011, 0);
  bladeShape.quadraticCurveTo(0.018, bladeLen * 0.65, 0.014, bladeLen);
  bladeShape.quadraticCurveTo(0, bladeLen + 0.008, -0.014, bladeLen);
  bladeShape.quadraticCurveTo(-0.017, bladeLen * 0.65, -0.011, 0);

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.004,
    bevelEnabled: false,
    curveSegments: 8,
  });
  bladeGeo.translate(0, radius * 0.28, -0.002);
  bladeGeo.rotateY(Math.PI / 2);

  for (let i = 0; i < bladeCount; i += 1) {
    const pivot = new THREE.Group();
    pivot.rotation.x = (i * Math.PI * 2) / bladeCount;
    const blade = new THREE.Mesh(bladeGeo, yellowPlasticMat);
    blade.rotation.y = 0.36;
    pivot.add(blade);
    g.add(pivot);
  }

  return g;
}

export function createAlternatorAssembly(
  aluMat: THREE.Material,
  darkMat: THREE.Material,
  brassMat: THREE.Material,
  scale = 1
): THREE.Group {
  const g = new THREE.Group();

  // Cylindrical slotted cast-aluminum G-250 alternator body
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044 * scale, 0.044 * scale, 0.098 * scale, 22),
    aluMat
  );
  body.rotation.z = Math.PI / 2;
  g.add(body);

  // Exposed copper stator core band
  const statorBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0452 * scale, 0.0452 * scale, 0.022 * scale, 22),
    brassMat
  );
  statorBand.rotation.z = Math.PI / 2;
  g.add(statorBand);

  // Front cooling impeller + V-pulley
  const frontImpeller = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036 * scale, 0.036 * scale, 0.006 * scale, 16),
    darkMat
  );
  frontImpeller.rotation.z = Math.PI / 2;
  frontImpeller.position.x = -0.054 * scale;
  g.add(frontImpeller);

  const pulley = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024 * scale, 0.024 * scale, 0.015 * scale, 20),
    darkMat
  );
  pulley.rotation.z = Math.PI / 2;
  pulley.position.x = -0.068 * scale;
  g.add(pulley);

  const shaftNut = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008 * scale, 0.008 * scale, 0.018 * scale, 6),
    brassMat
  );
  shaftNut.rotation.z = Math.PI / 2;
  shaftNut.position.x = -0.072 * scale;
  g.add(shaftNut);

  return g;
}

export function createStarterMotorAssembly(
  darkMat: THREE.Material,
  aluMat: THREE.Material,
  brassMat: THREE.Material,
  scale = 1
): THREE.Group {
  const g = new THREE.Group();
  const mainCan = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038 * scale, 0.038 * scale, 0.145 * scale, 20),
    darkMat
  );
  mainCan.rotation.z = Math.PI / 2;
  g.add(mainCan);

  const noseCone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022 * scale, 0.038 * scale, 0.035 * scale, 18),
    aluMat
  );
  noseCone.rotation.z = Math.PI / 2;
  noseCone.position.x = 0.088 * scale;
  g.add(noseCone);

  // Piggyback solenoid cylinder
  const solenoid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.021 * scale, 0.021 * scale, 0.085 * scale, 16),
    darkMat
  );
  solenoid.rotation.z = Math.PI / 2;
  solenoid.position.set(0.02 * scale, 0.044 * scale, 0);
  g.add(solenoid);

  const term = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006 * scale, 0.006 * scale, 0.016 * scale, 8),
    brassMat
  );
  term.rotation.z = Math.PI / 2;
  term.position.set(-0.026 * scale, 0.044 * scale, 0);
  g.add(term);

  return g;
}

export function createCutawayOilFilterGroup(
  housingMat: THREE.Material,
  elementMat: THREE.Material,
  aluMat: THREE.Material,
  scale = 1
): THREE.Group {
  const g = new THREE.Group();
  // Rounded machined aluminum top mounting head
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032 * scale, 0.035 * scale, 0.022 * scale, 20),
    aluMat
  );
  pedestal.position.y = 0.038 * scale;
  g.add(pedestal);
  const sideBoss = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016 * scale, 0.02 * scale, 0.028 * scale, 14),
    aluMat
  );
  sideBoss.rotation.x = Math.PI / 2;
  sideBoss.position.set(0, 0.038 * scale, -0.024 * scale);
  g.add(sideBoss);

  // Slotted cutaway outer canister exposing pleated brown filter core inside (photo 5!)
  const canister = new THREE.Mesh(
    new THREE.CylinderGeometry(0.034 * scale, 0.032 * scale, 0.088 * scale, 20, 1, false, Math.PI * 0.25, Math.PI * 1.45),
    housingMat
  );
  canister.position.y = -0.015 * scale;
  g.add(canister);

  const pleatedCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026 * scale, 0.026 * scale, 0.072 * scale, 18),
    elementMat
  );
  pleatedCore.position.y = -0.015 * scale;
  g.add(pleatedCore);

  // Cooling ribs along filter case
  for (let i = -2; i <= 2; i += 1) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.004 * scale, 0.07 * scale, 0.068 * scale), housingMat);
    fin.position.set(i * 0.011 * scale, -0.015 * scale, -0.005 * scale);
    g.add(fin);
  }
  return g;
}
