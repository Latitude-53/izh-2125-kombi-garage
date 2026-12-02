import * as THREE from 'three';

export interface CarDetailsMaterials {
  chromeMat: THREE.Material;
  rubberMat: THREE.Material;
  trimMat: THREE.Material;
  paintMat: THREE.Material;
  seatLeatherMat: THREE.Material;
  plateLampLensMat: THREE.Material;
  izhBlueMat: THREE.Material;
  hubMedallionMat: THREE.Material;
}

export interface HoodPivotRef {
  hoodPivot: THREE.Group;
  hoodHinge: THREE.Vector3;
  paintMeshes: THREE.Mesh[];
}

export interface BootPivotRef {
  bootPivot: THREE.Group;
  bootHinge: THREE.Vector3;
}

export interface DoorPivotRef {
  doorLfPivot: THREE.Group;
  doorLfHinge: THREE.Vector3;
}

export interface WheelAssemblyRefs {
  steelGroup: THREE.Group;
  alloyGroup: THREE.Group;
  hubCap: THREE.Mesh;
  lugRing: THREE.Group;
  centerDustCap: THREE.Mesh;
}

/**
 * Adds authentic 1973 ИЖ-2125 chrome window perimeter frames, horizontal chrome beltline strips,
 * windshield rubber gasket chrome lockstrip, rear hatchback window chrome lockstrip (inside bootPivot),
 * and flush stainless rocker sill molding spanning cleanly from front wheel arch to rear wheel arch.
 */
export function addChromeWindowAndBodyTrim(
  fasciaGroup: THREE.Group,
  bootRef: BootPivotRef,
  doorRef: DoorPivotRef,
  mats: CarDetailsMaterials
): void {
  const { chromeMat } = mats;

  const makeTube = (pts: [number, number, number][], radius: number, segments = 24, closed = false) => {
    const curve = new THREE.CatmullRomCurve3(
      pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      closed,
      'centripetal',
      0.35
    );
    return new THREE.TubeGeometry(curve, segments, radius, 6, closed);
  };

  // Windshield rubber gasket chrome lockstrip (continuous perimeter matching windscreen_hi_ok.003)
  const wsLoop: [number, number, number][] = [
    [-0.622, 1.268, -0.585],
    [-0.671, 1.303, -0.445],
    [-0.710, 1.328, 0.0],
    [-0.671, 1.303, 0.445],
    [-0.622, 1.268, 0.585],
    [-0.680, 1.135, 0.632],
    [-0.742, 1.007, 0.644],
    [-0.913, 1.024, 0.518],
    [-0.980, 1.043, 0.0],
    [-0.913, 1.024, -0.518],
    [-0.742, 1.007, -0.644],
    [-0.680, 1.135, -0.632],
  ];
  fasciaGroup.add(new THREE.Mesh(makeTube(wsLoop, 0.0034, 48, true), chromeMat));

  // Rear hatchback window chrome lockstrip mounted directly inside bootPivot (rotates with hatch!)
  const bh = bootRef.bootHinge;
  const bootLockHalf: [number, number, number][] = [
    [1.347, 1.288, 0.0],
    [1.352, 1.278, 0.25],
    [1.361, 1.246, 0.48],
    [1.380, 1.226, 0.519],
    [1.458, 1.171, 0.527],
    [1.568, 1.092, 0.536],
    [1.710, 0.986, 0.540],
    [1.746, 0.968, 0.502],
    [1.766, 0.966, 0.0],
  ];
  const bootLockFull: [number, number, number][] = [
    ...bootLockHalf,
    ...bootLockHalf
      .slice(1, -1)
      .reverse()
      .map(([x, y, z]): [number, number, number] => [x, y, -z]),
  ];
  const bootLockGeo = makeTube(
    bootLockFull.map(([x, y, z]) => [x - bh.x + 0.0025, y - bh.y + 0.0025, z]),
    0.0034,
    56,
    true
  );
  bootRef.bootPivot.add(new THREE.Mesh(bootLockGeo, chromeMat));

  const dh = doorRef.doorLfHinge;

  // Side chrome window trims & rocker moldings matched to exact mesh vertices
  for (const zSign of [-1, 1]) {
    const isDriverDoor = zSign > 0;
    const frontTarget = isDriverDoor ? doorRef.doorLfPivot : fasciaGroup;
    const ox = isDriverDoor ? -dh.x : 0;
    const oy = isDriverDoor ? -dh.y : 0;
    const oz = isDriverDoor ? -dh.z : 0;

    // 1. Front door horizontal chrome beltline + outer window surround (exact door_lf[2] outer contour)
    frontTarget.add(
      new THREE.Mesh(
        makeTube(
          [
            [-0.680 + ox, 0.968 + oy, zSign * 0.676 + oz],
            [-0.384 + ox, 0.966 + oy, zSign * 0.676 + oz],
            [0.072 + ox, 0.962 + oy, zSign * 0.676 + oz],
          ],
          0.0038,
          16
        ),
        chromeMat
      )
    );
    frontTarget.add(
      new THREE.Mesh(
        makeTube(
          [
            [-0.676 + ox, 0.973 + oy, zSign * 0.673 + oz],
            [-0.596 + ox, 1.107 + oy, zSign * 0.650 + oz],
            [-0.488 + ox, 1.290 + oy, zSign * 0.616 + oz],
            [-0.443 + ox, 1.332 + oy, zSign * 0.609 + oz],
            [-0.311 + ox, 1.347 + oy, zSign * 0.607 + oz],
            [-0.203 + ox, 1.359 + oy, zSign * 0.610 + oz],
            [0.081 + ox, 1.355 + oy, zSign * 0.617 + oz],
            [0.074 + ox, 0.965 + oy, zSign * 0.676 + oz],
          ],
          0.0029,
          36
        ),
        chromeMat
      )
    );

    // 2. Rear door horizontal chrome beltline + window arch + vertical divider (exact door_lr[3] contour)
    fasciaGroup.add(
      new THREE.Mesh(
        makeTube(
          [
            [0.109, 0.964, zSign * 0.678],
            [0.656, 0.963, zSign * 0.676],
            [0.912, 0.958, zSign * 0.673],
          ],
          0.0038,
          16
        ),
        chromeMat
      )
    );
    fasciaGroup.add(
      new THREE.Mesh(
        makeTube(
          [
            [0.109, 0.966, zSign * 0.677],
            [0.118, 1.355, zSign * 0.617],
            [0.327, 1.335, zSign * 0.619],
            [0.499, 1.324, zSign * 0.618],
            [0.644, 1.324, zSign * 0.615],
            [0.748, 1.287, zSign * 0.612],
            [0.816, 1.158, zSign * 0.631],
            [0.911, 0.965, zSign * 0.669],
          ],
          0.0029,
          36
        ),
        chromeMat
      )
    );
    fasciaGroup.add(
      new THREE.Mesh(
        makeTube(
          [
            [0.655, 0.966, zSign * 0.674],
            [0.644, 1.318, zSign * 0.615],
          ],
          0.0028,
          6
        ),
        chromeMat
      )
    );

    // 3. Rear quarter trapezoid window chrome surround (exact Object01.001 outer contour)
    fasciaGroup.add(
      new THREE.Mesh(
        makeTube(
          [
            [0.983, 0.957, zSign * 0.676],
            [0.801, 1.308, zSign * 0.611],
            [0.923, 1.292, zSign * 0.613],
            [1.023, 1.277, zSign * 0.615],
            [1.175, 1.224, zSign * 0.623],
            [1.294, 1.127, zSign * 0.640],
            [1.445, 0.988, zSign * 0.664],
            [1.508, 0.932, zSign * 0.674],
          ],
          0.0029,
          40,
          true
        ),
        chromeMat
      )
    );

    // 4. Flush stainless-steel rocker sill trim hugging Chassis sill from front arch (-0.965) to rear arch (+0.636)
    fasciaGroup.add(
      new THREE.Mesh(
        makeTube(
          [
            [-0.964, 0.274, zSign * 0.708],
            [-0.946, 0.296, zSign * 0.727],
            [-0.735, 0.297, zSign * 0.729],
            [-0.320, 0.297, zSign * 0.730],
            [0.090, 0.297, zSign * 0.730],
            [0.420, 0.297, zSign * 0.729],
            [0.628, 0.296, zSign * 0.727],
            [0.638, 0.289, zSign * 0.723],
          ],
          0.0044,
          28
        ),
        chromeMat
      )
    );
  }
}

/**
 * Adds the authentic central raised longitudinal hood rib (inside hoodPivot),
 * stamped cowl air-intake vent grille ("жабо"), and dual chrome windshield washer jets.
 */
export function addHoodAndCowlDetails(
  fasciaGroup: THREE.Group,
  hoodRef: HoodPivotRef,
  mats: CarDetailsMaterials
): void {
  const { paintMat, trimMat, chromeMat } = mats;
  const hh = hoodRef.hoodHinge;

  // Tapered triangular-section central hood crease rib attached cleanly inside hoodPivot
  const spinePts: [number, number, number][] = [
    [-2.065, 0.842, 0.0],
    [-1.996, 0.896, 0.0],
    [-1.944, 0.919, 0.0],
    [-1.800, 0.942, 0.0],
    [-1.579, 0.965, 0.0],
    [-1.290, 0.986, 0.0],
    [-1.120, 1.000, 0.0],
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < spinePts.length; i += 1) {
    const [wx, wy] = spinePts[i];
    const t = i / (spinePts.length - 1);
    const endFade = Math.sin(t * Math.PI);
    const halfW = 0.005 + 0.012 * endFade;
    const hPeak = 0.001 + 0.005 * endFade;
    const lx = wx - hh.x;
    const ly = wy - hh.y;
    positions.push(lx, ly - 0.001, -halfW);
    positions.push(lx, ly + hPeak, 0);
    positions.push(lx, ly - 0.001, halfW);
  }
  for (let i = 0; i < spinePts.length - 1; i += 1) {
    const b0 = i * 3;
    const b1 = (i + 1) * 3;
    indices.push(b0, b1, b1 + 1, b0, b1 + 1, b0 + 1);
    indices.push(b0 + 1, b1 + 1, b1 + 2, b0 + 1, b1 + 2, b0 + 2);
  }
  const spineGeo = new THREE.BufferGeometry();
  spineGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  spineGeo.setIndex(indices);
  spineGeo.computeVertexNormals();
  const spineMesh = new THREE.Mesh(spineGeo, paintMat);
  hoodRef.paintMeshes.push(spineMesh);
  hoodRef.hoodPivot.add(spineMesh);

  // Slotted cowl intake grille ("жабо") flush at base of windshield
  const cowlVentPlate = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.004, 0.44), trimMat);
  cowlVentPlate.position.set(-0.996, 1.004, 0);
  cowlVentPlate.rotation.z = 0.14;
  fasciaGroup.add(cowlVentPlate);
  for (let z = -0.19; z <= 0.19; z += 0.024) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.003, 0.006), trimMat);
    bar.position.set(-0.996, 1.006, z);
    bar.rotation.z = 0.14;
    fasciaGroup.add(bar);
  }

  // Dual tiny chrome windshield washer nozzles
  const nozzleGeo = new THREE.ConeGeometry(0.0055, 0.011, 10);
  for (const wz of [-0.21, 0.21]) {
    const nz = new THREE.Mesh(nozzleGeo, chromeMat);
    nz.position.set(-1.028, 1.014, wz);
    nz.rotation.z = 0.2;
    fasciaGroup.add(nz);
  }
}

/**
 * Adds curved rear rubber overrider cushions matching front overriders,
 * twin chrome license-plate dome lights ("ФП-134") mounted on top of the rear bumper,
 * and a crisp polished chrome tailpipe tip on the right side (z = -0.395).
 */
export function addRearBumperAndExhaustDetails(
  fasciaGroup: THREE.Group,
  mats: CarDetailsMaterials
): void {
  const { chromeMat, rubberMat, plateLampLensMat } = mats;

  // Rear overrider matte-black rubber face cushions matching 1973 photos
  const padGeo = new THREE.CylinderGeometry(0.019, 0.021, 0.155, 14);
  padGeo.scale(0.85, 1.0, 1.15);
  for (const zSide of [-1, 1]) {
    const pad = new THREE.Mesh(padGeo, rubberMat);
    pad.position.set(2.094, 0.468, zSide * 0.405);
    fasciaGroup.add(pad);
  }

  // Twin iconic chrome dome license-plate lamps (ФП-134) resting directly atop rear bumper
  const domeGeo = new THREE.SphereGeometry(0.016, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const lensGeo = new THREE.CircleGeometry(0.012, 14);
  for (const lz of [-0.095, 0.095]) {
    const housing = new THREE.Mesh(domeGeo, chromeMat);
    housing.position.set(2.062, 0.517, lz);
    housing.rotation.z = 0.42;
    fasciaGroup.add(housing);

    const lens = new THREE.Mesh(lensGeo, plateLampLensMat);
    lens.position.set(2.054, 0.522, lz);
    lens.rotation.y = -Math.PI / 2;
    fasciaGroup.add(lens);
  }

  // Polished stainless tailpipe sleeve extending out under rear right bumper (z = -0.395)
  const pipeSleeveGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.095, 20, 1, true);
  pipeSleeveGeo.rotateZ(Math.PI / 2);
  const pipeSleeve = new THREE.Mesh(pipeSleeveGeo, chromeMat);
  pipeSleeve.position.set(1.988, 0.341, -0.395);
  fasciaGroup.add(pipeSleeve);

  const pipeLipGeo = new THREE.TorusGeometry(0.0195, 0.0022, 8, 22);
  pipeLipGeo.rotateY(Math.PI / 2);
  const pipeLip = new THREE.Mesh(pipeLipGeo, chromeMat);
  pipeLip.position.set(2.035, 0.341, -0.395);
  fasciaGroup.add(pipeLip);

  const pipeBore = new THREE.Mesh(
    new THREE.CircleGeometry(0.0175, 18),
    new THREE.MeshBasicMaterial({ color: 0x050506 })
  );
  pipeBore.rotation.y = Math.PI / 2;
  pipeBore.position.set(2.034, 0.341, -0.395);
  fasciaGroup.add(pipeBore);
}

/**
 * Builds an authentic high-poly 48-seg ИЖ-2125 stamped steel wheel dish ("штампы" matching real photos)
 * with stepped cooling trough, 8 recessed ventilation cutouts, 5 chrome lug nuts, dark center grease cap,
 * wide mirror-chrome domed 1973 hubcap ("колпак"), and an optional 8-spoke ВСМПО alloy assembly.
 */
export function enhanceWheelAssembly(
  wRoot: THREE.Group,
  zSign: number,
  rimMat: THREE.Material,
  mats: CarDetailsMaterials
): WheelAssemblyRefs {
  const { chromeMat, trimMat } = mats;

  // 1. Stamped Steel Wheel Group ("штампы" + optional chrome hubcap)
  const steelGroup = new THREE.Group();

  // Deep inner shadow backing behind cooling slots
  const shadowBackGeo = new THREE.CircleGeometry(0.194, 36);
  const shadowBackMat = new THREE.MeshStandardMaterial({ color: 0x0d0f12, roughness: 0.94, metalness: 0.05 });
  const shadowBack = new THREE.Mesh(shadowBackGeo, shadowBackMat);
  shadowBack.position.z = zSign * 0.044;
  if (zSign < 0) shadowBack.rotation.y = Math.PI;
  steelGroup.add(shadowBack);

  // Precision 48-seg LatheGeometry stepped stamped steel dish (exact Photo 4 cross-section)
  // Lathe profile rotates around Y; after rotateX(+PI/2), Y maps to +Z outward for +Z wheels
  const dishPts = [
    new THREE.Vector2(0.024, 0.068),
    new THREE.Vector2(0.088, 0.070),
    new THREE.Vector2(0.104, 0.083),
    new THREE.Vector2(0.118, 0.082),
    new THREE.Vector2(0.132, 0.060),
    new THREE.Vector2(0.166, 0.057),
    new THREE.Vector2(0.184, 0.078),
    new THREE.Vector2(0.196, 0.088),
    new THREE.Vector2(0.205, 0.085),
    new THREE.Vector2(0.207, 0.070),
  ];
  const dishGeo = new THREE.LatheGeometry(dishPts, 48);
  dishGeo.rotateX(zSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  dishGeo.computeVertexNormals();
  const dishMesh = new THREE.Mesh(dishGeo, rimMat);
  steelGroup.add(dishMesh);

  // 8 crisp tangentially-elongated dark cooling windows recessed cleanly inside the stamped trough (r = 0.149)
  const slotGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.008, 14);
  slotGeo.rotateX(Math.PI / 2);
  slotGeo.scale(0.68, 1.48, 1.0);
  const slotMat = new THREE.MeshBasicMaterial({ color: 0x090b0e });
  for (let i = 0; i < 8; i += 1) {
    const ang = (i * Math.PI * 2) / 8;
    const slot = new THREE.Mesh(slotGeo, slotMat);
    slot.position.set(Math.cos(ang) * 0.149, Math.sin(ang) * 0.149, zSign * 0.059);
    slot.rotation.z = ang;
    steelGroup.add(slot);
  }

  // Dark satin stamped steel center grease cap (колпачок ступицы visible on bare штампы in Photo 4)
  const capPts = [
    new THREE.Vector2(0.028, 0.068),
    new THREE.Vector2(0.027, 0.094),
    new THREE.Vector2(0.018, 0.101),
    new THREE.Vector2(0.0, 0.103),
  ];
  const centerCapGeo = new THREE.LatheGeometry(capPts, 24);
  centerCapGeo.rotateX(zSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  const centerDustCap = new THREE.Mesh(
    centerCapGeo,
    new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.62, metalness: 0.25 })
  );
  steelGroup.add(centerDustCap);

  // 5 realistic chrome hex lug nuts sitting cleanly on bolt circle (r = 0.056)
  const lugRing = new THREE.Group();
  lugRing.position.z = zSign * 0.075;
  const lugGeo = new THREE.CylinderGeometry(0.0085, 0.010, 0.014, 6);
  lugGeo.rotateX(Math.PI / 2);
  for (let l = 0; l < 5; l += 1) {
    const ang = (l * Math.PI * 2) / 5;
    const lug = new THREE.Mesh(lugGeo, chromeMat);
    lug.position.set(Math.cos(ang) * 0.056, Math.sin(ang) * 0.056, 0);
    lugRing.add(lug);
  }
  steelGroup.add(lugRing);

  // Authentic wide 1973 domed Soviet mirror-chrome hubcap ("колпак" with sculpted concentric crease, zero grey center dot!)
  const hubPts = [
    new THREE.Vector2(0.123, 0.079),
    new THREE.Vector2(0.120, 0.088),
    new THREE.Vector2(0.098, 0.099),
    new THREE.Vector2(0.091, 0.097),
    new THREE.Vector2(0.084, 0.102),
    new THREE.Vector2(0.048, 0.109),
    new THREE.Vector2(0.0, 0.112),
  ];
  const hubGeo = new THREE.LatheGeometry(hubPts, 48);
  hubGeo.rotateX(zSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  hubGeo.computeVertexNormals();
  const hubCap = new THREE.Mesh(hubGeo, chromeMat);
  steelGroup.add(hubCap);

  wRoot.add(steelGroup);

  // 2. Sculpted 8-Spoke Alloy Wheel Group (ВСМПО 8 спиц — shown when ps.wheel === 'alloy')
  const alloyGroup = new THREE.Group();
  alloyGroup.visible = false;

  const alloyDarkBacking = new THREE.Mesh(new THREE.CircleGeometry(0.194, 32), shadowBackMat);
  alloyDarkBacking.position.z = zSign * 0.045;
  if (zSign < 0) alloyDarkBacking.rotation.y = Math.PI;
  alloyGroup.add(alloyDarkBacking);

  const barrelPts = [
    new THREE.Vector2(0.175, 0.045),
    new THREE.Vector2(0.184, 0.078),
    new THREE.Vector2(0.198, 0.089),
    new THREE.Vector2(0.206, 0.085),
    new THREE.Vector2(0.207, 0.068),
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelPts, 48);
  barrelGeo.rotateX(zSign > 0 ? Math.PI / 2 : -Math.PI / 2);
  alloyGroup.add(new THREE.Mesh(barrelGeo, rimMat));

  const alloyHub = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.062, 0.032, 24), rimMat);
  alloyHub.rotation.x = Math.PI / 2;
  alloyHub.position.z = zSign * 0.068;
  alloyGroup.add(alloyHub);

  const alloyCap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.008, 20), chromeMat);
  alloyCap.rotation.x = Math.PI / 2;
  alloyCap.position.z = zSign * 0.086;
  alloyGroup.add(alloyCap);

  const spokeGeo = new THREE.BoxGeometry(0.128, 0.022, 0.015);
  for (let i = 0; i < 8; i += 1) {
    const ang = (i * Math.PI * 2) / 8;
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.position.set(Math.cos(ang) * 0.118, Math.sin(ang) * 0.118, zSign * 0.075);
    spoke.rotation.z = ang;
    alloyGroup.add(spoke);
  }
  wRoot.add(alloyGroup);

  // Tiny tire valve stem
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0038, 0.016, 8), trimMat);
  valve.rotation.x = zSign * Math.PI * 0.42;
  valve.position.set(0.172, 0.0, zSign * 0.088);
  wRoot.add(valve);

  return { steelGroup, alloyGroup, hubCap, lugRing, centerDustCap };
}

/**
 * Adds authentic LHD 1973 ИЖ-2125 cabin interior details visible through glass & open door:
 * steering wheel with chrome horn half-ring on left (+Z), interior rearview mirror,
 * and floor gear lever with black Bakelite knob.
 * (Front seats rely directly on sculpted Interior[8] leatherette geometry with zero boxy pads.)
 */
export function addInteriorCabinDetails(
  carBodyGroup: THREE.Group,
  mats: CarDetailsMaterials
): void {
  const { chromeMat, trimMat, izhBlueMat } = mats;
  const cabinGroup = new THREE.Group();

  // Left-hand-drive steering wheel (+Z = +0.345) with iconic Soviet chrome horn half-ring
  const wheelRoot = new THREE.Group();
  wheelRoot.position.set(-0.56, 0.975, 0.345);
  wheelRoot.rotation.z = -0.46;
  wheelRoot.rotation.y = Math.PI / 2;

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.178, 0.012, 12, 36), trimMat);
  wheelRoot.add(rim);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.028, 20), trimMat);
  hub.rotation.x = Math.PI / 2;
  wheelRoot.add(hub);

  const hornBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.030, 16), izhBlueMat);
  hornBadge.rotation.x = Math.PI / 2;
  wheelRoot.add(hornBadge);

  // Chrome horn half-ring (полукольцо сигнала)
  const hornRing = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.0045, 8, 28, Math.PI * 1.15), chromeMat);
  hornRing.rotation.z = Math.PI * 0.92;
  hornRing.position.z = -0.01;
  wheelRoot.add(hornRing);

  for (const ang of [Math.PI, -Math.PI * 0.16, Math.PI * 0.16]) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.014, 0.008), trimMat);
    spoke.rotation.z = ang;
    spoke.position.set(Math.cos(ang) * 0.088, Math.sin(ang) * 0.088, -0.006);
    wheelRoot.add(spoke);
  }
  cabinGroup.add(wheelRoot);

  // Interior rearview mirror suspended below windshield top header
  const mirrorStem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.06, 8), chromeMat);
  mirrorStem.position.set(-0.66, 1.29, 0.0);
  cabinGroup.add(mirrorStem);
  const intMirror = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.044, 0.165), trimMat);
  intMirror.position.set(-0.64, 1.255, 0.0);
  intMirror.rotation.y = 0.08;
  cabinGroup.add(intMirror);

  // Classic curved floor gearstick with round Bakelite knob
  const shiftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.56, 0.48, 0.0),
    new THREE.Vector3(-0.46, 0.64, 0.04),
    new THREE.Vector3(-0.41, 0.77, 0.05),
  ]);
  cabinGroup.add(new THREE.Mesh(new THREE.TubeGeometry(shiftCurve, 12, 0.0065, 8, false), chromeMat));
  const shiftKnob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), trimMat);
  shiftKnob.position.set(-0.41, 0.782, 0.05);
  cabinGroup.add(shiftKnob);

  carBodyGroup.add(cabinGroup);
}
