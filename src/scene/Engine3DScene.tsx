import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ENGINE_CONSTANTS } from '../sim/catalog';
import { calcCamPhaseTiming, clamp, pistonTravelMm } from '../sim/engineModel';
import {
  getGearbox3DProfile,
  getStrokeVisualColor,
  type EngineHotspotSection,
} from '../sim/gearbox3d';
import type { EngineConfig, SimSnapshot } from '../sim/types';
import { createAutomotiveEnvTexture } from './studioEnv';
import {
  createAlternatorAssembly,
  createCoolingFanGroup,
  createCutawayOilFilterGroup,
  createFinnedSumpGroup,
  createStarterMotorAssembly,
  createUzamAirCleanerGroup,
  createUzamHalfValveCoverGeometry,
  createUzamOilCapGroup,
} from './uzamEngineDetails';

import type { LiveCarTelemetry } from './IzhGarageScene';

export type { EngineHotspotSection };
export type Engine3DViewPreset = 'cutaway' | 'iso' | 'top' | 'front';

interface Engine3DSceneProps {
  engine: EngineConfig;
  compression: number;
  gearboxId?: string;
  snapRef: React.MutableRefObject<SimSnapshot>;
  liveRef?: React.MutableRefObject<LiveCarTelemetry>;
  manualCrankDeg?: number | null;
  explodeFrac?: number;
  cutawayOpen?: boolean;
  heightClass?: string;
  compact?: boolean;
  onSelectSection?: (section: EngineHotspotSection) => void;
}

function detectSoftwareWebgl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return false;
  }
}

const CYL_PHASES_DEG = [0, 180, 540, 360] as const; // True firing order 1-3-4-2 (#1 @ 0°, #3 @ 180°, #4 @ 360°, #2 @ 540°)
const CYL_SPACING_M = 0.098;
const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();

function computeValveLiftFrac(thetaCylDeg: number, centerDeg: number, durationDeg: number): number {
  const norm = ((thetaCylDeg % 720) + 720) % 720;
  let diff = Math.abs(norm - (((centerDeg % 720) + 720) % 720));
  if (diff > 360) diff = 720 - diff;
  const half = durationDeg * 0.5;
  if (diff >= half) return 0;
  return Math.cos((diff / half) * (Math.PI * 0.5));
}

function createHelixSpringGeometry(radius: number, height: number, turns: number): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = Math.round(turns * 14);
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, t * height, Math.sin(a) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, 0.0017, 8, false);
}

function createTeardropWebGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.018, -0.012);
  s.quadraticCurveTo(-0.024, 0.02, 0, 0.046);
  s.quadraticCurveTo(0.024, 0.02, 0.018, -0.012);
  s.quadraticCurveTo(0, -0.028, -0.018, -0.012);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.009,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 16,
  });
  g.center();
  g.rotateY(Math.PI / 2);
  return g;
}

function createCamLobeGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.011, 0);
  s.absarc(0, 0, 0.011, Math.PI, Math.PI * 2, false);
  s.quadraticCurveTo(0.011, 0.015, 0.003, 0.021);
  s.quadraticCurveTo(0, 0.023, -0.003, 0.021);
  s.quadraticCurveTo(-0.011, 0.015, -0.011, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.01,
    bevelEnabled: true,
    bevelThickness: 0.0012,
    bevelSize: 0.001,
    bevelSegments: 2,
    curveSegments: 18,
  });
  g.translate(0, 0, -0.005);
  g.rotateY(Math.PI / 2);
  return g;
}

function createIBeamRodGeometry(): THREE.ExtrudeGeometry {
  // Normalized from y = -0.5 (crankpin) to y = +0.5 (wrist pin)
  const s = new THREE.Shape();
  s.moveTo(-0.014, -0.5);
  s.lineTo(0.014, -0.5);
  s.lineTo(0.008, -0.36);
  s.lineTo(0.0055, 0.38);
  s.lineTo(0.009, 0.5);
  s.lineTo(-0.009, 0.5);
  s.lineTo(-0.0055, 0.38);
  s.lineTo(-0.008, -0.36);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.0022,
    bevelSize: 0.0016,
    bevelSegments: 2,
    curveSegments: 12,
  });
  g.translate(0, 0, -0.007);
  g.rotateY(Math.PI / 2);
  return g;
}

export const Engine3DScene: React.FC<Engine3DSceneProps> = React.memo(
  ({
    engine,
    compression,
    gearboxId,
    snapRef,
    liveRef,
    manualCrankDeg = null,
    explodeFrac = 0,
    cutawayOpen = true,
    heightClass = 'h-full min-h-[240px]',
    compact = false,
    onSelectSection,
  }) => {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [camPreset, setCamPreset] = useState<Engine3DViewPreset>('cutaway');
    const [localCutaway, setLocalCutaway] = useState<boolean>(cutawayOpen);
    const [showGearbox, setShowGearbox] = useState<boolean>(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [hoveredHotspot, setHoveredHotspot] = useState<{
      section: EngineHotspotSection;
      title: string;
    } | null>(null);
    const [hudReadout, setHudReadout] = useState({
      phase: 'ВПУСК',
      deg: 0,
      rpm: 0,
      dispCc: Math.round((Math.PI / 4) * engine.bore * engine.bore * engine.stroke * 4 / 1000),
      indTag: engine.induction === 'itb' ? 'ITB' : engine.induction === 'injector' ? 'ИНЖ' : engine.tuning.twinCarb ? '2×WEBER' : 'КАРБ',
    });

    useEffect(() => {
      setLocalCutaway(cutawayOpen);
    }, [cutawayOpen]);

    useEffect(() => {
      if (!isFullscreen) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setIsFullscreen(false);
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [isFullscreen]);

    const onSelectSectionRef = useRef(onSelectSection);
    onSelectSectionRef.current = onSelectSection;

    const propsRef = useRef({
      engine,
      compression,
      gearboxId,
      manualCrankDeg,
      explodeFrac,
      cutawayOpen: localCutaway,
      showGearbox,
      camPreset,
    });
    propsRef.current = {
      engine,
      compression,
      gearboxId,
      manualCrankDeg,
      explodeFrac,
      cutawayOpen: localCutaway,
      showGearbox,
      camPreset,
    };

    const apiRef = useRef<{
      setView: (v: Engine3DViewPreset, withGb?: boolean) => void;
    } | null>(null);

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareWebgl();
      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: isSoftwareGl ? 'low-power' : 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.24;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      if (!isSoftwareGl) renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      renderer.domElement.style.display = 'block';
      renderer.domElement.style.position = 'absolute';
      renderer.domElement.style.inset = '0';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x161a1e);
      scene.fog = new THREE.Fog(0x161a1e, 1.8, 5.2);

      const envTex = createAutomotiveEnvTexture(renderer, 'engine');
      scene.environment = envTex;

      const camera = new THREE.PerspectiveCamera(36, 1.5, 0.05, 20);
      camera.position.set(-0.34, 0.24, 0.94);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(-0.01, 0.09, 0);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.08;
      controls.minDistance = 0.36;
      controls.maxDistance = 1.95;
      controls.maxPolarAngle = Math.PI * 0.65;
      controls.update();

      // Studio 3-point lighting + front low fill so cutaway, fan, sump fins & aluminum dome pop cleanly
      const hemi = new THREE.HemisphereLight(0xdcebfa, 0x35302a, 1.4);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.45);
      keyLight.position.set(0.9, 1.4, 1.1);
      if (!isSoftwareGl) {
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.bias = -0.0005;
        keyLight.shadow.camera.left = -0.6;
        keyLight.shadow.camera.right = 0.6;
        keyLight.shadow.camera.top = 0.6;
        keyLight.shadow.camera.bottom = -0.6;
      }
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x9bc4f0, 1.25);
      rimLight.position.set(-1.1, 0.6, -0.9);
      scene.add(rimLight);

      const frontFill = new THREE.DirectionalLight(0xeef4fc, 0.85);
      frontFill.position.set(-0.6, 0.2, 1.1);
      scene.add(frontFill);

      // Pedestal stand & reflective dark exhibition floor
      const standMat = new THREE.MeshStandardMaterial({
        color: 0x262b30,
        roughness: 0.62,
        metalness: 0.45,
      });
      const floorMesh = new THREE.Mesh(
        new THREE.CircleGeometry(1.6, 48),
        new THREE.MeshStandardMaterial({
          color: 0x1c2026,
          roughness: 0.45,
          metalness: 0.18,
          envMapIntensity: 0.85,
        })
      );
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.y = -0.25;
      floorMesh.receiveShadow = !isSoftwareGl;
      scene.add(floorMesh);

      const engineStandGroup = new THREE.Group();
      const basePlate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.018, 0.36), standMat);
      basePlate.position.y = -0.24;
      engineStandGroup.add(basePlate);
      for (const sx of [-0.21, 0.21]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.14, 16), standMat);
        leg.position.set(sx, -0.17, 0);
        engineStandGroup.add(leg);
      }
      scene.add(engineStandGroup);

      // Shared high-reflection PBR metallic materials
      const aluBlockMat = new THREE.MeshStandardMaterial({
        color: 0xbcc4ca,
        metalness: 0.82,
        roughness: 0.26,
        envMapIntensity: 1.55,
      });
      const cutFaceMat = new THREE.MeshStandardMaterial({
        color: 0xc1272d,
        metalness: 0.2,
        roughness: 0.48,
      });
      const steelCrankMat = new THREE.MeshStandardMaterial({
        color: 0x5c646e,
        metalness: 0.9,
        roughness: 0.22,
        envMapIntensity: 1.75,
      });
      const polishedJournalMat = new THREE.MeshStandardMaterial({
        color: 0xeef4fa,
        metalness: 1.0,
        roughness: 0.06,
        envMapIntensity: 2.1,
      });
      const pistonAluMat = new THREE.MeshStandardMaterial({
        color: 0xdce2e8,
        metalness: 0.88,
        roughness: 0.18,
        envMapIntensity: 1.65,
      });
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0x1e2226,
        metalness: 0.78,
        roughness: 0.35,
      });
      const bronzeMat = new THREE.MeshStandardMaterial({
        color: 0xd8a248,
        metalness: 0.9,
        roughness: 0.22,
        envMapIntensity: 1.85,
      });
      const valveCoverMat = new THREE.MeshPhysicalMaterial({
        color: 0xd4dce2,
        metalness: 0.78,
        roughness: 0.24,
        clearcoat: 0.55,
        clearcoatRoughness: 0.16,
        envMapIntensity: 1.85,
      });
      const sumpMat = new THREE.MeshStandardMaterial({
        color: 0x2a3948,
        metalness: 0.58,
        roughness: 0.4,
        envMapIntensity: 1.35,
      });
      const sleeveGlassMat = new THREE.MeshPhysicalMaterial({
        color: 0x8db6cc,
        transparent: true,
        opacity: isSoftwareGl ? 0.24 : 0.22,
        roughness: 0.08,
        metalness: 0.12,
        clearcoat: 1.0,
        depthWrite: false,
      });
      const intakeCastMat = new THREE.MeshStandardMaterial({
        color: 0xa0a8af,
        metalness: 0.72,
        roughness: 0.36,
        envMapIntensity: 1.35,
      });
      const exhaustCastMat = new THREE.MeshStandardMaterial({
        color: 0x62473b,
        emissive: 0x5a1204,
        emissiveIntensity: 0,
        metalness: 0.6,
        roughness: 0.58,
      });
      const htLeadMat = new THREE.MeshStandardMaterial({
        color: 0xb92b27,
        roughness: 0.42,
        metalness: 0.1,
      });
      const yellowFanMat = new THREE.MeshStandardMaterial({
        color: 0xdca428,
        roughness: 0.42,
        metalness: 0.06,
      });
      const airCleanerMat = new THREE.MeshPhysicalMaterial({
        color: 0x464c54,
        roughness: 0.4,
        metalness: 0.48,
        clearcoat: 0.4,
      });
      const filterElementMat = new THREE.MeshStandardMaterial({
        color: 0xd97724,
        roughness: 0.72,
        metalness: 0.04,
      });
      const filterHousingMat = new THREE.MeshStandardMaterial({
        color: 0x693924,
        metalness: 0.45,
        roughness: 0.48,
      });
      const distCapMat = new THREE.MeshStandardMaterial({
        color: 0x733222,
        roughness: 0.36,
        metalness: 0.08,
      });
      const hoseMat = new THREE.MeshStandardMaterial({
        color: 0x1a1c20,
        roughness: 0.85,
        metalness: 0.05,
      });
      const fuelRailCrimsonMat = new THREE.MeshStandardMaterial({
        color: 0xb91c1c,
        metalness: 0.78,
        roughness: 0.25,
        envMapIntensity: 1.5,
      });
      const elecBlueMat = new THREE.MeshStandardMaterial({
        color: 0x1d5c8f,
        metalness: 0.55,
        roughness: 0.35,
      });
      const headerHeatMat = new THREE.MeshStandardMaterial({
        color: 0x9b7a52,
        emissive: 0x5a1204,
        emissiveIntensity: 0,
        metalness: 0.82,
        roughness: 0.3,
        envMapIntensity: 1.6,
      });

      const engineRoot = new THREE.Group();
      scene.add(engineRoot);

      // 1. Sculpted Finned Cast-Aluminum Oil Pan Sump + Internal Oil Pickup Strainer (explodes downward)
      const sumpGroup = createFinnedSumpGroup(sumpMat, bronzeMat, true, 8);
      engineRoot.add(sumpGroup);

      // Oil dipstick tube & yellow ring loop on intake lower crankcase side (-Z)
      const dipTubeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.08, -0.04, -0.075),
        new THREE.Vector3(-0.06, 0.05, -0.105),
        new THREE.Vector3(-0.03, 0.16, -0.118),
      ]);
      engineRoot.add(new THREE.Mesh(new THREE.TubeGeometry(dipTubeCurve, 12, 0.003, 8, false), polishedJournalMat));
      const dipLoop = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0025, 8, 16), yellowFanMat);
      dipLoop.position.set(-0.03, 0.172, -0.118);
      engineRoot.add(dipLoop);

      // 2. Engine Block & Wet Cylinder Sleeves (authentic 20° UZAM-412 slant!)
      const cantGroup = new THREE.Group();
      cantGroup.rotation.x = THREE.MathUtils.degToRad(20);
      engineRoot.add(cantGroup);

      const blockGroup = new THREE.Group();
      cantGroup.add(blockGroup);

      const blockBackWall = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.19, 0.022), aluBlockMat);
      blockBackWall.position.set(0, 0.085, -0.068);
      blockGroup.add(blockBackWall);

      // External cast block stiffening ribs & lower crankcase skirt rails
      for (const ribY of [0.025, 0.095, 0.155]) {
        const ribBar = new THREE.Mesh(new THREE.BoxGeometry(0.405, 0.009, 0.01), aluBlockMat);
        ribBar.position.set(0, ribY, -0.081);
        blockGroup.add(ribBar);
      }
      const rearSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.435, 0.032, 0.024), aluBlockMat);
      rearSkirt.position.set(0, -0.005, -0.074);
      blockGroup.add(rearSkirt);

      const frontBulkhead = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.19, 0.155), aluBlockMat);
      frontBulkhead.position.set(-0.205, 0.085, 0);
      blockGroup.add(frontBulkhead);
      const rearBulkhead = frontBulkhead.clone();
      rearBulkhead.position.x = 0.205;
      blockGroup.add(rearBulkhead);

      // Cast-aluminum rear flywheel bellhousing flange ring
      const bellFlange = new THREE.Mesh(
        new THREE.CylinderGeometry(0.132, 0.145, 0.024, 32, 1, true, Math.PI * 0.4, Math.PI * 1.2),
        aluBlockMat
      );
      bellFlange.rotation.z = Math.PI / 2;
      bellFlange.position.set(0.228, 0.005, 0);
      blockGroup.add(bellFlange);

      const blockFrontWall = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.185, 0.018), aluBlockMat);
      blockFrontWall.position.set(0, 0.085, 0.072);
      blockGroup.add(blockFrontWall);

      const cutTop = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.006, 0.012), cutFaceMat);
      cutTop.position.set(0, 0.178, 0.056);
      blockGroup.add(cutTop);
      const cutBot = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.006, 0.012), cutFaceMat);
      cutBot.position.set(0, -0.008, 0.056);
      blockGroup.add(cutBot);

      // High-poly 36-seg cylinder sleeves + brass water jacket seal rings
      const sleeveMeshes: THREE.Mesh[] = [];
      const sealRimMeshes: THREE.Mesh[] = [];
      const sleeveGeo = new THREE.CylinderGeometry(0.043, 0.043, 0.145, 36, 1, true);
      const sealRingGeo = new THREE.TorusGeometry(0.044, 0.0018, 8, 36);
      sealRingGeo.rotateX(Math.PI / 2);
      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;
        const sleeve = new THREE.Mesh(sleeveGeo, sleeveGlassMat);
        sleeve.position.set(cx, 0.105, 0);
        blockGroup.add(sleeve);
        sleeveMeshes.push(sleeve);
        const topRim = new THREE.Mesh(sealRingGeo, cutFaceMat);
        topRim.position.set(cx, 0.176, 0);
        blockGroup.add(topRim);
        sealRimMeshes.push(topRim);
      }

      // Cutaway brown finned oil filter housing tucked against lower front-exhaust crankcase boss (+Z)
      const oilFilter = createCutawayOilFilterGroup(filterHousingMat, filterElementMat, aluBlockMat, 0.72);
      oilFilter.position.set(-0.172, 0.022, 0.072);
      oilFilter.rotation.set(0.28, 0.1, 0.28);
      blockGroup.add(oilFilter);

      // Starter motor & piggyback solenoid bolted on rear-intake side (-Z)
      const starterMotor = createStarterMotorAssembly(steelCrankMat, aluBlockMat, bronzeMat, 0.9);
      starterMotor.position.set(0.125, 0.042, -0.125);
      blockGroup.add(starterMotor);

      // 3. Forged Crankshaft + 48-Tooth Flywheel + V-Groove Harmonic Pulley + Timing Chain
      const crankGroup = new THREE.Group();
      cantGroup.add(crankGroup);

      const mainShaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, 0.49, 28),
        polishedJournalMat
      );
      mainShaft.rotation.z = Math.PI / 2;
      crankGroup.add(mainShaft);

      // Flywheel + 48 starter gear teeth via InstancedMesh + lightened billet slots at rear (+X)
      const flywheelGroup = new THREE.Group();
      flywheelGroup.position.set(0.245, 0, 0);
      const flywheelDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.116, 0.116, 0.022, 48),
        steelCrankMat
      );
      flywheelDisc.rotation.z = Math.PI / 2;
      flywheelGroup.add(flywheelDisc);

      const flywheelSlotsGroup = new THREE.Group();
      const fwHoleGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.017, 14);
      fwHoleGeo.rotateZ(Math.PI / 2);
      for (let h = 0; h < 6; h += 1) {
        const ha = (h * Math.PI * 2) / 6;
        const hole = new THREE.Mesh(fwHoleGeo, ringMat);
        hole.position.set(0, Math.cos(ha) * 0.072, Math.sin(ha) * 0.072);
        flywheelSlotsGroup.add(hole);
      }
      flywheelSlotsGroup.visible = false;
      flywheelGroup.add(flywheelSlotsGroup);

      const ringGear = new THREE.Mesh(
        new THREE.TorusGeometry(0.116, 0.0045, 10, 48),
        bronzeMat
      );
      ringGear.rotation.y = Math.PI / 2;
      flywheelGroup.add(ringGear);

      const toothGeo = new THREE.BoxGeometry(0.01, 0.005, 0.0045);
      const teethMesh = new THREE.InstancedMesh(toothGeo, bronzeMat, 48);
      const _dummy = new THREE.Object3D();
      for (let t = 0; t < 48; t += 1) {
        const ang = (t * Math.PI * 2) / 48;
        _dummy.position.set(0, Math.cos(ang) * 0.121, Math.sin(ang) * 0.121);
        _dummy.rotation.set(ang, 0, 0);
        _dummy.updateMatrix();
        teethMesh.setMatrixAt(t, _dummy.matrix);
      }
      flywheelGroup.add(teethMesh);
      crankGroup.add(flywheelGroup);

      // Front V-groove crank pulley (48-seg LatheGeometry) + timing sprocket
      const pulleyPts = [
        new THREE.Vector2(0.012, -0.012),
        new THREE.Vector2(0.044, -0.012),
        new THREE.Vector2(0.044, -0.006),
        new THREE.Vector2(0.035, 0.0),
        new THREE.Vector2(0.044, 0.006),
        new THREE.Vector2(0.044, 0.012),
        new THREE.Vector2(0.012, 0.012),
      ];
      const pulleyGeo = new THREE.LatheGeometry(pulleyPts, 48);
      pulleyGeo.rotateZ(Math.PI / 2);
      const crankPulley = new THREE.Mesh(pulleyGeo, steelCrankMat);
      crankPulley.position.set(-0.246, 0, 0);
      crankGroup.add(crankPulley);

      const crankSprocket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.011, 24),
        bronzeMat
      );
      crankSprocket.rotation.z = Math.PI / 2;
      crankSprocket.position.set(-0.218, 0, 0);
      crankGroup.add(crankSprocket);

      // Closed Timing Chain looping smoothly between crank sprocket (y=0) and cam sprocket (y=0.268)
      const chainCurve = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(-0.218, -0.018, 0.014),
          new THREE.Vector3(-0.218, 0.08, 0.025),
          new THREE.Vector3(-0.218, 0.258, 0.03),
          new THREE.Vector3(-0.218, 0.296, 0),
          new THREE.Vector3(-0.218, 0.258, -0.03),
          new THREE.Vector3(-0.218, 0.08, -0.025),
          new THREE.Vector3(-0.218, -0.018, -0.014),
        ],
        true
      );
      const timingChain = new THREE.Mesh(
        new THREE.TubeGeometry(chainCurve, 44, 0.0038, 8, true),
        polishedJournalMat
      );
      cantGroup.add(timingChain);

      // Aluminum Water Pump Housing + Iconic Soviet 6-Blade Yellow Cooling Fan + Alternator + Triangular V-Belt
      const waterPumpBody = new THREE.Mesh(
        new THREE.CylinderGeometry(0.034, 0.04, 0.044, 20),
        aluBlockMat
      );
      waterPumpBody.rotation.z = Math.PI / 2;
      waterPumpBody.position.set(-0.23, 0.118, 0);
      blockGroup.add(waterPumpBody);

      const fanGroup = createCoolingFanGroup(6, 0.09, yellowFanMat, steelCrankMat);
      fanGroup.position.set(-0.266, 0.118, 0);
      cantGroup.add(fanGroup);

      // Optional electric fan shroud ring (shown at coolingLevel >= 2)
      const elecFanShroud = new THREE.Group();
      const shroudRing = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.005, 10, 32), elecBlueMat);
      shroudRing.rotation.y = Math.PI / 2;
      elecFanShroud.add(shroudRing);
      for (const ang of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
        const stay = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.024), elecBlueMat);
        stay.position.set(0.012, Math.cos(ang) * 0.098, Math.sin(ang) * 0.098);
        stay.rotation.x = ang;
        elecFanShroud.add(stay);
      }
      elecFanShroud.position.set(-0.266, 0.118, 0);
      elecFanShroud.visible = false;
      cantGroup.add(elecFanShroud);

      const alternator = createAlternatorAssembly(aluBlockMat, steelCrankMat, bronzeMat, 0.92);
      alternator.position.set(-0.184, 0.118, -0.138);
      blockGroup.add(alternator);
      const altBracket = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.095), steelCrankMat);
      altBracket.position.set(-0.212, 0.118, -0.072);
      blockGroup.add(altBracket);

      // Authentic 3-pulley triangular V-belt (Crank Pulley -> Water Pump -> Alternator on -Z intake side -> Crank Pulley)
      const beltCurve = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(-0.247, -0.038, 0.014),
          new THREE.Vector3(-0.247, 0.06, 0.028),
          new THREE.Vector3(-0.247, 0.148, 0),
          new THREE.Vector3(-0.247, 0.138, -0.148),
          new THREE.Vector3(-0.247, 0.098, -0.156),
          new THREE.Vector3(-0.247, -0.036, -0.018),
        ],
        true
      );
      cantGroup.add(new THREE.Mesh(new THREE.TubeGeometry(beltCurve, 40, 0.0044, 8, true), ringMat));

      // Sculpted teardrop counterweight webs + polished crankpins
      const webGeo = createTeardropWebGeometry();
      const pinGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.034, 24);
      pinGeo.rotateZ(Math.PI / 2);
      const crankPins: { mesh: THREE.Mesh; dir: number }[] = [];

      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;
        const dir = c === 0 || c === 3 ? 1 : -1;
        for (const wx of [-0.019, 0.019]) {
          const web = new THREE.Mesh(webGeo, steelCrankMat);
          web.position.set(cx + wx, dir * 0.014, 0);
          if (dir < 0) web.rotation.x = Math.PI;
          crankGroup.add(web);
        }
        const pin = new THREE.Mesh(pinGeo, polishedJournalMat);
        pin.position.set(cx, dir * 0.035, 0);
        crankGroup.add(pin);
        crankPins.push({ mesh: pin, dir });
      }

      // 4. High-Poly Pistons + Forged I-Beam Conrods + Combustion Glow Cones
      interface CylVisual {
        pistonGroup: THREE.Group;
        pBody: THREE.Mesh;
        crownDish: THREE.Mesh;
        rodMesh: THREE.Mesh;
        flameMesh: THREE.Mesh;
        flameMat: THREE.MeshBasicMaterial;
      }
      const cylVisuals: CylVisual[] = [];
      const pistonGeo = new THREE.CylinderGeometry(0.039, 0.039, 0.042, 36);
      const ringTorusGeo = new THREE.TorusGeometry(0.0396, 0.0018, 10, 36);
      ringTorusGeo.rotateX(Math.PI / 2);
      const rodGeo = createIBeamRodGeometry();

      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;

        // Center pistonGroup at wrist-pin center (y = 0) so conrod small-end never drifts
        const pistonGroup = new THREE.Group();
        pistonGroup.position.set(cx, 0.14, 0);
        const pBody = new THREE.Mesh(pistonGeo, pistonAluMat);
        pBody.position.y = -0.005;
        pistonGroup.add(pBody);

        // Valve relief dish / forged billet crown pocket (y = +0.015 -> below cylinder head deck at TDC)
        const crownDish = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.025, 0.004, 28), steelCrankMat);
        crownDish.position.y = 0.015;
        pistonGroup.add(crownDish);

        for (const [ri, ry] of [0.011, 0.005, -0.001].entries()) {
          const ring = new THREE.Mesh(ringTorusGeo, ri === 0 ? polishedJournalMat : ringMat);
          ring.position.y = ry;
          pistonGroup.add(ring);
        }
        const pinBoss = new THREE.Mesh(
          new THREE.CylinderGeometry(0.0095, 0.0095, 0.072, 20),
          polishedJournalMat
        );
        pinBoss.rotation.z = Math.PI / 2;
        pinBoss.position.y = 0;
        pistonGroup.add(pinBoss);
        cantGroup.add(pistonGroup);

        const rodMesh = new THREE.Mesh(rodGeo, steelCrankMat);
        cantGroup.add(rodMesh);

        const flameMat = new THREE.MeshBasicMaterial({
          color: 0xff7b1c,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        const flameMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.036, 0.038, 0.028, 24),
          flameMat
        );
        flameMesh.position.set(cx, 0.184, 0);
        cantGroup.add(flameMesh);

        cylVisuals.push({ pistonGroup, pBody, crownDish, rodMesh, flameMesh, flameMat });
      }

      // 5. Cylinder Head Group (open V-valve gallery in cutaway + OHC Camshaft + Twin Rocker Shafts + 52° Hemi V-Valves)
      const headGroup = new THREE.Group();
      cantGroup.add(headGroup);

      // Rear head wall sits behind the intake valve bank (-Z) so BOTH intake and exhaust V-valves are clearly visible in cutaway
      const headRearHalf = new THREE.Mesh(new THREE.BoxGeometry(0.435, 0.072, 0.036), aluBlockMat);
      headRearHalf.position.set(0, 0.224, -0.068);
      headGroup.add(headRearHalf);

      const headDeckRailRear = new THREE.Mesh(new THREE.BoxGeometry(0.435, 0.012, 0.046), aluBlockMat);
      headDeckRailRear.position.set(0, 0.188, -0.058);
      headGroup.add(headDeckRailRear);

      const headFrontWall = new THREE.Mesh(new THREE.BoxGeometry(0.435, 0.072, 0.078), aluBlockMat);
      headFrontWall.position.set(0, 0.224, 0.032);
      headGroup.add(headFrontWall);

      const headCutRimBottom = new THREE.Mesh(new THREE.BoxGeometry(0.436, 0.006, 0.008), cutFaceMat);
      headCutRimBottom.position.set(0, 0.188, -0.048);
      headGroup.add(headCutRimBottom);
      const headCutRimTop = new THREE.Mesh(new THREE.BoxGeometry(0.436, 0.006, 0.008), cutFaceMat);
      headCutRimTop.position.set(0, 0.26, -0.048);
      headGroup.add(headCutRimTop);

      // Overhead Camshaft spinning at 0.5x crank speed + twin rocker shafts + teardrop cam lobes
      const camGroup = new THREE.Group();
      camGroup.position.set(0, 0.272, 0);
      headGroup.add(camGroup);

      const camShaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.01, 0.01, 0.45, 24),
        polishedJournalMat
      );
      camShaft.rotation.z = Math.PI / 2;
      camGroup.add(camShaft);

      // Twin UZAM rocker shafts bracketing the central OHC camshaft
      const rockerShaftGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.42, 14);
      rockerShaftGeo.rotateZ(Math.PI / 2);
      for (const rz of [-0.022, 0.022]) {
        const rShaft = new THREE.Mesh(rockerShaftGeo, steelCrankMat);
        rShaft.position.set(0, 0.258, rz);
        headGroup.add(rShaft);
      }

      const camSprocket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.012, 32),
        bronzeMat
      );
      camSprocket.rotation.z = Math.PI / 2;
      camSprocket.position.x = -0.218;
      camGroup.add(camSprocket);

      const lobeGeo = createCamLobeGeometry();
      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;
        const inPeakWorldCamRad = ((468 - CYL_PHASES_DEG[c]) * Math.PI) / 360;
        const exPeakWorldCamRad = ((252 - CYL_PHASES_DEG[c]) * Math.PI) / 360;
        const lobeIn = new THREE.Mesh(lobeGeo, polishedJournalMat);
        lobeIn.position.set(cx - 0.014, 0, 0);
        lobeIn.rotation.x = Math.PI - inPeakWorldCamRad;
        camGroup.add(lobeIn);

        const lobeEx = new THREE.Mesh(lobeGeo, polishedJournalMat);
        lobeEx.position.set(cx + 0.014, 0, 0);
        lobeEx.rotation.x = Math.PI - exPeakWorldCamRad;
        camGroup.add(lobeEx);
      }

      // Inclined 52° Hemi V-Valves (±0.46 rad), Head-Seated Helical Springs, Splayed Rocker Arms & Spark Plugs
      const VALVE_TILT_RAD = 0.46;
      const VALVE_SEAT_Y = 0.194;
      const VALVE_SEAT_Z = 0.015;
      const SPRING_OFFSET = 0.014;
      const SPRING_HEIGHT = 0.031;

      interface ValveVisual {
        inValve: THREE.Group;
        inDisc: THREE.Mesh;
        exValve: THREE.Group;
        inSpring: THREE.Mesh;
        exSpring: THREE.Mesh;
        inRocker: THREE.Group;
        exRocker: THREE.Group;
        sparkMat: THREE.MeshBasicMaterial;
      }
      const valveVisuals: ValveVisual[] = [];
      const valveStemGeo = new THREE.CylinderGeometry(0.0026, 0.0026, 0.052, 14);
      const inDiscGeo = new THREE.CylinderGeometry(0.0135, 0.0155, 0.0045, 24);
      const exDiscGeo = new THREE.CylinderGeometry(0.0115, 0.0135, 0.0045, 24);
      const helixSpringGeo = createHelixSpringGeometry(0.0092, SPRING_HEIGHT, 4.5);
      const retainerGeo = new THREE.CylinderGeometry(0.0105, 0.0085, 0.004, 18);
      const rockerArmGeo = new THREE.BoxGeometry(0.0075, 0.0065, 0.038);

      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;

        const makeValve = (zDir: number, mat: THREE.Material, discGeo: THREE.CylinderGeometry, springMat: THREE.Material) => {
          const g = new THREE.Group();
          g.position.set(cx, VALVE_SEAT_Y, zDir * VALVE_SEAT_Z);
          g.rotation.x = zDir * VALVE_TILT_RAD;
          const stem = new THREE.Mesh(valveStemGeo, mat);
          stem.position.y = 0.025;
          g.add(stem);
          const disc = new THREE.Mesh(discGeo, mat);
          disc.position.y = 0;
          g.add(disc);
          const retainer = new THREE.Mesh(retainerGeo, steelCrankMat);
          retainer.position.y = SPRING_OFFSET + SPRING_HEIGHT;
          g.add(retainer);
          headGroup.add(g);

          // Spring sits FIXED on the cylinder head ledge at +SPRING_OFFSET along stem axis, extending upward to retainer
          const spring = new THREE.Mesh(helixSpringGeo, springMat);
          spring.position.set(
            cx,
            VALVE_SEAT_Y + SPRING_OFFSET * Math.cos(VALVE_TILT_RAD),
            zDir * (VALVE_SEAT_Z + SPRING_OFFSET * Math.sin(VALVE_TILT_RAD))
          );
          spring.rotation.x = zDir * VALVE_TILT_RAD;
          headGroup.add(spring);

          // Rocker arm pivoted on twin rocker shaft, reaching from central cam to splayed valve tip
          const rocker = new THREE.Group();
          rocker.position.set(cx, 0.258, zDir * 0.022);
          const arm = new THREE.Mesh(rockerArmGeo, steelCrankMat);
          arm.position.set(0, -0.002, zDir * -0.002);
          arm.rotation.x = zDir * -0.42;
          rocker.add(arm);
          headGroup.add(rocker);

          return { g, disc, spring, rocker };
        };

        const inV = makeValve(-1, polishedJournalMat, inDiscGeo, yellowFanMat);
        const exV = makeValve(1, aluBlockMat, exDiscGeo, bronzeMat);

        const sparkInsulator = new THREE.Mesh(
          new THREE.CylinderGeometry(0.005, 0.0055, 0.036, 16),
          new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.25 })
        );
        sparkInsulator.position.set(cx, 0.215, 0.048);
        sparkInsulator.rotation.x = 0.72;
        headGroup.add(sparkInsulator);

        const sparkHex = new THREE.Mesh(
          new THREE.CylinderGeometry(0.0075, 0.0075, 0.01, 6),
          polishedJournalMat
        );
        sparkHex.position.set(cx, 0.204, 0.039);
        sparkHex.rotation.x = 0.72;
        headGroup.add(sparkHex);

        // Curved HT spark plug lead arcing up to distributor
        const wireCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cx, 0.228, 0.06),
          new THREE.Vector3(cx * 0.78, 0.272, 0.082),
          new THREE.Vector3(-0.205, 0.155, 0.09),
        ]);
        headGroup.add(new THREE.Mesh(new THREE.TubeGeometry(wireCurve, 14, 0.0026, 8, false), htLeadMat));

        const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0 });
        const sparkGlow = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 12), sparkMat);
        sparkGlow.position.set(cx, 0.195, 0.028);
        headGroup.add(sparkGlow);

        valveVisuals.push({
          inValve: inV.g,
          inDisc: inV.disc,
          exValve: exV.g,
          inSpring: inV.spring,
          exSpring: exV.spring,
          inRocker: inV.rocker,
          exRocker: exV.rocker,
          sparkMat,
        });
      }

      // Cutaway Bakelite Distributor + Rotating 0.5x Brass Rotor + 4 Brass Terminals + Vacuum Pod
      const distGroup = new THREE.Group();
      distGroup.position.set(-0.205, 0.145, 0.09);
      distGroup.rotation.x = 0.32;
      cantGroup.add(distGroup);

      const distStalk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.012, 0.032, 20),
        aluBlockMat
      );
      distStalk.position.y = -0.018;
      distGroup.add(distStalk);

      const distBreakerPlate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.018, 0.004, 20),
        bronzeMat
      );
      distBreakerPlate.position.y = -0.001;
      distGroup.add(distBreakerPlate);

      const distRotorGroup = new THREE.Group();
      distRotorGroup.position.y = 0.007;
      const rotorHub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0055, 0.0055, 0.012, 14),
        ringMat
      );
      distRotorGroup.add(rotorHub);
      const rotorBlade = new THREE.Mesh(
        new THREE.BoxGeometry(0.004, 0.0032, 0.017),
        bronzeMat
      );
      rotorBlade.position.set(0, 0.004, 0.0065);
      distRotorGroup.add(rotorBlade);
      distGroup.add(distRotorGroup);

      const distCapShell = new THREE.Mesh(
        new THREE.CylinderGeometry(0.021, 0.022, 0.03, 24),
        distCapMat
      );
      distCapShell.position.y = 0.016;
      distGroup.add(distCapShell);

      const distCapRim = new THREE.Mesh(
        new THREE.TorusGeometry(0.0215, 0.0016, 8, 24),
        cutFaceMat
      );
      distCapRim.rotation.x = Math.PI / 2;
      distCapRim.position.y = 0.002;
      distGroup.add(distCapRim);

      const postGeo = new THREE.CylinderGeometry(0.0023, 0.0023, 0.014, 8);
      for (let i = 0; i < 4; i += 1) {
        const a = (i * Math.PI) / 2;
        const post = new THREE.Mesh(postGeo, bronzeMat);
        post.position.set(Math.cos(a) * 0.014, 0.023, Math.sin(a) * 0.014);
        distGroup.add(post);
      }
      const centerPost = new THREE.Mesh(postGeo, bronzeMat);
      centerPost.position.set(0, 0.026, 0);
      distGroup.add(centerPost);

      const vacuumPod = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.011, 16), bronzeMat);
      vacuumPod.rotation.z = Math.PI / 2;
      vacuumPod.position.set(-0.182, 0.138, 0.102);
      cantGroup.add(vacuumPod);

      const fuelPumpBody = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.028, 16), aluBlockMat);
      fuelPumpBody.position.set(-0.075, 0.215, -0.095);
      headGroup.add(fuelPumpBody);

      // Aluminum Thermostat Housing + Copper Upgraded Cap + Upper Coolant Bypass Hose
      const thermoHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.044, 16), aluBlockMat);
      thermoHousing.position.set(-0.205, 0.212, -0.035);
      headGroup.add(thermoHousing);
      const copperRadiatorCap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.008, 16), bronzeMat);
      copperRadiatorCap.position.set(-0.205, 0.237, -0.035);
      copperRadiatorCap.visible = false;
      headGroup.add(copperRadiatorCap);
      const bypassCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.205, 0.228, -0.035),
        new THREE.Vector3(-0.225, 0.205, -0.085),
        new THREE.Vector3(-0.215, 0.135, -0.08),
      ]);
      headGroup.add(new THREE.Mesh(new THREE.TubeGeometry(bypassCurve, 14, 0.0085, 10, false), hoseMat));

      // 6. Sculpted Arched Cast-Aluminum Valve Cover (authentic rounded Moskvitch dome + 8-lobed oil cap)
      const valveCoverGroup = new THREE.Group();
      cantGroup.add(valveCoverGroup);
      const vcRearGeo = createUzamHalfValveCoverGeometry(0.43, 'back', 1.0);
      const vcRearHalf = new THREE.Mesh(vcRearGeo, valveCoverMat);
      vcRearHalf.position.set(0, 0.27, 0);
      valveCoverGroup.add(vcRearHalf);

      const vcFrontGeo = createUzamHalfValveCoverGeometry(0.43, 'front', 1.0);
      const vcFrontWall = new THREE.Mesh(vcFrontGeo, valveCoverMat);
      vcFrontWall.position.set(0, 0.27, 0);
      valveCoverGroup.add(vcFrontWall);

      const vcRibs: THREE.Mesh[] = [];
      for (const rz of [-0.034, -0.016]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.004, 0.006), polishedJournalMat);
        rib.position.set(0, 0.326, rz);
        valveCoverGroup.add(rib);
        vcRibs.push(rib);
      }
      const vcCutRim = new THREE.Mesh(new THREE.BoxGeometry(0.431, 0.006, 0.006), cutFaceMat);
      vcCutRim.position.set(0, 0.272, 0);
      valveCoverGroup.add(vcCutRim);

      const oilCap = createUzamOilCapGroup(valveCoverMat, aluBlockMat, 0.92);
      oilCap.position.set(-0.135, 0.328, -0.022);
      valveCoverGroup.add(oilCap);

      // 7. Four Dynamic Induction Assemblies (-Z side):
      //    (a) Single Carb + "кастрюля", (b) Twin Horizontal Weber/Dellorto + 4 Trumpets,
      //    (c) 4-Throttle ITB + Crimson Fuel Rail + Trumpets, (d) Injector Plenum Receiver + Cone Filter
      const intakeGroup = new THREE.Group();
      cantGroup.add(intakeGroup);

      // (a) Single Carburetor Assembly
      const indSingleGroup = new THREE.Group();
      intakeGroup.add(indSingleGroup);
      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;
        const rCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cx, 0.222, -0.082),
          new THREE.Vector3(cx * 0.9, 0.222, -0.125),
          new THREE.Vector3(cx * 0.72, 0.224, -0.155),
        ]);
        indSingleGroup.add(new THREE.Mesh(new THREE.TubeGeometry(rCurve, 16, 0.015, 16, false), intakeCastMat));
      }
      const plenum = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.36, 20), intakeCastMat);
      plenum.rotation.z = Math.PI / 2;
      plenum.position.set(0, 0.224, -0.155);
      indSingleGroup.add(plenum);

      const carbPts = [
        new THREE.Vector2(0.026, -0.034),
        new THREE.Vector2(0.028, -0.015),
        new THREE.Vector2(0.022, 0.0),
        new THREE.Vector2(0.026, 0.018),
        new THREE.Vector2(0.031, 0.034),
        new THREE.Vector2(0.024, 0.034),
      ];
      const carbBody = new THREE.Mesh(new THREE.LatheGeometry(carbPts, 36), bronzeMat);
      carbBody.position.set(0, 0.268, -0.155);
      indSingleGroup.add(carbBody);

      const floatBowl = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.044, 0.028), bronzeMat);
      floatBowl.position.set(0.03, 0.262, -0.155);
      indSingleGroup.add(floatBowl);

      const chokeFlap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.003, 24),
        cutFaceMat
      );
      chokeFlap.position.set(0, 0.298, -0.155);
      indSingleGroup.add(chokeFlap);

      const cutawayAirCleaner = createUzamAirCleanerGroup(
        airCleanerMat,
        polishedJournalMat,
        filterElementMat,
        { scale: 0.72, cutawayHalf: true, snorkelYaw: 0.16 }
      );
      cutawayAirCleaner.position.set(0, 0.304, -0.155);
      indSingleGroup.add(cutawayAirCleaner);

      // Shared flared aluminum velocity stack LatheGeometry for Weber & ITB
      const trumpetPts = [
        new THREE.Vector2(0.015, 0),
        new THREE.Vector2(0.016, 0.032),
        new THREE.Vector2(0.02, 0.052),
        new THREE.Vector2(0.027, 0.062),
        new THREE.Vector2(0.024, 0.063),
      ];
      const trumpetGeo = new THREE.LatheGeometry(trumpetPts, 24);
      trumpetGeo.rotateX(-Math.PI / 2); // flares along -Z outward!

      // (b) Twin Horizontal Weber DCOE / Dellorto DHLA Assembly
      const indTwinCarbGroup = new THREE.Group();
      intakeGroup.add(indTwinCarbGroup);
      const weberRunnerGeo = new THREE.CylinderGeometry(0.016, 0.017, 0.072, 16);
      weberRunnerGeo.rotateX(Math.PI / 2);
      const weberThroatGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.056, 18);
      weberThroatGeo.rotateX(Math.PI / 2);
      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;
        const runner = new THREE.Mesh(weberRunnerGeo, intakeCastMat);
        runner.position.set(cx, 0.224, -0.114);
        indTwinCarbGroup.add(runner);

        const barrel = new THREE.Mesh(weberThroatGeo, intakeCastMat);
        barrel.position.set(cx, 0.224, -0.172);
        indTwinCarbGroup.add(barrel);

        const trumpet = new THREE.Mesh(trumpetGeo, polishedJournalMat);
        trumpet.position.set(cx, 0.224, -0.198);
        indTwinCarbGroup.add(trumpet);

        const throatCore = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.008, 16), ringMat);
        throatCore.rotation.x = Math.PI / 2;
        throatCore.position.set(cx, 0.224, -0.256);
        indTwinCarbGroup.add(throatCore);
      }
      // Two paired Weber/Dellorto top float chambers & brass covers (cyls 1-2 & 3-4)
      for (const bx of [-CYL_SPACING_M, CYL_SPACING_M]) {
        const topBowl = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.032, 0.062), aluBlockMat);
        topBowl.position.set(bx, 0.246, -0.174);
        indTwinCarbGroup.add(topBowl);
        const brassLid = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.007, 0.042), bronzeMat);
        brassLid.position.set(bx, 0.265, -0.174);
        indTwinCarbGroup.add(brassLid);
      }
      const syncLinkage = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.36, 10), bronzeMat);
      syncLinkage.rotation.z = Math.PI / 2;
      syncLinkage.position.set(0, 0.204, -0.168);
      indTwinCarbGroup.add(syncLinkage);
      indTwinCarbGroup.visible = false;

      // (c) 4-Throttle ITB Assembly
      const indItbGroup = new THREE.Group();
      intakeGroup.add(indItbGroup);
      const itbTrumpets: THREE.Mesh[] = [];
      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;
        const body = new THREE.Mesh(weberRunnerGeo, steelCrankMat);
        body.position.set(cx, 0.224, -0.12);
        indItbGroup.add(body);

        const tBell = new THREE.Mesh(trumpetGeo, polishedJournalMat);
        tBell.position.set(cx, 0.224, -0.156);
        indItbGroup.add(tBell);
        itbTrumpets.push(tBell);

        const inj = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.036, 10), elecBlueMat);
        inj.position.set(cx, 0.244, -0.104);
        inj.rotation.x = 0.52;
        indItbGroup.add(inj);
      }
      const itbRail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.014, 0.014), fuelRailCrimsonMat);
      itbRail.position.set(0, 0.258, -0.114);
      indItbGroup.add(itbRail);
      indItbGroup.visible = false;

      // (d) EFI Plenum Receiver + Throttle Body + Cone Filter
      const indInjectorGroup = new THREE.Group();
      intakeGroup.add(indInjectorGroup);
      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;
        const efiRunner = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cx, 0.222, -0.082),
          new THREE.Vector3(cx, 0.232, -0.135),
          new THREE.Vector3(cx * 0.92, 0.234, -0.172),
        ]);
        indInjectorGroup.add(new THREE.Mesh(new THREE.TubeGeometry(efiRunner, 14, 0.016, 14, false), intakeCastMat));
        const inj = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.034, 10), fuelRailCrimsonMat);
        inj.position.set(cx, 0.242, -0.102);
        inj.rotation.x = 0.45;
        indInjectorGroup.add(inj);
      }
      const efiPlenum = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.36, 24), aluBlockMat);
      efiPlenum.rotation.z = Math.PI / 2;
      efiPlenum.position.set(0, 0.234, -0.175);
      indInjectorGroup.add(efiPlenum);
      const efiRail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.013, 0.013), elecBlueMat);
      efiRail.position.set(0, 0.256, -0.112);
      indInjectorGroup.add(efiRail);
      const tbNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.027, 0.045, 18), steelCrankMat);
      tbNeck.rotation.z = Math.PI / 2;
      tbNeck.position.set(-0.205, 0.234, -0.175);
      indInjectorGroup.add(tbNeck);
      const coneFilter = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.038, 0.068, 20), cutFaceMat);
      coneFilter.rotation.z = Math.PI / 2;
      coneFilter.position.set(-0.26, 0.234, -0.175);
      indInjectorGroup.add(coneFilter);
      indInjectorGroup.visible = false;

      // 8. Three Exhaust Header Assemblies (+Z side): Stock Cast Log, 4-2-1 Spider, 4-1 Racing Header
      const exhaustGroup = new THREE.Group();
      cantGroup.add(exhaustGroup);

      // (a) Stock compact cast-iron manifold
      const exStockGroup = new THREE.Group();
      exhaustGroup.add(exStockGroup);
      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;
        const sCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cx, 0.214, 0.068),
          new THREE.Vector3(cx * 0.85, 0.202, 0.11),
          new THREE.Vector3(cx * 0.35, 0.17, 0.12),
        ]);
        exStockGroup.add(new THREE.Mesh(new THREE.TubeGeometry(sCurve, 14, 0.014, 12, false), exhaustCastMat));
      }
      const stockLog = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.17, 16), exhaustCastMat);
      stockLog.rotation.z = Math.PI / 2;
      stockLog.position.set(0.01, 0.17, 0.12);
      exStockGroup.add(stockLog);
      const stockDownpipe = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.09, 16), exhaustCastMat);
      stockDownpipe.position.set(0.04, 0.125, 0.122);
      exStockGroup.add(stockDownpipe);

      // (b) 4-2-1 Tri-Y Spider (1+4 and 2+3 paired into secondaries, then collector)
      const ex421Group = new THREE.Group();
      exhaustGroup.add(ex421Group);
      const outerPairs = [
        [-1.5 * CYL_SPACING_M, 0.214],
        [1.5 * CYL_SPACING_M, 0.214],
      ];
      for (const [cx, py] of outerPairs) {
        const c421 = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cx, py, 0.068),
          new THREE.Vector3(cx * 0.82, 0.195, 0.142),
          new THREE.Vector3(0.02, 0.145, 0.155),
        ]);
        ex421Group.add(new THREE.Mesh(new THREE.TubeGeometry(c421, 18, 0.0145, 14, false), headerHeatMat));
      }
      for (const cx of [-0.5 * CYL_SPACING_M, 0.5 * CYL_SPACING_M]) {
        const c421 = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cx, 0.214, 0.068),
          new THREE.Vector3(cx * 0.7, 0.18, 0.132),
          new THREE.Vector3(-0.02, 0.135, 0.148),
        ]);
        ex421Group.add(new THREE.Mesh(new THREE.TubeGeometry(c421, 18, 0.0145, 14, false), headerHeatMat));
      }
      const sec421 = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.19, 20), headerHeatMat);
      sec421.rotation.z = Math.PI / 2;
      sec421.position.set(0.06, 0.135, 0.152);
      ex421Group.add(sec421);
      ex421Group.visible = false;

      // (c) 4-into-1 Equal-Length Racing Header
      const ex41Group = new THREE.Group();
      exhaustGroup.add(ex41Group);
      for (let c = 0; c < 4; c += 1) {
        const cx = (c - 1.5) * CYL_SPACING_M;
        const eCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cx, 0.214, 0.068),
          new THREE.Vector3(cx * 0.98, 0.205, 0.138),
          new THREE.Vector3(cx * 0.6, 0.152, 0.168),
          new THREE.Vector3(0.04, 0.112, 0.156),
        ]);
        ex41Group.add(new THREE.Mesh(new THREE.TubeGeometry(eCurve, 20, 0.0155, 16, false), headerHeatMat));
      }
      const collector41 = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.22, 24), headerHeatMat);
      collector41.rotation.z = Math.PI / 2;
      collector41.position.set(0.11, 0.112, 0.156);
      ex41Group.add(collector41);
      ex41Group.visible = false;

      // 9. Toggleable Cutaway Gearbox Assembly (+ КПП bolted behind flywheel at x = +0.26)
      const gearboxGroup = new THREE.Group();
      gearboxGroup.position.set(0.26, 0, 0);
      gearboxGroup.visible = false;
      cantGroup.add(gearboxGroup);

      // Clutch pressure plate + bronze friction ring
      const clutchCover = new THREE.Mesh(
        new THREE.CylinderGeometry(0.094, 0.098, 0.022, 32, 1, true, Math.PI * 0.3, Math.PI * 1.4),
        steelCrankMat
      );
      clutchCover.rotation.z = Math.PI / 2;
      clutchCover.position.set(0.012, 0, 0);
      gearboxGroup.add(clutchCover);

      const clutchDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.088, 0.088, 0.008, 32),
        bronzeMat
      );
      clutchDisc.rotation.z = Math.PI / 2;
      clutchDisc.position.set(0.008, 0, 0);
      gearboxGroup.add(clutchDisc);

      // Cutaway Aluminum Bellhousing (front cutaway facing +Z open!)
      const bellWall = new THREE.Mesh(
        new THREE.CylinderGeometry(0.124, 0.082, 0.115, 28, 1, true, Math.PI * 0.42, Math.PI * 1.18),
        aluBlockMat
      );
      bellWall.rotation.z = Math.PI / 2;
      bellWall.position.set(0.062, 0, 0);
      gearboxGroup.add(bellWall);

      const bellBackWeb = new THREE.Mesh(
        new THREE.BoxGeometry(0.115, 0.18, 0.016),
        aluBlockMat
      );
      bellBackWeb.position.set(0.062, 0, -0.085);
      gearboxGroup.add(bellBackWeb);

      // Cutaway Gearbox Main Case + Top Shifter Turret
      const gbBackCase = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.165, 0.022), aluBlockMat);
      gbBackCase.position.set(0.22, -0.025, -0.078);
      gearboxGroup.add(gbBackCase);

      const gbBottomPan = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.018, 0.145), aluBlockMat);
      gbBottomPan.position.set(0.22, -0.105, -0.012);
      gearboxGroup.add(gbBottomPan);

      const gbTopLid = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.016, 0.11), aluBlockMat);
      gbTopLid.position.set(0.22, 0.056, -0.025);
      gearboxGroup.add(gbTopLid);

      const gbCutTopEdge = new THREE.Mesh(new THREE.BoxGeometry(0.202, 0.006, 0.008), cutFaceMat);
      gbCutTopEdge.position.set(0.22, 0.056, 0.032);
      gearboxGroup.add(gbCutTopEdge);
      const gbCutBotEdge = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.006, 0.008), cutFaceMat);
      gbCutBotEdge.position.set(0.22, -0.105, 0.06);
      gearboxGroup.add(gbCutBotEdge);

      const shifterTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.055, 16), steelCrankMat);
      shifterTurret.position.set(0.28, 0.082, -0.02);
      gearboxGroup.add(shifterTurret);
      const shifterStick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 12), polishedJournalMat);
      shifterStick.position.set(0.295, 0.135, -0.02);
      shifterStick.rotation.z = -0.25;
      gearboxGroup.add(shifterStick);

      // 5MT Extension Sandwich Housing
      const gb5thHousing = new THREE.Group();
      const fifthCase = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.145, 0.028), aluBlockMat);
      fifthCase.position.set(0.352, -0.025, -0.072);
      gb5thHousing.add(fifthCase);
      const fifthGearRing = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.018, 22), bronzeMat);
      fifthGearRing.rotation.z = Math.PI / 2;
      fifthGearRing.position.set(0.352, 0, 0);
      gb5thHousing.add(fifthGearRing);
      gb5thHousing.visible = false;
      gearboxGroup.add(gb5thHousing);

      // Aisin AT Fluid Torque Converter + Planetary Carrier Group
      const gbAtGroup = new THREE.Group();
      const tcTorus = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.026, 14, 32), elecBlueMat);
      tcTorus.rotation.y = Math.PI / 2;
      tcTorus.position.set(0.052, 0, 0);
      gbAtGroup.add(tcTorus);
      const tcFinRing = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.036, 28, 1, true), bronzeMat);
      tcFinRing.rotation.z = Math.PI / 2;
      tcFinRing.position.set(0.052, 0, 0);
      gbAtGroup.add(tcFinRing);
      const planetDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.135, 24, 1, true), steelCrankMat);
      planetDrum.rotation.z = Math.PI / 2;
      planetDrum.position.set(0.20, 0, 0);
      gbAtGroup.add(planetDrum);
      gbAtGroup.visible = false;
      gearboxGroup.add(gbAtGroup);

      // Spinning Input Shaft (1:1 crank speed)
      const gbInputShaftGroup = new THREE.Group();
      const inShaftBar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.15, 18), polishedJournalMat);
      inShaftBar.rotation.z = Math.PI / 2;
      inShaftBar.position.set(0.065, 0, 0);
      gbInputShaftGroup.add(inShaftBar);
      const inDriveGear = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.022, 20), bronzeMat);
      inDriveGear.rotation.z = Math.PI / 2;
      inDriveGear.position.set(0.132, 0, 0);
      gbInputShaftGroup.add(inDriveGear);
      gearboxGroup.add(gbInputShaftGroup);

      // Spinning Countershaft / Layshaft Cluster (y = -0.056)
      const gbCounterShaftGroup = new THREE.Group();
      gbCounterShaftGroup.position.set(0, -0.056, 0);
      const layShaftBar = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.21, 16), steelCrankMat);
      layShaftBar.rotation.z = Math.PI / 2;
      layShaftBar.position.set(0.225, 0, 0);
      gbCounterShaftGroup.add(layShaftBar);
      const counterRadii = [0.042, 0.035, 0.028, 0.022];
      for (let gi = 0; gi < counterRadii.length; gi += 1) {
        const cg = new THREE.Mesh(
          new THREE.CylinderGeometry(counterRadii[gi], counterRadii[gi], 0.018, 20),
          steelCrankMat
        );
        cg.rotation.z = Math.PI / 2;
        cg.position.set(0.132 + gi * 0.045, 0, 0);
        gbCounterShaftGroup.add(cg);
      }
      gearboxGroup.add(gbCounterShaftGroup);

      // Spinning Synchronized Output Shaft + Companion Flange Yoke
      const gbOutputShaftGroup = new THREE.Group();
      const outShaftBar = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.26, 18), polishedJournalMat);
      outShaftBar.rotation.z = Math.PI / 2;
      outShaftBar.position.set(0.285, 0, 0);
      gbOutputShaftGroup.add(outShaftBar);
      const outRadii = [0.028, 0.034, 0.041];
      for (let gi = 0; gi < outRadii.length; gi += 1) {
        const og = new THREE.Mesh(
          new THREE.CylinderGeometry(outRadii[gi], outRadii[gi], 0.019, 22),
          bronzeMat
        );
        og.rotation.z = Math.PI / 2;
        og.position.set(0.177 + gi * 0.045, 0, 0);
        gbOutputShaftGroup.add(og);
      }
      const tailCone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.046, 0.032, 0.095, 22, 1, true, Math.PI * 0.35, Math.PI * 1.3),
        aluBlockMat
      );
      tailCone.rotation.z = Math.PI / 2;
      tailCone.position.set(0.355, 0, 0);
      gearboxGroup.add(tailCone);

      const yokeFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.014, 18), steelCrankMat);
      yokeFlange.rotation.z = Math.PI / 2;
      yokeFlange.position.set(0.415, 0, 0);
      gbOutputShaftGroup.add(yokeFlange);
      for (const yz of [-0.024, 0.024]) {
        const yokeEar = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.012, 0.008), steelCrankMat);
        yokeEar.position.set(0.428, 0, yz);
        gbOutputShaftGroup.add(yokeEar);
      }
      gearboxGroup.add(gbOutputShaftGroup);

      // 10. Dedicated Invisible Raycaster Hotspot Proxy Colliders
      const hotspotHitMat = new THREE.MeshBasicMaterial({ visible: false });
      const hotspotTargets: THREE.Mesh[] = [];
      const registerHotspot = (
        section: EngineHotspotSection,
        title: string,
        size: [number, number, number],
        pos: [number, number, number]
      ): THREE.Mesh => {
        const box = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), hotspotHitMat);
        box.position.set(pos[0], pos[1], pos[2]);
        box.userData.hotspotSection = section;
        box.userData.hotspotTitle = title;
        cantGroup.add(box);
        hotspotTargets.push(box);
        return box;
      };
      registerHotspot('block', '1. Блок и КШМ', [0.44, 0.19, 0.18], [0, 0.07, 0]);
      registerHotspot('cam', '2. ГБЦ, ГРМ и клапаны', [0.45, 0.14, 0.16], [0, 0.25, 0]);
      registerHotspot('intake', '3. Впуск / Выпуск', [0.42, 0.16, 0.16], [0, 0.23, -0.16]);
      registerHotspot('fuel', '4. Топливо / Зажигание', [0.16, 0.14, 0.14], [-0.17, 0.16, 0.09]);
      const gearboxHotspotMesh = registerHotspot(
        'gearbox',
        '5. КПП и маховик',
        [0.42, 0.22, 0.20],
        [0.44, 0, 0]
      );
      gearboxHotspotMesh.visible = false;

      // Smooth damped camera goal controller (auto-cancels when user starts OrbitControls interaction)
      let camGoalActive = false;
      const camGoalPos = new THREE.Vector3(-0.34, 0.24, 0.94);
      const camGoalTarget = new THREE.Vector3(-0.01, 0.09, 0);

      const getCameraPoseForView = (v: Engine3DViewPreset, withGb: boolean) => {
        if (withGb) {
          const target: [number, number, number] = [0.15, 0.09, 0];
          if (v === 'iso') return { pos: [0.68, 0.36, 0.88] as const, target };
          if (v === 'top') return { pos: [0.15, 0.98, 0.26] as const, target };
          if (v === 'front') return { pos: [-0.88, 0.2, 0.26] as const, target };
          return { pos: [-0.22, 0.26, 1.15] as const, target };
        }
        const target: [number, number, number] = [-0.01, 0.09, 0];
        if (v === 'iso') return { pos: [0.52, 0.35, 0.72] as const, target };
        if (v === 'top') return { pos: [0.01, 0.82, 0.24] as const, target };
        if (v === 'front') return { pos: [-0.8, 0.18, 0.22] as const, target };
        return { pos: [-0.34, 0.24, 0.94] as const, target };
      };

      const setView = (v: Engine3DViewPreset, withGb = propsRef.current.showGearbox) => {
        const pose = getCameraPoseForView(v, withGb);
        camGoalPos.set(pose.pos[0], pose.pos[1], pose.pos[2]);
        camGoalTarget.set(pose.target[0], pose.target[1], pose.target[2]);
        camGoalActive = true;
      };
      apiRef.current = { setView };

      const onOrbitStart = () => {
        camGoalActive = false;
      };
      controls.addEventListener('start', onOrbitStart);

      // Pointer raycaster for hover hints + <5px drag click navigation
      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();
      let lastHoverMs = 0;
      let downX = 0;
      let downY = 0;
      let lastHoveredSection: EngineHotspotSection | null = null;

      const pickHotspot = (clientX: number, clientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(hotspotTargets, false);
        if (hits.length === 0) return null;
        const hit = hits[0].object;
        const sec = hit.userData.hotspotSection as EngineHotspotSection | undefined;
        const title = hit.userData.hotspotTitle as string | undefined;
        return sec && title ? { section: sec, title } : null;
      };

      const onPointerMove = (e: PointerEvent) => {
        if (e.buttons !== 0) return;
        const nowMs = performance.now();
        if (nowMs - lastHoverMs < 50) return;
        lastHoverMs = nowMs;
        const picked = pickHotspot(e.clientX, e.clientY);
        const nextSec = picked?.section ?? null;
        renderer.domElement.style.cursor = picked ? 'pointer' : 'grab';
        if (nextSec !== lastHoveredSection) {
          lastHoveredSection = nextSec;
          setHoveredHotspot(picked);
        }
      };

      const onPointerDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
      };

      const onPointerUp = (e: PointerEvent) => {
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (moved >= 5) return;
        const picked = pickHotspot(e.clientX, e.clientY);
        if (picked) {
          onSelectSectionRef.current?.(picked.section);
        }
      };

      const onPointerLeave = () => {
        renderer.domElement.style.cursor = 'grab';
        if (lastHoveredSection !== null) {
          lastHoveredSection = null;
          setHoveredHotspot(null);
        }
      };

      renderer.domElement.style.cursor = 'grab';
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointerleave', onPointerLeave);

      let disposed = false;
      let rafId = 0;
      let resizeRafId = 0;
      let timerId: number | null = null;
      let lastW = 0;
      let lastH = 0;

      const resize = () => {
        resizeRafId = 0;
        if (disposed) return;
        const rect = container.getBoundingClientRect();
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        if (w < 10 || h < 10) return;
        if (w === lastW && h === lastH) return;
        lastW = w;
        lastH = h;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
      };
      const scheduleResize = () => {
        if (disposed || resizeRafId) return;
        resizeRafId = requestAnimationFrame(resize);
      };
      const ro = new ResizeObserver(scheduleResize);
      ro.observe(container);
      resize();

      let thetaDeg = 0;
      let prevThetaDeg = 0;
      let gbOutputAngle = 0;
      let explodeSmooth = 0;
      let prevT = performance.now();
      let hudTick = 0;
      let prevDistCut: boolean | null = null;

      const stepFrame = (now: number) => {
        const dt = Math.min(0.06, Math.max(0.001, (now - prevT) / 1000));
        prevT = now;

        const {
          engine: eng,
          gearboxId: activeGbId,
          manualCrankDeg: manualDeg,
          explodeFrac: targetExplode,
          cutawayOpen: showCut,
          showGearbox: gbVisible,
          camPreset: activeCamPreset,
        } = propsRef.current;
        const snap = snapRef.current;
        const live = liveRef?.current;
        const isActive = Boolean(live ? live.running || live.cranking : snap.running || snap.cranking);
        const liveRpm = live?.rpm ?? snap.rpm;
        const liveVib = live?.vibration ?? snap.vibration;
        const liveChoke = live?.choke ?? snap.choke;
        const liveGear = live?.gear ?? snap.gear;

        prevThetaDeg = thetaDeg;
        if (manualDeg !== null) {
          thetaDeg = ((manualDeg % 720) + 720) % 720;
        } else {
          // Continuous perceptual scaling across 0-8000 RPM (no 2600 RPM ceiling!)
          const rpmVis = isActive ? clamp(liveRpm, 0, 8000) : 0;
          const visDegPerSec = rpmVis > 0 ? 250 * Math.pow(rpmVis / 600, 0.72) : 0;
          thetaDeg = (thetaDeg + visDegPerSec * dt) % 720;
        }

        explodeSmooth = THREE.MathUtils.damp(explodeSmooth, targetExplode, 8, dt);

        // Live hardware geometry synchronization (head milling, bore, stroke, induction, exhaust, cooling, flywheel, forged pistons, head 248)
        const headMillOffset = -(eng.headMillMm ?? 0) * 0.0024;
        const boreScale = clamp((eng.bore ?? 82) / 82, 0.91, 1.13);
        const indMode = eng.induction ?? 'carb';
        const isTwinCarb = indMode === 'carb' && Boolean(eng.tuning?.twinCarb);
        const isItb = indMode === 'itb';
        const isInjector = indMode === 'injector';
        const exhMode = eng.exhaust ?? 'stock';
        const is248Head = eng.headId === '248';
        const isForged = Boolean(eng.tuning?.lightPistons);
        const isLightFlywheel = Boolean(eng.tuning?.lightFlywheel);

        indSingleGroup.visible = indMode === 'carb' && !isTwinCarb;
        indTwinCarbGroup.visible = isTwinCarb;
        indItbGroup.visible = isItb;
        indInjectorGroup.visible = isInjector;

        if (isItb) {
          const tbScale = clamp((eng.throttleMm ?? 54) / 54, 0.84, 1.2);
          for (const tBell of itbTrumpets) tBell.scale.set(tbScale, tbScale, 1);
        }

        exStockGroup.visible = exhMode === 'stock';
        ex421Group.visible = exhMode === '421';
        ex41Group.visible = exhMode === '41';
        const exPipeScale = clamp((eng.exhaustMm ?? 43) / 51, 0.86, 1.24);
        exhaustGroup.scale.set(1, exPipeScale, exPipeScale);

        for (const sl of sleeveMeshes) sl.scale.set(boreScale, 1, boreScale);
        for (const rim of sealRimMeshes) rim.scale.set(boreScale, 1, boreScale);

        flywheelDisc.scale.set(isLightFlywheel ? 0.93 : 1, isLightFlywheel ? 0.58 : 1, isLightFlywheel ? 0.93 : 1);
        flywheelSlotsGroup.visible = isLightFlywheel;

        elecFanShroud.visible = (eng.coolingLevel ?? 0) >= 2;
        copperRadiatorCap.visible = (eng.coolingLevel ?? 0) >= 1;

        for (const rib of vcRibs) {
          rib.material = is248Head ? cutFaceMat : polishedJournalMat;
        }

        // Apply exploded view offsets + head milling deck drop
        sumpGroup.position.y = -explodeSmooth * 0.11;
        headGroup.position.y = headMillOffset + explodeSmooth * 0.12;
        valveCoverGroup.position.y = headMillOffset + explodeSmooth * 0.24;
        intakeGroup.position.y = headMillOffset;
        intakeGroup.position.z = -explodeSmooth * 0.11;
        exhaustGroup.position.y = headMillOffset;
        exhaustGroup.position.z = explodeSmooth * 0.11;

        blockFrontWall.visible = !showCut;
        headFrontWall.visible = !showCut;
        vcFrontWall.visible = !showCut;
        exhaustGroup.visible = !showCut || explodeSmooth > 0.15 || activeCamPreset !== 'cutaway';

        // Translucent cutaway Bakelite distributor cap
        if (prevDistCut !== showCut) {
          prevDistCut = showCut;
          distCapMat.transparent = showCut;
          distCapMat.opacity = showCut ? 0.34 : 1.0;
          distCapMat.depthWrite = !showCut;
          distCapMat.needsUpdate = true;
        }

        // Toggleable Cutaway Gearbox sync (4MT / 5MT / AT)
        gearboxGroup.visible = gbVisible;
        gearboxHotspotMesh.visible = gbVisible;
        const gbProfile = getGearbox3DProfile(activeGbId, liveGear);
        if (gbVisible) {
          const isAt = gbProfile.kind === 'at';
          const is5Mt = gbProfile.kind === '5mt';
          gb5thHousing.visible = is5Mt;
          gbAtGroup.visible = isAt;
          clutchCover.visible = !isAt;
          clutchDisc.visible = !isAt;
          bellWall.scale.set(1, isAt ? 1.08 : 1, isAt ? 1.08 : 1);
          tailCone.position.x = is5Mt ? 0.388 : 0.348;
          gbInputShaftGroup.position.x = 0;
        }

        // Subtle engine block torque rock tied to running vibration & load
        const vib = clamp(liveVib || 0, 0, 1.2);
        engineRoot.rotation.x = isActive ? Math.sin(now * 0.038) * 0.008 * (0.25 + vib) : 0;

        // Crankshaft, camshaft, fan, distributor rotor & gearbox shafts
        const thetaRad = (thetaDeg * Math.PI) / 180;
        crankGroup.rotation.x = thetaRad;
        camGroup.rotation.x = thetaRad * 0.5;
        fanGroup.rotation.x = thetaRad * 1.15;
        distRotorGroup.rotation.y = thetaRad * 0.5;

        const dThetaDegRaw = (thetaDeg - prevThetaDeg + 720) % 720;
        const dThetaDeg = dThetaDegRaw > 360 ? dThetaDegRaw - 720 : dThetaDegRaw;
        const dThetaRad = (dThetaDeg * Math.PI) / 180;
        gbOutputAngle = (gbOutputAngle + dThetaRad * gbProfile.outputSpinMult) % (Math.PI * 2);
        gbInputShaftGroup.rotation.x = thetaRad;
        gbCounterShaftGroup.rotation.x = -thetaRad * 0.62;
        gbOutputShaftGroup.rotation.x = gbOutputAngle;
        if (gbAtGroup.visible) {
          gbAtGroup.rotation.x = thetaRad * 0.85;
        }

        // Exhaust manifold thermal glow under load
        const glowTarget = (live?.running ?? snap.running) ? clamp((liveRpm - 3500) / 3500, 0, 1) * snap.pedalGas : 0;
        exhaustCastMat.emissiveIntensity = glowTarget * 1.65;
        headerHeatMat.emissiveIntensity = glowTarget * 1.45;

        // Carburetor choke tilt
        chokeFlap.rotation.z = liveChoke * (Math.PI * 0.44);

        const strokeM = clamp(eng.stroke, 56, 110) / 1000;
        const crankR = strokeM * 0.5;
        const rodL = ENGINE_CONSTANTS.rodLengthMm / 1000;
        const cam = calcCamPhaseTiming(eng.camDuration ?? 260, eng.camLift ?? 9.5, eng.camPhaseShift ?? 0);

        for (let c = 0; c < 4; c += 1) {
          crankPins[c].mesh.position.y = crankPins[c].dir * crankR;
          const phaseOffsetDeg = CYL_PHASES_DEG[c];
          const cylThetaDeg = (thetaDeg + phaseOffsetDeg) % 720;
          const cylThetaRad = (cylThetaDeg * Math.PI) / 180;

          const travelM = pistonTravelMm(cylThetaRad, eng.stroke, ENGINE_CONSTANTS.rodLengthMm) / 1000;
          const tdcY = crankR + rodL;
          const pinY = tdcY - travelM;
          const pinX = (c - 1.5) * CYL_SPACING_M;

          const vis = cylVisuals[c];
          vis.pistonGroup.position.y = pinY;
          vis.pistonGroup.scale.set(boreScale, 1, boreScale);
          vis.crownDish.scale.y = isForged ? 1.65 : 1.0;
          vis.crownDish.material = isForged ? polishedJournalMat : steelCrankMat;
          vis.pBody.material = isForged ? polishedJournalMat : pistonAluMat;

          // Match Three.js right-hand +X rotation of crankGroup: z' = +r * sin(theta), y' = +r * cos(theta)
          const crankPinZ = crankR * Math.sin(cylThetaRad);
          const crankPinY = crankR * Math.cos(cylThetaRad);

          _tmpV1.set(pinX, crankPinY, crankPinZ);
          _tmpV2.set(pinX, pinY, 0);
          vis.rodMesh.position.lerpVectors(_tmpV1, _tmpV2, 0.5);
          vis.rodMesh.scale.y = _tmpV1.distanceTo(_tmpV2);
          vis.rodMesh.rotation.x = Math.atan2(_tmpV2.z - _tmpV1.z, _tmpV2.y - _tmpV1.y);

          const strokeVis = getStrokeVisualColor(cylThetaDeg, isActive || manualDeg !== null);
          vis.flameMat.color.setHex(strokeVis.colorHex);
          vis.flameMat.opacity = strokeVis.opacity;
          vis.flameMesh.position.y = Math.max(pinY + 0.016, tdcY + 0.013);

          const inLift = computeValveLiftFrac(cylThetaDeg, 360 + cam.intakeCenter, eng.camDuration ?? 260);
          const exLift = computeValveLiftFrac(cylThetaDeg, 360 - cam.exhaustCenter, eng.camDuration ?? 260);
          const maxLiftM = ((eng.camLift ?? 9.5) / 1000) * 1.15;
          const inDist = inLift * maxLiftM;
          const exDist = exLift * maxLiftM;

          const vv = valveVisuals[c];
          vv.inDisc.scale.set(is248Head ? 1.09 : 1, 1, is248Head ? 1.09 : 1);
          vv.inValve.position.y = VALVE_SEAT_Y - inDist * Math.cos(VALVE_TILT_RAD);
          vv.inValve.position.z = -(VALVE_SEAT_Z - inDist * Math.sin(VALVE_TILT_RAD));
          vv.exValve.position.y = VALVE_SEAT_Y - exDist * Math.cos(VALVE_TILT_RAD);
          vv.exValve.position.z = VALVE_SEAT_Z - exDist * Math.sin(VALVE_TILT_RAD);
          vv.inSpring.scale.y = Math.max(0.45, 1 - inDist / SPRING_HEIGHT);
          vv.exSpring.scale.y = Math.max(0.45, 1 - exDist / SPRING_HEIGHT);
          vv.inRocker.rotation.x = -inLift * 0.28;
          vv.exRocker.rotation.x = exLift * 0.28;

          const isSpark =
            (isActive || manualDeg !== null) &&
            (cylThetaDeg < 26 || cylThetaDeg > 704);
          vv.sparkMat.opacity = isSpark ? 0.95 : 0;
        }

        hudTick += dt;
        if (hudTick >= 0.12) {
          hudTick = 0;
          const phaseLabel =
            thetaDeg < 180
              ? 'РАБОЧИЙ ХОД'
              : thetaDeg < 360
                ? 'ВЫПУСК'
                : thetaDeg < 540
                  ? 'ВПУСК'
                  : 'СЖАТИЕ';
          const dispCc = Math.round((Math.PI / 4) * (eng.bore ?? 82) * (eng.bore ?? 82) * (eng.stroke ?? 70) * 4 / 1000);
          const indTag = isItb ? 'ITB' : isInjector ? 'ИНЖ' : isTwinCarb ? '2×WEBER' : 'КАРБ';
          setHudReadout({
            phase: phaseLabel,
            deg: Math.round(thetaDeg),
            rpm: Math.round(snap.rpm),
            dispCc,
            indTag,
          });
        }

        if (camGoalActive) {
          const dampAlpha = 1 - Math.exp(-8 * dt);
          camera.position.lerp(camGoalPos, dampAlpha);
          controls.target.lerp(camGoalTarget, dampAlpha);
          if (
            camera.position.distanceTo(camGoalPos) < 0.004 &&
            controls.target.distanceTo(camGoalTarget) < 0.004
          ) {
            camera.position.copy(camGoalPos);
            controls.target.copy(camGoalTarget);
            camGoalActive = false;
          }
        }

        controls.update();
        renderer.render(scene, camera);
      };

      const scheduleSoftware = () => {
        if (disposed) return;
        stepFrame(performance.now());
        timerId = window.setTimeout(() => {
          rafId = requestAnimationFrame(scheduleSoftware);
        }, 70);
      };

      const loopGpu = (now: number) => {
        if (disposed) return;
        stepFrame(now);
        rafId = requestAnimationFrame(loopGpu);
      };

      if (isSoftwareGl) {
        stepFrame(performance.now());
        rafId = requestAnimationFrame(scheduleSoftware);
      } else {
        rafId = requestAnimationFrame(loopGpu);
      }

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        if (resizeRafId) cancelAnimationFrame(resizeRafId);
        if (timerId !== null) clearTimeout(timerId);
        ro.disconnect();
        controls.removeEventListener('start', onOrbitStart);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
        controls.dispose();
        scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
            obj.geometry?.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) m?.dispose();
          }
        });
        hotspotHitMat.dispose();
        envTex.dispose();
        renderer.dispose();
        apiRef.current = null;
      };
    }, [snapRef]);

    const fsButton = (
      <button
        type="button"
        data-testid="btn-engine-fullscreen"
        data-active={isFullscreen}
        onClick={() => setIsFullscreen((v) => !v)}
        className="izh-btn h-[22px] w-[22px] shrink-0 border-[#f4efe6]/40 bg-[#161a1e] p-0 text-[11px] leading-none text-[#f4efe6]"
        aria-label={isFullscreen ? 'Свернуть 3D ДВС (Esc)' : 'Открыть 3D ДВС во весь экран'}
        title={isFullscreen ? 'Свернуть (Esc)' : 'Во весь экран'}
      >
        {isFullscreen ? '✕' : '⛶'}
      </button>
    );

    return (
      <div
        className={
          isFullscreen
            ? 'fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#161a1e]'
            : `relative flex flex-col overflow-hidden border-2 border-[#2b2b2b] bg-[#161a1e] ${heightClass}`
        }
      >
        <div ref={mountRef} className="relative w-full flex-1 min-h-0 overflow-hidden" data-testid="engine-3d-canvas" />

        {/* Clean Top-Left Telemetry Badge + Camera/Cutaway/Fullscreen Controls */}
        <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-wrap items-center justify-between gap-1.5">
          <div className="pointer-events-auto flex h-[22px] items-center gap-1 border border-[#f4efe6]/30 bg-[#161a1e]/90 px-2 font-mono text-[9.5px] font-bold leading-none text-[#f4efe6]">
            <span className="text-[#f59e0b]">3D УЗАМ · {hudReadout.dispCc}</span>
            <span>·</span>
            <span>{compact ? hudReadout.indTag : hudReadout.phase}</span>
            {!compact && (
              <>
                <span>·</span>
                <span className="tabular-nums">{hudReadout.deg}°</span>
              </>
            )}
          </div>

          {!compact ? (
            <div className="pointer-events-auto flex items-center gap-1">
              <button
                type="button"
                data-testid="engine-3d-gearbox-toggle"
                data-active={showGearbox}
                onClick={() => {
                  setShowGearbox((v) => {
                    const next = !v;
                    apiRef.current?.setView(camPreset, next);
                    return next;
                  });
                }}
                className="izh-btn h-[22px] border-[#f4efe6]/40 bg-[#161a1e] px-1.5 py-0 text-[9px] leading-none text-[#f4efe6]"
                title="Показать / скрыть разрезную КПП за маховиком"
              >
                {showGearbox ? '− КПП' : '+ КПП'}
              </button>
              {(
                [
                  ['cutaway', 'Разрез'],
                  ['iso', '3/4'],
                  ['front', 'Шкив'],
                  ['top', 'ГБЦ'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-active={camPreset === id}
                  onClick={() => {
                    setCamPreset(id);
                    apiRef.current?.setView(id, showGearbox);
                  }}
                  className="izh-btn h-[22px] border-[#f4efe6]/40 bg-[#161a1e] px-1.5 py-0 text-[9px] leading-none text-[#f4efe6]"
                >
                  {label}
                </button>
              ))}
              {fsButton}
            </div>
          ) : (
            <div className="pointer-events-auto flex items-center gap-1">
              <button
                type="button"
                data-testid="engine-3d-gearbox-toggle"
                data-active={showGearbox}
                onClick={() => {
                  setShowGearbox((v) => {
                    const next = !v;
                    apiRef.current?.setView(camPreset, next);
                    return next;
                  });
                }}
                className="izh-btn h-[22px] border-[#f4efe6]/40 bg-[#161a1e] px-1.5 py-0 text-[8.5px] leading-none text-[#f4efe6]"
                title="Показать / скрыть разрезную КПП за маховиком"
              >
                КПП
              </button>
              <button
                type="button"
                data-testid="engine-3d-cutaway-toggle"
                data-active={localCutaway}
                onClick={() => setLocalCutaway((v) => !v)}
                className="izh-btn h-[22px] border-[#f4efe6]/40 bg-[#161a1e] px-1.5 py-0 text-[8.5px] leading-none text-[#f4efe6]"
                title="Переключить разрез / закрытый блок с выпуском"
              >
                {localCutaway ? 'Разрез' : 'Сборка'}
              </button>
              <button
                type="button"
                data-testid="engine-3d-iso-toggle"
                data-active={camPreset === 'iso'}
                onClick={() => {
                  const next = camPreset === 'iso' ? 'cutaway' : 'iso';
                  setCamPreset(next);
                  apiRef.current?.setView(next, showGearbox);
                }}
                className="izh-btn h-[22px] border-[#f4efe6]/40 bg-[#161a1e] px-1.5 py-0 text-[8.5px] leading-none text-[#f4efe6]"
              >
                {camPreset === 'iso' ? 'Анфас' : '3/4'}
              </button>
              {fsButton}
            </div>
          )}
        </div>

        {hoveredHotspot && (
          <div
            data-testid="engine-3d-hotspot-label"
            className="pointer-events-none absolute bottom-2 left-2 border border-[#f59e0b]/70 bg-[#161a1e]/95 px-2 py-0.5 font-mono text-[9.5px] font-bold text-[#f4efe6]"
          >
            <span className="text-[#f59e0b]">▸ </span>
            {hoveredHotspot.title}
            {onSelectSection && <span className="ml-1.5 font-normal text-[#9ca3af]">· клик → открыть</span>}
          </div>
        )}
      </div>
    );
  }
);

Engine3DScene.displayName = 'Engine3DScene';
