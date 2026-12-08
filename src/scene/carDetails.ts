import * as THREE from 'three';

export interface CarDetailsMaterials {
  chromeMat: THREE.Material;
  rubberMat: THREE.Material;
  trimMat: THREE.Material;
  cabinMat: THREE.Material;
  paintMat: THREE.Material;
  seatLeatherMat: THREE.Material;
  plateLampLensMat: THREE.Material;
  izhBlueMat: THREE.Material;
  hubMedallionMat: THREE.Material;
}

export interface InteriorCabinRefs {
  steeringSpinGroup: THREE.Group;
  shiftPivot: THREE.Group;
}

export interface RearBenchAndFuelRefs {
  rearCushionPivot: THREE.Group;
  rearBackPivot: THREE.Group;
  cargoShelfGroup: THREE.Group;
  spareHatchPivot: THREE.Group;
  sparePropRod: THREE.Mesh;
  spareWheelMount: THREE.Group;
  latchLevers: THREE.Mesh[];
  fuelPlatePivot: THREE.Group;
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
  caliperGroup: THREE.Group | null;
  hubCap: THREE.Mesh;
  lugRing: THREE.Group;
  centerDustCap: THREE.Mesh;
}

export interface ExteriorStyleExtrasRefs {
  stockMudflapsGroup: THREE.Group;
  rallyMudflapsGroup: THREE.Group;
  roofRackGroup: THREE.Group;
  rallyFogGroup: THREE.Group;
  fogLensMat: THREE.MeshPhysicalMaterial;
  fogHaloMat: THREE.MeshBasicMaterial;
  fogHalos: THREE.Mesh[];
  dispose: () => void;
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

  // Builds laser-straight piecewise trim using LineCurve3 between vertices (optionally closed)
  // so 90-degree window corners never develop Catmull-Rom S-wave overshoot into orange body panels.
  const makeStraightPathTube = (
    pts: [number, number, number][],
    radius: number,
    closed = false,
    filletDist = 0.014
  ) => {
    const vecs = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const path = new THREE.CurvePath<THREE.Vector3>();
    const count = closed ? vecs.length : vecs.length - 1;
    if (filletDist <= 0 || vecs.length < 3) {
      for (let i = 0; i < count; i += 1) {
        path.add(new THREE.LineCurve3(vecs[i], vecs[(i + 1) % vecs.length]));
      }
      return new THREE.TubeGeometry(path, Math.max(8, count * 4), radius, 6, closed);
    }

    const n = vecs.length;
    const cornerIn: THREE.Vector3[] = [];
    const cornerOut: THREE.Vector3[] = [];
    for (let i = 0; i < n; i += 1) {
      const prev = vecs[(i - 1 + n) % n];
      const curr = vecs[i];
      const next = vecs[(i + 1) % n];
      if (!closed && (i === 0 || i === n - 1)) {
        cornerIn.push(curr);
        cornerOut.push(curr);
      } else {
        const d1 = curr.distanceTo(prev);
        const d2 = curr.distanceTo(next);
        const f = Math.min(filletDist, d1 * 0.35, d2 * 0.35);
        cornerIn.push(curr.clone().lerp(prev, f / Math.max(1e-5, d1)));
        cornerOut.push(curr.clone().lerp(next, f / Math.max(1e-5, d2)));
      }
    }

    for (let i = 0; i < count; i += 1) {
      const a = cornerOut[i];
      const b = cornerIn[(i + 1) % n];
      if (a.distanceToSquared(b) > 1e-7) {
        path.add(new THREE.LineCurve3(a, b));
      }
      const nextIdx = (i + 1) % n;
      if (closed || nextIdx < n - 1) {
        path.add(new THREE.QuadraticBezierCurve3(cornerIn[nextIdx], vecs[nextIdx], cornerOut[nextIdx]));
      }
    }
    return new THREE.TubeGeometry(path, Math.max(20, count * 6), radius, 6, closed);
  };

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

  // Side chrome window trims & rocker moldings matched cleanly proud (+0.004 * zSign) of exact outer mesh vertices
  for (const zSign of [-1, 1]) {
    const isDriverDoor = zSign > 0;
    const frontTarget = isDriverDoor ? doorRef.doorLfPivot : fasciaGroup;
    const ox = isDriverDoor ? -dh.x : 0;
    const oy = isDriverDoor ? -dh.y : 0;
    const oz = isDriverDoor ? -dh.z : 0;
    const zOut = (zAbs: number) => zSign * (zAbs + 0.0045);

    // 1. Front door straight horizontal chrome beltline + crisp outer window surround
    frontTarget.add(
      new THREE.Mesh(
        makeStraightPathTube(
          [
            [-0.680 + ox, 0.967 + oy, zOut(0.677) + oz],
            [0.074 + ox, 0.965 + oy, zOut(0.692) + oz],
          ],
          0.0036,
          false,
          0
        ),
        chromeMat
      )
    );
    frontTarget.add(
      new THREE.Mesh(
        makeStraightPathTube(
          [
            [-0.677 + ox, 0.973 + oy, zOut(0.674) + oz],
            [-0.598 + ox, 1.107 + oy, zOut(0.651) + oz],
            [-0.488 + ox, 1.290 + oy, zOut(0.617) + oz],
            [-0.444 + ox, 1.332 + oy, zOut(0.610) + oz],
            [-0.405 + ox, 1.346 + oy, zOut(0.608) + oz],
            [-0.203 + ox, 1.360 + oy, zOut(0.610) + oz],
            [0.084 + ox, 1.355 + oy, zOut(0.617) + oz],
            [0.074 + ox, 0.965 + oy, zOut(0.692) + oz],
          ],
          0.0028,
          false,
          0.012
        ),
        chromeMat
      )
    );

    // 2. Rear door straight horizontal chrome beltline + window surround + vertical divider
    fasciaGroup.add(
      new THREE.Mesh(
        makeStraightPathTube(
          [
            [0.110, 0.965, zOut(0.693)],
            [0.948, 0.963, zOut(0.682)],
          ],
          0.0036,
          false,
          0
        ),
        chromeMat
      )
    );
    fasciaGroup.add(
      new THREE.Mesh(
        makeStraightPathTube(
          [
            [0.110, 0.965, zOut(0.693)],
            [0.117, 1.356, zOut(0.618)],
            [0.500, 1.336, zOut(0.616)],
            [0.764, 1.312, zOut(0.616)],
            [0.839, 1.169, zOut(0.645)],
            [0.948, 0.963, zOut(0.682)],
          ],
          0.0028,
          false,
          0.012
        ),
        chromeMat
      )
    );
    fasciaGroup.add(
      new THREE.Mesh(
        makeStraightPathTube(
          [
            [0.656, 0.965, zOut(0.678)],
            [0.644, 1.324, zOut(0.615)],
          ],
          0.0028,
          false,
          0
        ),
        chromeMat
      )
    );

    // 3. Rear quarter trapezoid window chrome surround (straight A/bottom edges + clean upper roofline)
    fasciaGroup.add(
      new THREE.Mesh(
        makeStraightPathTube(
          [
            [0.984, 0.957, zOut(0.677)],
            [0.800, 1.308, zOut(0.611)],
            [1.024, 1.277, zOut(0.615)],
            [1.175, 1.224, zOut(0.623)],
            [1.294, 1.127, zOut(0.640)],
            [1.446, 0.988, zOut(0.664)],
            [1.508, 0.935, zOut(0.677)],
          ],
          0.0028,
          true,
          0.010
        ),
        chromeMat
      )
    );

    // 4. Flush stainless-steel rocker sill trim hugging Chassis sill from front arch (-0.965) to rear arch (+0.636)
    fasciaGroup.add(
      new THREE.Mesh(
        makeStraightPathTube(
          [
            [-0.964, 0.274, zSign * 0.708],
            [-0.946, 0.296, zSign * 0.727],
            [-0.735, 0.297, zSign * 0.729],
            [0.628, 0.296, zSign * 0.727],
            [0.638, 0.289, zSign * 0.723],
          ],
          0.0044,
          false,
          0.008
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

  // Underside stamped hood inner frame & X-bracing (strictly tucked below skin so top stays 100% smooth)
  const makeHoodUnderRib = (
    p0: [number, number, number],
    p1: [number, number, number],
    width: number,
    height: number
  ) => {
    const v0 = new THREE.Vector3(p0[0] - hh.x, p0[1] - hh.y, p0[2]);
    const v1 = new THREE.Vector3(p1[0] - hh.x, p1[1] - hh.y, p1[2]);
    const dir = v1.clone().sub(v0);
    const len = dir.length();
    const rib = new THREE.Mesh(new THREE.BoxGeometry(len, height, width), paintMat);
    rib.position.copy(v0).addScaledVector(dir, 0.5);
    rib.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
    hoodRef.paintMeshes.push(rib);
    hoodRef.hoodPivot.add(rib);
  };
  for (const zSide of [-1, 1]) {
    makeHoodUnderRib([-1.94, 0.893, zSide * 0.42], [-1.14, 0.980, zSide * 0.44], 0.028, 0.010);
    makeHoodUnderRib([-1.90, 0.896, zSide * 0.39], [-1.56, 0.946, 0], 0.022, 0.008);
    makeHoodUnderRib([-1.56, 0.946, 0], [-1.15, 0.982, zSide * 0.39], 0.022, 0.008);
  }
  makeHoodUnderRib([-1.93, 0.894, -0.43], [-1.93, 0.894, 0.43], 0.030, 0.010);
  makeHoodUnderRib([-1.14, 0.980, -0.45], [-1.14, 0.980, 0.45], 0.032, 0.010);
  const latchPin = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.004, 0.034, 10), chromeMat);
  latchPin.position.set(-1.12 - hh.x, 0.964 - hh.y, 0);
  hoodRef.hoodPivot.add(latchPin);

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

  // Full exhaust line (resonator -> oval steel muffler -> over-axle bend to tailpipe) & rear live axle / leaf springs
  const underSteelMat = new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.72, metalness: 0.45 });
  const exhaustPipeMat = new THREE.MeshStandardMaterial({ color: 0x4c5158, roughness: 0.56, metalness: 0.62 });

  // Solid rear live-axle housing spanning left/right hubs + twin angled shock absorbers
  const axleTube = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 1.16, 14), underSteelMat);
  axleTube.rotation.x = Math.PI / 2;
  axleTube.position.set(1.010, 0.295, 0);
  fasciaGroup.add(axleTube);

  for (const zSign of [-1, 1]) {
    // Semi-elliptic multi-leaf rear spring pack + front/rear shackle mounts
    const springCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.56, 0.305, zSign * 0.465),
      new THREE.Vector3(0.80, 0.252, zSign * 0.465),
      new THREE.Vector3(1.01, 0.238, zSign * 0.465),
      new THREE.Vector3(1.24, 0.255, zSign * 0.465),
      new THREE.Vector3(1.46, 0.312, zSign * 0.465),
    ]);
    const leafPack = new THREE.Mesh(new THREE.TubeGeometry(springCurve, 18, 0.014, 6, false), underSteelMat);
    leafPack.scale.set(1, 0.62, 1.55);
    fasciaGroup.add(leafPack);

    const uBoltPlate = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.014, 0.064), underSteelMat);
    uBoltPlate.position.set(1.010, 0.246, zSign * 0.465);
    fasciaGroup.add(uBoltPlate);

    // Angled rear telescopic damper shock absorber
    const damper = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.014, 0.25, 10), underSteelMat);
    damper.position.set(1.045, 0.365, zSign * 0.415);
    damper.rotation.z = -0.28;
    damper.rotation.x = zSign * 0.16;
    fasciaGroup.add(damper);
  }

  // Resonator & main rear oval muffler feeding tailpipe strictly below spare-wheel well (y <= 0.324 < 0.371)
  const midResonator = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.34, 16), exhaustPipeMat);
  midResonator.rotation.z = Math.PI / 2;
  midResonator.position.set(-0.08, 0.232, -0.21);
  fasciaGroup.add(midResonator);

  const mainMuffler = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.40, 18), exhaustPipeMat);
  mainMuffler.rotation.z = Math.PI / 2;
  mainMuffler.scale.set(1, 0.64, 1.18);
  mainMuffler.position.set(1.44, 0.280, -0.355);
  fasciaGroup.add(mainMuffler);

  const exhaustCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.78, 0.242, -0.17),
    new THREE.Vector3(-0.25, 0.232, -0.21),
    new THREE.Vector3(0.55, 0.236, -0.22),
    new THREE.Vector3(0.84, 0.258, -0.26),
    new THREE.Vector3(1.01, 0.365, -0.30),
    new THREE.Vector3(1.20, 0.284, -0.34),
    new THREE.Vector3(1.66, 0.282, -0.365),
    new THREE.Vector3(1.94, 0.341, -0.395),
  ]);
  fasciaGroup.add(new THREE.Mesh(new THREE.TubeGeometry(exhaustCurve, 34, 0.017, 8, false), exhaustPipeMat));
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
  mats: CarDetailsMaterials,
  options: { isFront?: boolean; steerPivot?: THREE.Group } = {}
): WheelAssemblyRefs {
  const { chromeMat, trimMat } = mats;
  const { isFront = true, steerPivot } = options;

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
  alloyDarkBacking.position.z = zSign * 0.042;
  if (zSign < 0) alloyDarkBacking.rotation.y = Math.PI;
  alloyGroup.add(alloyDarkBacking);

  // Visible brake rotors (front) or finned brake drums (rear) framed cleanly behind the 8 alloy spokes
  const rotorSteelMat = new THREE.MeshStandardMaterial({ color: 0x9aa2ac, roughness: 0.28, metalness: 0.86 });
  if (isFront) {
    const rotorDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.138, 0.138, 0.008, 36), rotorSteelMat);
    rotorDisc.rotation.x = Math.PI / 2;
    rotorDisc.position.z = zSign * 0.047;
    alloyGroup.add(rotorDisc);

    const rotorHat = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.012, 24), trimMat);
    rotorHat.rotation.x = Math.PI / 2;
    rotorHat.position.z = zSign * 0.051;
    alloyGroup.add(rotorHat);

    const rotorSlotGeo = new THREE.BoxGeometry(0.048, 0.0035, 0.010);
    for (let s = 0; s < 8; s += 1) {
      const ang = (s * Math.PI * 2) / 8 + 0.2;
      const slot = new THREE.Mesh(rotorSlotGeo, shadowBackMat);
      slot.position.set(Math.cos(ang) * 0.106, Math.sin(ang) * 0.106, zSign * 0.048);
      slot.rotation.z = ang + 0.32;
      alloyGroup.add(slot);
    }
  } else {
    const drumMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.120, 0.124, 0.022, 32), trimMat);
    drumMesh.rotation.x = Math.PI / 2;
    drumMesh.position.z = zSign * 0.050;
    alloyGroup.add(drumMesh);

    const finGeo = new THREE.BoxGeometry(0.026, 0.006, 0.024);
    for (let f = 0; f < 12; f += 1) {
      const ang = (f * Math.PI * 2) / 12;
      const fin = new THREE.Mesh(finGeo, rotorSteelMat);
      fin.position.set(Math.cos(ang) * 0.114, Math.sin(ang) * 0.114, zSign * 0.051);
      fin.rotation.z = ang;
      alloyGroup.add(fin);
    }
  }

  let caliperGroup: THREE.Group | null = null;
  if (isFront && steerPivot) {
    // Non-rotating crimson brake caliper mounted on steering knuckle inside steerPivot (5.5mm clear of spokes)
    caliperGroup = new THREE.Group();
    caliperGroup.visible = false;
    const caliperMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.34, metalness: 0.42 });
    const calBody = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.098, 0.028), caliperMat);
    calBody.position.set(0.102, 0.036, zSign * 0.048);
    calBody.rotation.z = -0.34;
    caliperGroup.add(calBody);
    const calPistonCap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.026, 14), caliperMat);
    calPistonCap.rotation.x = Math.PI / 2;
    calPistonCap.position.set(0.102, 0.036, zSign * 0.049);
    caliperGroup.add(calPistonCap);
    steerPivot.add(caliperGroup);
  }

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

  return { steelGroup, alloyGroup, caliperGroup, hubCap, lugRing, centerDustCap };
}

/**
 * Adds authentic LHD 1973 ИЖ-2125 cabin interior details with zero duplicates:
 * - Single sculpted steering wheel with front-facing chrome horn ring on native column (+Z = +0.377)
 * - Single animated floor gearstick emerging from the native Interior[8] rubber gaiter
 * - Floor parking brake lever (ручник) on center tunnel + 3 footwell pedals (clutch, brake, gas)
 * - Sealed charcoal footwell bulkhead, side kick-panels, floor pan, transmission tunnel,
 *   compact low-profile door sill / A-pillar jambs & lower door shut-face cap (tucked below beltline taper)
 * - Slim folded sun visors flush against the front headliner header.
 */
export function addInteriorCabinDetails(
  carBodyGroup: THREE.Group,
  doorRef: DoorPivotRef,
  mats: CarDetailsMaterials
): InteriorCabinRefs {
  const { chromeMat, trimMat, cabinMat, rubberMat, izhBlueMat } = mats;
  const cabinGroup = new THREE.Group();

  // 1. Sealed cabin footwell enclosure (eliminates orange inner fender/firewall bleed when door opens)
  const firewallWall = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.52, 1.28), cabinMat);
  firewallWall.position.set(-1.055, 0.61, 0);
  cabinGroup.add(firewallWall);

  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.014, 1.30), cabinMat);
  floorPan.position.set(-0.34, 0.344, 0);
  cabinGroup.add(floorPan);

  // Center transmission tunnel wrapping neatly beneath the native shifter bezel (|Z| <= 0.074)
  const tunnelCover = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.135, 0.145), cabinMat);
  tunnelCover.position.set(-0.35, 0.415, 0);
  cabinGroup.add(tunnelCover);

  for (const zSign of [-1, 1]) {
    // Footwell side kick-panels tucked comfortably inside outer fender shell width
    const kickPanel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.48, 0.020), cabinMat);
    kickPanel.position.set(-0.90, 0.60, zSign * 0.642);
    cabinGroup.add(kickPanel);

    // Lower A-pillar jamb finisher kept strictly below beltline taper (y <= 0.825, |z| <= 0.684) so nothing pokes out externally
    const aJamb = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.44, 0.032), trimMat);
    aJamb.position.set(-0.742, 0.59, zSign * 0.665);
    cabinGroup.add(aJamb);

    // Brushed aluminum/dark door sill scuff plate (порог)
    const sillPlate = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.014, 0.062), trimMat);
    sillPlate.position.set(-0.34, 0.344, zSign * 0.672);
    cabinGroup.add(sillPlate);
  }

  // Front hinge-edge shut-face cap & classic 1973 driver inner door hardware flush-mounted on door card (z <= 0.634)
  const dh = doorRef.doorLfHinge;
  const doorFrontShutCap = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.44, 0.084), trimMat);
  doorFrontShutCap.position.set(-0.748 - dh.x, 0.605 - dh.y, 0.670 - dh.z);
  doorRef.doorLfPivot.add(doorFrontShutCap);

  const doorArmrest = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.044, 0.044), rubberMat);
  doorArmrest.position.set(-0.33 - dh.x, 0.715 - dh.y, 0.616 - dh.z);
  doorRef.doorLfPivot.add(doorArmrest);

  const crankShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.016, 10), chromeMat);
  crankShaft.rotation.x = Math.PI / 2;
  crankShaft.position.set(-0.48 - dh.x, 0.775 - dh.y, 0.624 - dh.z);
  doorRef.doorLfPivot.add(crankShaft);
  const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.012, 0.008), chromeMat);
  crankArm.position.set(-0.51 - dh.x, 0.762 - dh.y, 0.616 - dh.z);
  crankArm.rotation.z = 0.35;
  doorRef.doorLfPivot.add(crankArm);
  const crankKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.007, 0.016, 10), trimMat);
  crankKnob.rotation.x = Math.PI / 2;
  crankKnob.position.set(-0.538 - dh.x, 0.751 - dh.y, 0.608 - dh.z);
  doorRef.doorLfPivot.add(crankKnob);

  const innerLatch = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.014, 0.010), chromeMat);
  innerLatch.position.set(-0.39 - dh.x, 0.822 - dh.y, 0.614 - dh.z);
  doorRef.doorLfPivot.add(innerLatch);

  // Driver footwell hanging pedals (clutch, brake, accelerator) visible when opening the door
  const pedalSpecs = [
    { z: 0.47, w: 0.046, h: 0.056, xOff: -0.96 },
    { z: 0.37, w: 0.048, h: 0.056, xOff: -0.96 },
    { z: 0.27, w: 0.036, h: 0.095, xOff: -0.975 },
  ];
  for (const pd of pedalSpecs) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.17, 0.012), trimMat);
    stalk.position.set(pd.xOff - 0.025, 0.56, pd.z);
    stalk.rotation.z = -0.32;
    cabinGroup.add(stalk);

    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.014, pd.h, pd.w), rubberMat);
    pad.position.set(pd.xOff, 0.47, pd.z);
    pad.rotation.z = 0.45;
    cabinGroup.add(pad);
  }

  // Slim folded sun visors tucked flat against the roof header above the windshield
  for (const zSign of [-1, 1]) {
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.012, 0.34), cabinMat);
    visor.position.set(-0.50, 1.368, zSign * 0.31);
    visor.rotation.z = 0.08;
    cabinGroup.add(visor);
  }

  // 2. Single Left-Hand-Drive steering wheel aligned flush onto native Interior[1] column tip (-0.556, 0.948, 0.377)
  const steeringMount = new THREE.Group();
  steeringMount.position.set(-0.556, 0.948, 0.377);
  steeringMount.rotation.z = -0.46;
  steeringMount.rotation.y = Math.PI / 2;

  const steeringSpinGroup = new THREE.Group();
  steeringMount.add(steeringSpinGroup);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.0115, 12, 36), trimMat);
  steeringSpinGroup.add(rim);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.037, 0.032, 20), trimMat);
  hub.rotation.x = Math.PI / 2;
  steeringSpinGroup.add(hub);

  const hornBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.034, 16), izhBlueMat);
  hornBadge.rotation.x = Math.PI / 2;
  steeringSpinGroup.add(hornBadge);

  // Classic ИЖ chrome half/three-quarter horn ring mounted cleanly on the driver-facing side (+Z)
  const hornRing = new THREE.Mesh(new THREE.TorusGeometry(0.116, 0.0046, 10, 32, Math.PI * 1.45), chromeMat);
  hornRing.rotation.z = Math.PI * 0.775;
  hornRing.position.z = 0.012;
  steeringSpinGroup.add(hornRing);

  for (const ang of [Math.PI, -Math.PI * 0.16, Math.PI * 0.16]) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.158, 0.013, 0.008), trimMat);
    spoke.rotation.z = ang;
    spoke.position.set(Math.cos(ang) * 0.084, Math.sin(ang) * 0.084, -0.004);
    steeringSpinGroup.add(spoke);
  }
  cabinGroup.add(steeringMount);

  // 3. Single Animated Floor Gearshift Lever rising cleanly out of native Interior[8] boot (-0.672, 0.545, 0.010)
  const shiftPivot = new THREE.Group();
  shiftPivot.position.set(-0.672, 0.545, 0.010);
  const shiftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.052, 0.122, 0.005),
    new THREE.Vector3(0.105, 0.222, 0.008),
  ]);
  shiftPivot.add(new THREE.Mesh(new THREE.TubeGeometry(shiftCurve, 12, 0.0058, 8, false), chromeMat));
  const shiftKnob = new THREE.Mesh(new THREE.SphereGeometry(0.020, 14, 12), trimMat);
  shiftKnob.position.set(0.107, 0.232, 0.008);
  shiftPivot.add(shiftKnob);
  const shiftCapDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.003, 14), chromeMat);
  shiftCapDisk.position.set(0.109, 0.251, 0.008);
  shiftCapDisk.rotation.z = -0.22;
  shiftPivot.add(shiftCapDisk);
  cabinGroup.add(shiftPivot);

  // 4. Floor Handbrake Lever (ручник) on tunnel between front seats
  const handbrakeGroup = new THREE.Group();
  handbrakeGroup.position.set(-0.22, 0.44, 0.015);
  const hbBoot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.042, 0.042), rubberMat);
  hbBoot.position.set(-0.02, 0.01, 0);
  handbrakeGroup.add(hbBoot);
  const hbArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.014, 0.016), trimMat);
  hbArm.position.set(-0.08, 0.055, 0);
  hbArm.rotation.z = -0.28;
  handbrakeGroup.add(hbArm);
  const hbGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.095, 12), rubberMat);
  hbGrip.rotation.z = Math.PI / 2 - 0.28;
  hbGrip.position.set(-0.155, 0.078, 0);
  handbrakeGroup.add(hbGrip);
  const hbBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 10), chromeMat);
  hbBtn.rotation.z = Math.PI / 2 - 0.28;
  hbBtn.position.set(-0.205, 0.093, 0);
  handbrakeGroup.add(hbBtn);
  cabinGroup.add(handbrakeGroup);

  carBodyGroup.add(cabinGroup);
  return { steeringSpinGroup, shiftPivot };
}

/**
 * Adds 4 dark inner wheelhouse arch tubs (подкрылки) and a lower front radiator apron baffle
 * so daylight never leaks through wheel arches or lower valance slots, and rear mudflaps mount cleanly.
 */
export function addWheelhouseAndValanceLiners(
  carBodyGroup: THREE.Group,
  mats: Pick<CarDetailsMaterials, 'rubberMat' | 'trimMat'>
): void {
  const { rubberMat, trimMat } = mats;
  const linerGroup = new THREE.Group();

  // thetaStart = PI * 0.5 -> after rotateX(PI/2), y = -r*cos(theta) spans [0..+r] ONLY (upper arch liner!)
  const tubGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.22, 20, 1, true, Math.PI * 0.5, Math.PI);
  tubGeo.rotateX(Math.PI / 2);

  for (const axleX of [-1.411, 1.010]) {
    for (const zSign of [-1, 1]) {
      const tub = new THREE.Mesh(tubGeo, rubberMat);
      tub.position.set(axleX, 0.295, zSign * 0.585);
      linerGroup.add(tub);

      const innerWall = new THREE.Mesh(new THREE.CircleGeometry(0.35, 18, 0, Math.PI), rubberMat);
      if (zSign < 0) innerWall.rotation.y = Math.PI;
      innerWall.position.set(axleX, 0.295, zSign * 0.475);
      linerGroup.add(innerWall);

      if (axleX > 0) {
        // Inner wheelhouse splash shield bridging lower valance seam to wheelwell behind rear tire
        const rearSplash = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.18), rubberMat);
        rearSplash.position.set(1.435, 0.365, zSign * 0.592);
        linerGroup.add(rearSplash);
      }
    }
  }

  // Lower front valance radiator baffle blocking daylight through under-bumper cooling slots
  const lowerValanceBaffle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.16, 0.84), trimMat);
  lowerValanceBaffle.position.set(-1.90, 0.385, 0);
  linerGroup.add(lowerValanceBaffle);

  carBodyGroup.add(linerGroup);
}

/**
 * Adds the authentic ИЖ-2125 Kombi cargo deck, recessed seat pan ("ниша"), side release latches ("защёлки"),
 * flip-forward cushion with grey steel pan, flat-folding hardboard-backed backrest, shortened stowing parcel
 * shelf ("полка"), recessed painted spare-wheel well with 3D spare tire & hinged steel hatch lid ("лючок под запаску"),
 * plus the spring-hinged rear license plate concealing the chrome fuel filler neck behind the tail panel.
 */
export function addRearBenchAndFuelHatch(
  carBodyGroup: THREE.Group,
  plateTex: THREE.Texture,
  mats: Pick<CarDetailsMaterials, 'chromeMat' | 'trimMat' | 'rubberMat' | 'seatLeatherMat' | 'paintMat'>,
  paintMeshes: THREE.Mesh[]
): RearBenchAndFuelRefs {
  const { chromeMat, trimMat, rubberMat, seatLeatherMat, paintMat } = mats;

  const cargoHardboardMat = new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.88, metalness: 0.06 });
  const cushionPanGreyMat = new THREE.MeshStandardMaterial({ color: 0x767b82, roughness: 0.56, metalness: 0.34 });
  const hatchSteelMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.48, metalness: 0.34 });
  const shelfFeltMat = new THREE.MeshStandardMaterial({ color: 0x34363a, roughness: 0.92, metalness: 0.03 });
  const nylonBlockMat = new THREE.MeshStandardMaterial({ color: 0xe6e1d3, roughness: 0.55, metalness: 0.05 });

  const addPainted = (mesh: THREE.Mesh, parent: THREE.Object3D = carBodyGroup) => {
    paintMeshes.push(mesh);
    parent.add(mesh);
    return mesh;
  };

  // 1. Body-colored recessed rear seat pan ("ниша"), cross-bridge ("перемычка"), side decks & shallow spare-wheel well
  // Positioned strictly ABOVE native Chassis g[2] pan (y <= 0.356) so zero floor Z-fighting and zero underbody box beneath rear bumper!
  const seatPanFloor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.014, 1.14), paintMat);
  seatPanFloor.position.set(0.71, 0.448, 0);
  addPainted(seatPanFloor);

  const frontPanStep = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.055, 1.14), paintMat);
  frontPanStep.position.set(0.48, 0.445, 0);
  addPainted(frontPanStep);

  const panRearRiser = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.095, 1.14), paintMat);
  panRearRiser.position.set(0.935, 0.495, 0);
  addPainted(panRearRiser);

  // Body-colored stamped cross-bridge between folded backrest & spare hatch (matching Photo 12)
  const cargoBridge = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.018, 1.16), paintMat);
  cargoBridge.position.set(1.005, 0.545, 0);
  addPainted(cargoBridge);
  for (const bz of [-0.36, -0.18, 0, 0.18, 0.36]) {
    const bead = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.006, 0.024), paintMat);
    bead.position.set(1.005, 0.555, bz);
    addPainted(bead);
  }

  // Side trunk shelves & rounded vinyl-wrapped rear wheel arches (Photos 4, 5, 10, 12)
  for (const zSign of [-1, 1]) {
    const sideDeck = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.016, 0.18), paintMat);
    sideDeck.position.set(1.48, 0.545, zSign * 0.485);
    addPainted(sideDeck);

    const sideRib = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.006, 0.022), paintMat);
    sideRib.position.set(1.48, 0.554, zSign * 0.465);
    addPainted(sideRib);

    const archBolster = new THREE.Mesh(
      new THREE.CylinderGeometry(0.195, 0.215, 0.15, 16, 1, false, 0, Math.PI),
      rubberMat
    );
    archBolster.rotation.x = Math.PI / 2;
    archBolster.position.set(1.22, 0.543, zSign * 0.515);
    carBodyGroup.add(archBolster);
  }

  // Low rear sill inner apron & weatherstrip seal + latch striker (Photos 4, 5, 6)
  const rearSillApron = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.078, 0.90), paintMat);
  rearSillApron.position.set(1.90, 0.574, 0);
  addPainted(rearSillApron);

  const sillSeal = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.96), rubberMat);
  sillSeal.position.set(1.905, 0.612, 0);
  carBodyGroup.add(sillSeal);

  const sillStriker = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.026, 0.036), chromeMat);
  sillStriker.position.set(1.895, 0.602, 0);
  carBodyGroup.add(sillStriker);

  // Recessed painted spare-wheel well tucked above Chassis g[2] underbody pan (y = 0.371..0.551)
  const wellBottom = new THREE.Mesh(new THREE.BoxGeometry(0.79, 0.014, 0.78), paintMat);
  wellBottom.position.set(1.475, 0.378, 0);
  addPainted(wellBottom);
  const wellFrontWall = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.175, 0.78), paintMat);
  wellFrontWall.position.set(1.085, 0.464, 0);
  addPainted(wellFrontWall);
  const wellRearWall = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.175, 0.78), paintMat);
  wellRearWall.position.set(1.865, 0.464, 0);
  addPainted(wellRearWall);
  for (const zSign of [-1, 1]) {
    const wellSideWall = new THREE.Mesh(new THREE.BoxGeometry(0.79, 0.175, 0.014), paintMat);
    wellSideWall.position.set(1.475, 0.464, zSign * 0.388);
    addPainted(wellSideWall);
  }

  // Mount point for the 5th full-size car wheel inside the trunk well (dynamically populated from active car wheel style!)
  const spareWheelMount = new THREE.Group();
  spareWheelMount.position.set(1.43, 0.456, 0.03);
  carBodyGroup.add(spareWheelMount);

  const toolBag = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.068, 0.12), trimMat);
  toolBag.position.set(1.74, 0.419, -0.26);
  carBodyGroup.add(toolBag);

  // Hinged stamped matte-black steel spare-wheel hatch lid ("лючок под запаску", Photos 4 & 5)
  const spareHatchPivot = new THREE.Group();
  spareHatchPivot.position.set(1.09, 0.556, 0);

  const hatchLid = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.014, 0.77), hatchSteelMat);
  hatchLid.position.set(0.375, 0.004, 0);
  spareHatchPivot.add(hatchLid);

  for (const rOff of [-0.14, 0.14]) {
    const topRib = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.005, 0.024), hatchSteelMat);
    topRib.position.set(0.375, 0.013, rOff);
    spareHatchPivot.add(topRib);

    const underRib = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.014, 0.018), trimMat);
    underRib.position.set(0.375, -0.008, rOff * 1.4);
    spareHatchPivot.add(underRib);
  }
  const hatchPull = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.012, 0.075), trimMat);
  hatchPull.position.set(0.735, 0.014, 0);
  spareHatchPivot.add(hatchPull);
  carBodyGroup.add(spareHatchPivot);

  // Thin painted prop-rod stay connecting well rim to open spare hatch lid (Photo 4)
  const sparePropRod = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.34, 8), paintMat);
  sparePropRod.position.set(1.225, 0.725, -0.365);
  sparePropRod.rotation.z = -0.265;
  sparePropRod.visible = false;
  addPainted(sparePropRod);

  // 2. Side release latches ("защёлки", Photo 11) with metallic brackets, levers & nylon striker blocks
  const latchLevers: THREE.Mesh[] = [];
  for (const zSign of [-1, 1]) {
    const latchMount = new THREE.Group();
    latchMount.position.set(0.935, 0.755, zSign * 0.562);

    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.028, 0.018), cushionPanGreyMat);
    latchMount.add(bracket);

    const nylonBlock = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.018, 0.016), nylonBlockMat);
    nylonBlock.position.set(0.014, 0.012, -zSign * 0.008);
    latchMount.add(nylonBlock);

    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.012, 0.014), trimMat);
    lever.position.set(-0.018, 0.010, -zSign * 0.010);
    latchMount.add(lever);
    latchLevers.push(lever);

    carBodyGroup.add(latchMount);
  }

  // 3. Flip-forward rear cushion with rigid grey-steel underside pan (strict 2mm separation -> zero Z-fighting!)
  const rearCushionPivot = new THREE.Group();
  rearCushionPivot.position.set(0.485, 0.470, 0);
  const cushionShape = new THREE.Shape();
  cushionShape.moveTo(0.012, 0.014);
  cushionShape.lineTo(0.418, 0.014);
  cushionShape.lineTo(0.418, 0.106);
  cushionShape.quadraticCurveTo(0.22, 0.132, 0.036, 0.116);
  cushionShape.quadraticCurveTo(-0.008, 0.072, 0.012, 0.014);
  const cushionGeo = new THREE.ExtrudeGeometry(cushionShape, {
    depth: 1.12,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 8,
  });
  cushionGeo.translate(0, 0, -0.56);
  rearCushionPivot.add(new THREE.Mesh(cushionGeo, seatLeatherMat));

  // Rigid satin-grey stamped steel underside pan strictly separated (y_loc in [-0.012..0.000], foam starts at +0.002)
  const cushionUnderPan = new THREE.Mesh(new THREE.BoxGeometry(0.402, 0.012, 1.09), cushionPanGreyMat);
  cushionUnderPan.position.set(0.215, -0.006, 0);
  rearCushionPivot.add(cushionUnderPan);
  for (const zSign of [-1, 1]) {
    const bumperStop = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.012, 0.026), rubberMat);
    bumperStop.position.set(0.34, -0.013, zSign * 0.38);
    rearCushionPivot.add(bumperStop);
  }
  carBodyGroup.add(rearCushionPivot);

  // 4. Flat-folding backrest dropping flush into the recessed seat pan (Photos 10 & 12)
  const rearBackPivot = new THREE.Group();
  rearBackPivot.position.set(0.935, 0.525, 0);
  rearBackPivot.rotation.z = -0.22;

  const backFoam = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.435, 1.14), seatLeatherMat);
  backFoam.position.set(-0.022, 0.218, 0);
  rearBackPivot.add(backFoam);

  for (let i = -2; i <= 2; i += 1) {
    const pleat = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.37, 0.16), seatLeatherMat);
    pleat.position.set(-0.054, 0.218, i * 0.205);
    rearBackPivot.add(pleat);
  }

  // Dark textured cargo hardboard back panel & steel trim frame forming a flat floor flush with cargoBridge (y = 0.547)
  const backCargoBoard = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.435, 1.145), cargoHardboardMat);
  backCargoBoard.position.set(0.014, 0.218, 0);
  rearBackPivot.add(backCargoBoard);

  for (const rz of [-0.36, 0, 0.36]) {
    const slideStrip = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.39, 0.014), cushionPanGreyMat);
    slideStrip.position.set(0.023, 0.218, rz);
    rearBackPivot.add(slideStrip);
  }
  carBodyGroup.add(rearBackPivot);

  // 5. Shortened realistic parcel shelf ("полка", depth 0.34m matching Photo 3) that stows down with the bench
  const cargoShelfGroup = new THREE.Group();
  const shelfBoard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.016, 1.18), shelfFeltMat);
  shelfBoard.position.set(1.19, 0.935, 0);
  cargoShelfGroup.add(shelfBoard);
  for (const xEdge of [1.025, 1.355]) {
    const shelfLip = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.024, 1.18), rubberMat);
    shelfLip.position.set(xEdge, 0.937, 0);
    cargoShelfGroup.add(shelfLip);
  }
  carBodyGroup.add(cargoShelfGroup);

  // 6. Hidden fuel filler neck pocket + proud chrome screw cap sitting directly above the rear bumper (Photo 6)
  const fuelBayGroup = new THREE.Group();
  const bayPocket = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.096, 0.195), trimMat);
  bayPocket.position.set(2.022, 0.594, 0);
  fuelBayGroup.add(bayPocket);

  const fillerNeckRing = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.045, 0.014, 22), rubberMat);
  fillerNeckRing.rotation.z = Math.PI / 2;
  fillerNeckRing.position.set(2.033, 0.594, 0);
  fuelBayGroup.add(fillerNeckRing);

  const chromeCap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.018, 24), chromeMat);
  chromeCap.rotation.z = Math.PI / 2;
  chromeCap.position.set(2.041, 0.594, 0);
  fuelBayGroup.add(chromeCap);

  const capEar = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.014, 0.062), chromeMat);
  capEar.position.set(2.050, 0.594, 0);
  fuelBayGroup.add(capEar);
  carBodyGroup.add(fuelBayGroup);

  // Spring-hinged rear license plate carrier positioned above bumper & ФП-134 lamps (y=0.536)
  const fuelPlatePivot = new THREE.Group();
  fuelPlatePivot.position.set(2.048, 0.536, 0);

  const plateBacking = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.112, 0.428), paintMat);
  plateBacking.position.set(0.008, 0.056, 0);
  addPainted(plateBacking, fuelPlatePivot);

  const rearPlateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.416, 0.104),
    new THREE.MeshBasicMaterial({ map: plateTex })
  );
  rearPlateMesh.position.set(0.013, 0.056, 0);
  rearPlateMesh.rotation.y = Math.PI / 2;
  fuelPlatePivot.add(rearPlateMesh);

  const hingeBracket = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.014, 0.12), chromeMat);
  hingeBracket.position.set(0.002, 0.004, 0);
  fuelPlatePivot.add(hingeBracket);

  const springCoil = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.072, 12), chromeMat);
  springCoil.rotation.x = Math.PI / 2;
  springCoil.position.set(0.006, 0.010, 0);
  fuelPlatePivot.add(springCoil);

  carBodyGroup.add(fuelPlatePivot);

  return {
    rearCushionPivot,
    rearBackPivot,
    cargoShelfGroup,
    spareHatchPivot,
    sparePropRod,
    spareWheelMount,
    latchLevers,
    fuelPlatePivot,
  };
}

/**
 * Adds toggleable 3D exterior styling extras ("7. Стиль 3D"):
 * - Clean single front & rear mudflaps (stock black ИЖ rubber vs wide red rally)
 * - Classic 1973 chrome + wood-slat roof expedition rack clamped onto roof rain gutters
 * - Matte-black sport front chin spoiler / lip beneath the front apron.
 */
export function addExteriorStyleExtras(
  carBodyGroup: THREE.Group,
  mats: Pick<CarDetailsMaterials, 'chromeMat' | 'trimMat' | 'rubberMat'>
): ExteriorStyleExtrasRefs {
  const { chromeMat, trimMat, rubberMat } = mats;

  const stockMudflapsGroup = new THREE.Group();
  const rallyMudflapsGroup = new THREE.Group();
  const rallyRedMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.44, metalness: 0.04 });
  const aluBracketMat = new THREE.MeshStandardMaterial({ color: 0xa4acb6, roughness: 0.30, metalness: 0.80 });

  // Clean dark rubber mudflaps tucked directly into front & rear wheelhouses (zero air gap, zero white badge)
  for (const zSign of [-1, 1]) {
    const axleFlaps = [
      { x: -0.958, z: zSign * 0.608, hStock: 0.212, wStock: 0.180, yStock: 0.233, hRally: 0.242, wRally: 0.222, yRally: 0.236 },
      { x: 1.466, z: zSign * 0.600, hStock: 0.232, wStock: 0.184, yStock: 0.242, hRally: 0.256, wRally: 0.236, yRally: 0.244 },
    ];
    for (const af of axleFlaps) {
      // Stock 1973 ИЖ matte black rubber flap + upper wheelwell return flange + twin molded horizontal ribs
      const sFlap = new THREE.Group();
      sFlap.position.set(af.x, af.yStock, af.z);
      sFlap.rotation.z = -0.07;

      const sBody = new THREE.Mesh(new THREE.BoxGeometry(0.011, af.hStock, af.wStock), rubberMat);
      sFlap.add(sBody);
      // Inner wheelhouse mounting block eliminating any daylight gap above or behind the flap
      const sPocketFlange = new THREE.Mesh(
        new THREE.BoxGeometry(0.056, 0.088, af.wStock * 0.86),
        rubberMat
      );
      sPocketFlange.position.set(-0.024, af.hStock * 0.36, -zSign * 0.012);
      sFlap.add(sPocketFlange);
      const sBracket = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, af.wStock * 0.94), trimMat);
      sBracket.position.y = af.hStock * 0.44;
      sFlap.add(sBracket);
      for (const ribY of [-af.hStock * 0.32, -af.hStock * 0.21]) {
        const sRib = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.008, af.wStock * 0.88), trimMat);
        sRib.position.y = ribY;
        sFlap.add(sRib);
      }
      stockMudflapsGroup.add(sFlap);

      // Rally wide crimson polyurethane flap + wheelwell flange + brushed alu retainer + 3 chrome rivets
      const rFlap = new THREE.Group();
      rFlap.position.set(af.x + 0.006, af.yRally, af.z + zSign * 0.010);
      rFlap.rotation.z = -0.12;

      const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.013, af.hRally, af.wRally), rallyRedMat);
      rFlap.add(rBody);
      const rPocketFlange = new THREE.Mesh(
        new THREE.BoxGeometry(0.058, 0.092, af.wRally * 0.84),
        rubberMat
      );
      rPocketFlange.position.set(-0.025, af.hRally * 0.36, -zSign * 0.016);
      rFlap.add(rPocketFlange);
      const rBar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.018, af.wRally * 0.94), aluBracketMat);
      rBar.position.y = af.hRally * 0.42;
      rFlap.add(rBar);
      for (const rz of [-0.068, 0, 0.068]) {
        const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.019, 8), chromeMat);
        rivet.rotation.z = Math.PI / 2;
        rivet.position.set(0, af.hRally * 0.42, rz);
        rFlap.add(rivet);
      }
      rallyMudflapsGroup.add(rFlap);
    }
  }
  carBodyGroup.add(stockMudflapsGroup);
  carBodyGroup.add(rallyMudflapsGroup);

  // Classic 1973 chrome + varnished wood-slat roof rack clamped to drip rails
  const roofRackGroup = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b4c1e, roughness: 0.42, metalness: 0.06 });

  const makeRackTube = (p0: [number, number, number], p1: [number, number, number], rad = 0.007) => {
    const a = new THREE.Vector3(...p0);
    const b = new THREE.Vector3(...p1);
    const dir = b.clone().sub(a);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, dir.length(), 10), chromeMat);
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  };

  // Gutter clamp feet + chrome risers resting directly on exact Chassis roof drip rails
  const mountXs: Array<{ x: number; railY: number; railZ: number }> = [
    { x: -0.06, railY: 1.392, railZ: 0.642 },
    { x: 0.72, railY: 1.345, railZ: 0.644 },
  ];
  for (const m of mountXs) {
    for (const zSign of [-1, 1]) {
      const clampFoot = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.016, 0.024), rubberMat);
      clampFoot.position.set(m.x, m.railY + 0.006, zSign * m.railZ);
      roofRackGroup.add(clampFoot);

      const clampBracket = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.028, 0.016), chromeMat);
      clampBracket.position.set(m.x, m.railY + 0.018, zSign * m.railZ);
      roofRackGroup.add(clampBracket);

      roofRackGroup.add(makeRackTube([m.x, m.railY + 0.022, zSign * m.railZ], [m.x, 1.472, zSign * 0.515], 0.008));
    }
    // Load crossbar
    roofRackGroup.add(makeRackTube([m.x, 1.472, -0.525], [m.x, 1.472, 0.525], 0.0085));
  }
  // Upper basket guard rails (spanning x = -0.18 .. +0.86, y = 1.535)
  for (const zSign of [-1, 1]) {
    roofRackGroup.add(makeRackTube([-0.16, 1.472, zSign * 0.52], [0.84, 1.472, zSign * 0.52], 0.0075));
    roofRackGroup.add(makeRackTube([-0.16, 1.532, zSign * 0.52], [0.84, 1.532, zSign * 0.52], 0.0075));
    for (const vx of [-0.16, 0.18, 0.52, 0.84]) {
      roofRackGroup.add(makeRackTube([vx, 1.472, zSign * 0.52], [vx, 1.532, zSign * 0.52], 0.0065));
    }
  }
  roofRackGroup.add(makeRackTube([-0.16, 1.532, -0.52], [-0.16, 1.532, 0.52], 0.0075));
  roofRackGroup.add(makeRackTube([0.84, 1.532, -0.52], [0.84, 1.532, 0.52], 0.0075));
  roofRackGroup.add(makeRackTube([-0.16, 1.472, -0.52], [-0.16, 1.472, 0.52], 0.0075));
  roofRackGroup.add(makeRackTube([0.84, 1.472, -0.52], [0.84, 1.472, 0.52], 0.0075));

  // 6 varnished longitudinal wood slats
  for (const sz of [-0.40, -0.24, -0.08, 0.08, 0.24, 0.40]) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.011, 0.056), woodMat);
    slat.position.set(0.34, 1.480, sz);
    roofRackGroup.add(slat);
  }
  roofRackGroup.visible = false;
  carBodyGroup.add(roofRackGroup);

  // Authentic 1970s Soviet Rally Kit: twin yellow bumper-mounted ФГ-119 fog lamps + brushed aluminum sump skid plate
  const rallyFogGroup = new THREE.Group();
  const fogLensMat = new THREE.MeshPhysicalMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 0,
    roughness: 0.10,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 2.2,
  });

  // Soft warm amber corona canvas for glowing fog lamps
  const fogCoronaCanvas = document.createElement('canvas');
  fogCoronaCanvas.width = 64;
  fogCoronaCanvas.height = 64;
  const fCtx = fogCoronaCanvas.getContext('2d')!;
  const fGrad = fCtx.createRadialGradient(32, 32, 2, 32, 32, 32);
  fGrad.addColorStop(0, 'rgba(255,235,140,0.85)');
  fGrad.addColorStop(0.45, 'rgba(245,180,35,0.32)');
  fGrad.addColorStop(1, 'rgba(245,160,15,0)');
  fCtx.fillStyle = fGrad;
  fCtx.fillRect(0, 0, 64, 64);
  const fogHaloTex = new THREE.CanvasTexture(fogCoronaCanvas);
  fogHaloTex.colorSpace = THREE.SRGBColorSpace;
  const fogHaloMat = new THREE.MeshBasicMaterial({
    map: fogHaloTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const fogHalos: THREE.Mesh[] = [];

  // Deep domed chrome bullet housing for ФГ-119 round lamp
  const cupPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.036, 0.008),
    new THREE.Vector2(0.058, 0.028),
    new THREE.Vector2(0.067, 0.052),
    new THREE.Vector2(0.068, 0.064),
  ];
  const cupGeo = new THREE.LatheGeometry(cupPts, 28);
  cupGeo.rotateZ(Math.PI / 2); // Open rim faces -X (forward)
  const rimBezelGeo = new THREE.TorusGeometry(0.067, 0.005, 10, 28);
  rimBezelGeo.rotateY(Math.PI / 2);
  const fogLensGeo = new THREE.CylinderGeometry(0.063, 0.063, 0.012, 24);
  fogLensGeo.rotateZ(Math.PI / 2);
  const fogHaloGeo = new THREE.PlaneGeometry(0.22, 0.22);

  for (const zSign of [-1, 1]) {
    const fz = zSign * 0.278;

    // Chrome L-bracket bolted onto front bumper top flange
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.008, 0.032), chromeMat);
    foot.position.set(-2.062, 0.494, fz);
    rallyFogGroup.add(foot);
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.062, 0.020), chromeMat);
    stalk.position.set(-2.054, 0.525, fz);
    rallyFogGroup.add(stalk);
    const pivotBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.028, 6), trimMat);
    pivotBolt.rotation.x = Math.PI / 2;
    pivotBolt.position.set(-2.056, 0.512, fz);
    rallyFogGroup.add(pivotBolt);

    // Lamp body centered ahead of grille & cleanly framing front plate
    const lampCup = new THREE.Mesh(cupGeo, chromeMat);
    lampCup.position.set(-2.036, 0.562, fz);
    rallyFogGroup.add(lampCup);
    const lampBezel = new THREE.Mesh(rimBezelGeo, chromeMat);
    lampBezel.position.set(-2.100, 0.562, fz);
    rallyFogGroup.add(lampBezel);
    const lampLens = new THREE.Mesh(fogLensGeo, fogLensMat);
    lampLens.position.set(-2.096, 0.562, fz);
    rallyFogGroup.add(lampLens);

    const fHalo = new THREE.Mesh(fogHaloGeo, fogHaloMat);
    fHalo.rotation.y = -Math.PI / 2;
    fHalo.position.set(-2.108, 0.562, fz);
    fHalo.visible = false;
    rallyFogGroup.add(fHalo);
    fogHalos.push(fHalo);
  }

  rallyFogGroup.visible = false;
  carBodyGroup.add(rallyFogGroup);

  return {
    stockMudflapsGroup,
    rallyMudflapsGroup,
    roofRackGroup,
    rallyFogGroup,
    fogLensMat,
    fogHaloMat,
    fogHalos,
    dispose: () => {
      fogHaloTex.dispose();
    },
  };
}
