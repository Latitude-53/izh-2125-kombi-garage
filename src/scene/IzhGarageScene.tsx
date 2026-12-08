import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import meshBundle from './izh2125Mesh.json';
import { computeUVTangentsSafe, unifyAutomotiveNormals } from './bodyGeometry';
import { AZLK_GRILLE_BASE_HALF_WIDTH, computeFrontFasciaLayout } from './frontFasciaLayout';
import {
  buildRichEnvironments,
  makeGlowDiscTexture,
  makeHeadlightPoolTexture,
} from './envScenes';
import {
  createAutomotiveEnvTexture,
  makeContactShadowTexture,
  makeCornerLensTextures,
  makeHeadlightCoronaTexture,
  makeHeadlightGlassTextures,
  makeIzh1500BadgeTexture,
  makeReflectorGlowTexture,
  makeTaillightTextures,
  makeTireTreadTexture,
} from './studioEnv';
import {
  addChromeWindowAndBodyTrim,
  addExteriorStyleExtras,
  addHoodAndCowlDetails,
  addInteriorCabinDetails,
  addRearBenchAndFuelHatch,
  addRearBumperAndExhaustDetails,
  addWheelhouseAndValanceLiners,
  enhanceWheelAssembly,
} from './carDetails';
import {
  partitionInterior0Indices,
  partitionInterior1Indices,
  partitionInterior8Indices,
  weldCoincidentVertices,
} from './interiorParts';
import {
  createAlternatorAssembly,
  createCoolingFanGroup,
  createUzamAirCleanerGroup,
  createUzamOilCapGroup,
  createUzamValveCoverGeometry,
} from './uzamEngineDetails';
import { BODY_COLORS } from '../sim/catalog';
import type {
  DashboardLightsState,
  EngineConfig,
  FaceliftStyle,
  PartStyleConfig,
  SceneEnvMode,
} from '../sim/types';

export interface LiveCarTelemetry {
  speedMs: number;
  accelG: number;
  gear: number;
  pedalBrake: number;
  steeringRad?: number;
  rpm?: number;
  running?: boolean;
  cranking?: boolean;
  vibration?: number;
  choke?: number;
  coolantC?: number;
  cutoffFlash?: number;
  dynoDrumRpm?: number;
}

export type GarageCamView = 'q34' | 'side' | 'front' | 'rear';

interface IzhGarageSceneProps {
  env: SceneEnvMode;
  bodyColorId: string;
  facelift: FaceliftStyle;
  suspDrop: string;
  lights: DashboardLightsState;
  partStyles: PartStyleConfig;
  engine?: EngineConfig;
  liveRef: React.MutableRefObject<LiveCarTelemetry>;
  dynoRollers?: boolean;
  onBodyColorChange?: (colorId: string) => void;
  compact?: boolean;
  hideColorBar?: boolean;
  hideViewBar?: boolean;
  initialView?: GarageCamView;
  heightClass?: string;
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

function decodeBase64Typed<T extends Int16Array | Uint16Array>(
  b64: string,
  Ctor: { new (buffer: ArrayBuffer): T }
): T {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Ctor(bytes.buffer);
}

function hexToLinearRgb(hex: string): [number, number, number] {
  const val = parseInt(hex.replace('#', ''), 16);
  const srgb = (c: number) => Math.pow(c / 255, 2.2);
  return [srgb((val >> 16) & 255), srgb((val >> 8) & 255), srgb(val & 255)];
}

function makePlateTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#181a1c';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#ece9df';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#f3efe4';
  ctx.font = 'bold 64px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ИЖ 2125', 256, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAzlkBadgeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#111316';
  ctx.fillRect(0, 0, 256, 48);
  ctx.fillStyle = '#f3df98';
  ctx.font = 'bold 38px "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('A Z L K', 128, 25);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeIzhGridBadgeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#185494';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#dce4ee';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 118, 118);
  ctx.beginPath();
  ctx.ellipse(64, 64, 44, 20, -0.32, 0, Math.PI * 2);
  ctx.strokeStyle = '#f2f5f9';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ИЖ', 64, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const ENV_PALETTES: Record<
  SceneEnvMode,
  {
    bg: number | null;
    fogNear: number;
    fogFar: number;
    hemiSky: number;
    hemiGround: number;
    hemiInt: number;
    sunInt: number;
    sunColor: number;
    groundColor: number;
  }
> = {
  road: {
    bg: 0xa9cce0,
    fogNear: 24,
    fogFar: 64,
    hemiSky: 0xdceeff,
    hemiGround: 0x5c5b4f,
    hemiInt: 1.35,
    sunInt: 2.3,
    sunColor: 0xfff5e0,
    groundColor: 0x45494e,
  },
  box: {
    bg: 0x0d1014,
    fogNear: 10,
    fogFar: 28,
    hemiSky: 0x455366,
    hemiGround: 0x120e0b,
    hemiInt: 0.44,
    sunInt: 0.36,
    sunColor: 0x9eb8d8,
    groundColor: 0x2b2f33,
  },
  studio: {
    bg: 0xe2dfd7,
    fogNear: 18,
    fogFar: 46,
    hemiSky: 0xffffff,
    hemiGround: 0x555249,
    hemiInt: 1.25,
    sunInt: 2.0,
    sunColor: 0xffffff,
    groundColor: 0xd7d1c3,
  },
  rollers: {
    bg: 0x1d2228,
    fogNear: 14,
    fogFar: 36,
    hemiSky: 0xdde8f5,
    hemiGround: 0x242933,
    hemiInt: 1.28,
    sunInt: 2.0,
    sunColor: 0xf6f6ff,
    groundColor: 0x2e333c,
  },
  night: {
    bg: 0x070a12,
    fogNear: 10,
    fogFar: 32,
    hemiSky: 0x33445c,
    hemiGround: 0x0a0d12,
    hemiInt: 0.45,
    sunInt: 0.48,
    sunColor: 0xbdd1f5,
    groundColor: 0x181b20,
  },
  rain: {
    bg: 0x3f4854,
    fogNear: 14,
    fogFar: 40,
    hemiSky: 0x9faebe,
    hemiGround: 0x272c31,
    hemiInt: 0.95,
    sunInt: 0.85,
    sunColor: 0xd9e4eb,
    groundColor: 0x252a30,
  },
  winter: {
    bg: 0xc9d7de,
    fogNear: 15,
    fogFar: 44,
    hemiSky: 0xe9f0f5,
    hemiGround: 0x9aa6b0,
    hemiInt: 1.35,
    sunInt: 1.45,
    sunColor: 0xf2f8ff,
    groundColor: 0xdbe2e7,
  },
  sunset: {
    bg: 0xd98a5f,
    fogNear: 18,
    fogFar: 54,
    hemiSky: 0xffd09c,
    hemiGround: 0x5c4230,
    hemiInt: 1.05,
    sunInt: 1.9,
    sunColor: 0xffb36b,
    groundColor: 0x453b37,
  },
  paper: {
    bg: null,
    fogNear: 40,
    fogFar: 90,
    hemiSky: 0xffffff,
    hemiGround: 0xd8ceb8,
    hemiInt: 1.45,
    sunInt: 2.15,
    sunColor: 0xfffaf0,
    groundColor: 0xe6decb,
  },
};

const WHEEL_STYLE_MAP: Record<string, { color: number; metalness: number; roughness: number }> = {
  gta: { color: 0xc2c8d0, metalness: 0.52, roughness: 0.34 },
  'izh-cap': { color: 0xd9dce0, metalness: 0.48, roughness: 0.30 },
  paint: { color: 0xe2761d, metalness: 0.35, roughness: 0.36 },
  dawn: { color: 0x4b5159, metalness: 0.56, roughness: 0.46 },
  alloy: { color: 0xe6eaef, metalness: 0.90, roughness: 0.18 },
  black: { color: 0x202325, metalness: 0.28, roughness: 0.68 },
};

const X_CENTER_MM = 2102.5;
const WHEELBASE_M = 2.4208;
const BODY_Y_OFFSET = 0.0;

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

export const IzhGarageScene: React.FC<IzhGarageSceneProps> = React.memo(
  ({
    env,
    bodyColorId,
    facelift,
    suspDrop,
    lights,
    partStyles,
    engine,
    liveRef,
    dynoRollers = false,
    onBodyColorChange,
    compact = false,
    hideColorBar = false,
    hideViewBar = false,
    initialView = 'q34',
    heightClass,
  }) => {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [camView, setCamView] = useState<GarageCamView>(initialView);
    const [hoodOpen, setHoodOpen] = useState(false);
    const [bootOpen, setBootOpen] = useState(false);
    const [doorOpen, setDoorOpen] = useState(false);
    const [rearFolded, setRearFolded] = useState(false);
    const [spareOpen, setSpareOpen] = useState(false);
    const [fuelOpen, setFuelOpen] = useState(false);
    const [wheelTurn, setWheelTurn] = useState<'center' | 'left' | 'right'>('center');
    const [partsMenuOpen, setPartsMenuOpen] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);

    useEffect(() => {
      if (!isFullscreen) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setIsFullscreen(false);
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [isFullscreen]);

    const propsRef = useRef({
      env,
      bodyColorId,
      facelift,
      suspDrop,
      lights,
      partStyles,
      engine,
      dynoRollers,
      hoodOpen,
      bootOpen,
      doorOpen,
      rearFolded,
      spareOpen,
      fuelOpen,
      wheelTurn,
      initialView,
    });
    propsRef.current = {
      env,
      bodyColorId,
      facelift,
      suspDrop,
      lights,
      partStyles,
      engine,
      dynoRollers,
      hoodOpen,
      bootOpen,
      doorOpen,
      rearFolded,
      spareOpen,
      fuelOpen,
      wheelTurn,
      initialView,
    };

    const apiRef = useRef<{
      applyState: () => void;
      setView: (v: GarageCamView) => void;
    } | null>(null);

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareWebgl();
      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: isSoftwareGl ? 'low-power' : 'high-performance',
      });
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.24;
      renderer.shadowMap.enabled = !isSoftwareGl;
      if (!isSoftwareGl) {
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      }
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.position = 'absolute';
      renderer.domElement.style.inset = '0';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const envTex = createAutomotiveEnvTexture(renderer, 'garage');
      scene.environment = envTex;

      const camera = new THREE.PerspectiveCamera(40, 1.5, 0.1, 100);
      const setCamPos = (v: GarageCamView) => {
        if (v === 'side') camera.position.set(0.05, 0.92, 6.2);
        else if (v === 'front') camera.position.set(-5.2, 1.1, 0.1);
        else if (v === 'rear') camera.position.set(5.2, 1.15, 0.2);
        else camera.position.set(-4.35, 1.65, 4.55);
      };
      setCamPos(propsRef.current.initialView);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(0, 0.7, 0);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.08;
      controls.maxPolarAngle = Math.PI * 0.51;
      controls.minDistance = 2.8;
      controls.maxDistance = 12;
      controls.zoomSpeed = 0.65;
      controls.update();

      const hemi = new THREE.HemisphereLight(0xdceeff, 0x5c5b4f, 1.35);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.1);
      keyLight.position.set(-6, 8, 6);
      keyLight.target.position.set(0, 0.5, 0);
      if (!isSoftwareGl) {
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.bias = -0.0005;
        keyLight.shadow.camera.left = -6;
        keyLight.shadow.camera.right = 6;
        keyLight.shadow.camera.top = 6;
        keyLight.shadow.camera.bottom = -6;
        keyLight.shadow.camera.near = 0.5;
        keyLight.shadow.camera.far = 25;
      }
      scene.add(keyLight);
      scene.add(keyLight.target);

      const rimLight = new THREE.DirectionalLight(0xdceeff, 0.65);
      rimLight.position.set(5, 4, -5);
      scene.add(rimLight);

      // Moody garage workshop lights: hanging tungsten worklamp ("переноска") + overhead shop fluorescents
      const boxWorkLight = new THREE.PointLight(0xffb454, 0, 12.5, 1.35);
      boxWorkLight.position.set(-1.35, 1.82, -1.35);
      scene.add(boxWorkLight);

      const boxLampSpot = new THREE.SpotLight(0xffbe68, 0, 11.5, Math.PI / 1.9, 0.92, 1.2);
      boxLampSpot.position.set(-1.35, 1.86, -1.35);
      boxLampSpot.target.position.set(-1.35, 0.1, -0.55);
      scene.add(boxLampSpot);
      scene.add(boxLampSpot.target);

      const boxShopLight = new THREE.PointLight(0xd2e8ff, 0, 14, 1.4);
      boxShopLight.position.set(0.4, 3.42, -0.3);
      scene.add(boxShopLight);

      // Night highway overhead sodium streetlamp pool onto car roof & hood
      const nightStreetLight = new THREE.PointLight(0xffcb76, 0, 14, 1.4);
      nightStreetLight.position.set(0, 4.45, -4.05);
      scene.add(nightStreetLight);

      // Road surface & rich 3D environments (highway, night streetlamps, rain, snow, sunset, workshop, studio, paper)
      const roadMat = new THREE.MeshStandardMaterial({
        bumpScale: 0.014,
        color: 0xffffff,
        roughness: 0.9,
        metalness: 0.02,
      });
      const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(78, 8.6), roadMat);
      roadMesh.rotation.x = -Math.PI / 2;
      roadMesh.receiveShadow = !isSoftwareGl;
      scene.add(roadMesh);

      const envHandle = buildRichEnvironments(scene, roadMat, roadMesh, isSoftwareGl);

      // Multi-lobe automotive contact shadow hugging underbody chassis & all 4 tire contact patches
      const contactTex = makeContactShadowTexture();
      const contactDisc = new THREE.Mesh(
        new THREE.PlaneGeometry(5.1, 2.55),
        new THREE.MeshBasicMaterial({
          map: contactTex,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        })
      );
      contactDisc.rotation.x = -Math.PI / 2;
      contactDisc.position.set(0, 0.013, 0);
      scene.add(contactDisc);

      const lampBarMat = new THREE.MeshStandardMaterial({
        color: 0xf4f9ff,
        emissive: 0xe6f2ff,
        emissiveIntensity: 1.4,
      });

      // Rich 3D Dyno Rollers Bay (visible in rollers env or DynoStandView)
      const rollersGroup = new THREE.Group();
      const drumGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.56, 24);
      drumGeo.rotateX(Math.PI / 2);
      const drumMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.38, metalness: 0.8 });
      const spokeMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5, metalness: 0.3 });
      const rollerWheels: THREE.Group[] = [];

      // Twin twin-roller cradle under rear drive axle (x = +1.21m)
      for (const zOff of [-0.638, 0.638]) {
        for (const xOff of [-0.18, 0.18]) {
          const drumRoot = new THREE.Group();
          drumRoot.position.set(1.21 + xOff, -0.065, zOff);
          const drum = new THREE.Mesh(drumGeo, drumMat);
          drumRoot.add(drum);
          const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.41, 0.57), spokeMat);
          drumRoot.add(stripe);
          rollersGroup.add(drumRoot);
          rollerWheels.push(drumRoot);
        }
      }

      // Yellow floor dyno steel frame & side safety rails
      const plateFrame = new THREE.Mesh(
        new THREE.BoxGeometry(1.45, 0.024, 1.95),
        new THREE.MeshStandardMaterial({ color: 0xc9931a, roughness: 0.55, metalness: 0.28 })
      );
      plateFrame.position.set(1.21, 0.008, 0);
      rollersGroup.add(plateFrame);

      // Heavy matte-rubber front wheel chocks stopping car movement
      const chockMat = new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.85, metalness: 0.1 });
      for (const zOff of [-0.638, 0.638]) {
        const chock = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.25), chockMat);
        chock.position.set(-1.58, 0.055, zOff);
        rollersGroup.add(chock);
      }

      // Rear & front tension tie-down straps anchoring car to dyno floor eyes
      const strapMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.72, metalness: 0.05 });
      for (const zSign of [-1, 1]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.015, 0.045), strapMat);
        strap.position.set(2.42, 0.18, zSign * 0.44);
        strap.rotation.z = -0.34;
        rollersGroup.add(strap);

        const frontStrap = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.015, 0.042), strapMat);
        frontStrap.position.set(-2.24, 0.17, zSign * 0.46);
        frontStrap.rotation.z = 0.34;
        rollersGroup.add(frontStrap);
      }

      // Rolling-road front cooling blower fan stand with spinning aluminum impeller
      const dynoBlowerCart = new THREE.Group();
      dynoBlowerCart.position.set(-3.05, 0, 0.22);
      dynoBlowerCart.rotation.y = 0.12;
      const blowerFrameMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.42, metalness: 0.25 });
      const blowerSteelMat = new THREE.MeshStandardMaterial({ color: 0x2a3037, roughness: 0.55, metalness: 0.65 });
      const blowerBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.035, 0.54), blowerSteelMat);
      blowerBase.position.y = 0.055;
      dynoBlowerCart.add(blowerBase);
      for (const cx of [-0.18, 0.18]) {
        for (const cz of [-0.22, 0.22]) {
          const caster = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.024, 12), chockMat);
          caster.rotation.x = Math.PI / 2;
          caster.position.set(cx, 0.036, cz);
          dynoBlowerCart.add(caster);
        }
      }
      for (const sz of [-0.24, 0.24]) {
        const upright = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.52, 0.032), blowerSteelMat);
        upright.position.set(0, 0.32, sz);
        dynoBlowerCart.add(upright);
      }
      const blowerDrum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, 0.24, 24, 1, true),
        blowerFrameMat
      );
      blowerDrum.rotation.z = Math.PI / 2;
      blowerDrum.position.set(0, 0.46, 0);
      dynoBlowerCart.add(blowerDrum);
      const blowerRim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.012, 8, 24), blowerSteelMat);
      blowerRim.rotation.y = Math.PI / 2;
      blowerRim.position.set(0.12, 0.46, 0);
      dynoBlowerCart.add(blowerRim);

      const dynoBlowerImpeller = createCoolingFanGroup(6, 0.21, spokeMat, blowerSteelMat);
      dynoBlowerImpeller.position.set(0.02, 0.46, 0);
      dynoBlowerCart.add(dynoBlowerImpeller);
      rollersGroup.add(dynoBlowerCart);

      // Pooled subtle rear tire smoke puffs during high-RPM dyno pull
      interface DynoTireSmokePuff {
        mesh: THREE.Mesh;
        mat: THREE.MeshBasicMaterial;
        age: number;
        life: number;
        zSide: number;
      }
      const dynoTireSmoke: DynoTireSmokePuff[] = [];
      const tireSmokeGeo = new THREE.SphereGeometry(0.09, 8, 8);
      for (let i = 0; i < 4; i += 1) {
        const tsMat = new THREE.MeshBasicMaterial({
          color: 0xd8dce0,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        const tsMesh = new THREE.Mesh(tireSmokeGeo, tsMat);
        tsMesh.visible = false;
        rollersGroup.add(tsMesh);
        dynoTireSmoke.push({ mesh: tsMesh, mat: tsMat, age: i * 0.25, life: 1.0, zSide: i % 2 === 0 ? -1 : 1 });
      }

      // Corrugated exhaust fume extraction hose connected directly to right-side tailpipe (1.98, 0.34, -0.395)
      const hoseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(2.03, 0.34, -0.395),
        new THREE.Vector3(2.58, 0.22, -0.48),
        new THREE.Vector3(3.32, 0.12, -0.88),
      ]);
      const exhaustHose = new THREE.Mesh(
        new THREE.TubeGeometry(hoseCurve, 16, 0.045, 12, false),
        new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.85, metalness: 0.2 })
      );
      rollersGroup.add(exhaustHose);

      // Dyno stand cantilevered gantry lighting arch (far-side posts only so +Z side camera stays 100% clear)
      const archMat = new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.55, metalness: 0.65 });
      for (const ax of [-1.4, 1.4]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.75, 0.1), archMat);
        post.position.set(ax, 1.375, -1.78);
        rollersGroup.add(post);
        const cantiArm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 2.05), archMat);
        cantiArm.position.set(ax, 2.7, -0.78);
        rollersGroup.add(cantiArm);
      }
      const rearTieBeam = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.1, 0.1), archMat);
      rearTieBeam.position.set(0, 2.7, -1.78);
      rollersGroup.add(rearTieBeam);
      const dynoLightBar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.04, 0.18), lampBarMat);
      dynoLightBar.position.set(0, 2.63, -0.35);
      rollersGroup.add(dynoLightBar);

      scene.add(rollersGroup);

      const headGlass = makeHeadlightGlassTextures();
      const reflectorGlowTex = makeReflectorGlowTexture();
      const headCoronaTex = makeHeadlightCoronaTexture();
      const cornerTex = makeCornerLensTextures();
      const tailTex = makeTaillightTextures();
      const izh1500Tex = makeIzh1500BadgeTexture();
      const tireTreadBump = makeTireTreadTexture();

      // Materials dictionary for IZH-2125 chassis & parts (high-gloss automotive PBR)
      const paintMat = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        color: 0xffffff,
        metalness: 0.18,
        roughness: 0.14,
        clearcoat: isSoftwareGl ? 0.86 : 1.0,
        clearcoatRoughness: 0.035,
        envMapIntensity: 1.85,
        side: THREE.DoubleSide,
      });
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0x9ac4cf,
        transparent: true,
        opacity: isSoftwareGl ? 0.21 : 0.19,
        roughness: 0.025,
        metalness: 0.08,
        ior: 1.52,
        reflectivity: 1.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        depthWrite: false,
        envMapIntensity: 2.45,
        side: THREE.DoubleSide,
      });
      glassMat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          `
          float izhGlassFres = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 3.0);
          gl_FragColor.rgb += vec3(0.55, 0.74, 0.84) * izhGlassFres * 0.42;
          gl_FragColor.a = clamp(gl_FragColor.a + izhGlassFres * 0.54, 0.16, 0.76);
          #include <dithering_fragment>
          `
        );
      };
      const mirrorMat = new THREE.MeshStandardMaterial({
        color: 0xeaf4fc,
        metalness: 1.0,
        roughness: 0.02,
        envMapIntensity: 2.4,
        side: THREE.DoubleSide,
      });
      const chromeMat = new THREE.MeshStandardMaterial({
        color: 0xf6f9fc,
        metalness: 0.96,
        roughness: 0.06,
        envMapIntensity: 2.35,
        side: THREE.DoubleSide,
      });
      const spectacleMat = new THREE.MeshStandardMaterial({
        color: 0xf6f9fc,
        metalness: 0.96,
        roughness: 0.08,
        envMapIntensity: 2.25,
        side: THREE.DoubleSide,
      });
      const hoodEyebrowMat = new THREE.MeshPhysicalMaterial({
        color: 0xf6f9fc,
        metalness: 0.96,
        roughness: 0.06,
        clearcoat: 0,
        clearcoatRoughness: 0.035,
        envMapIntensity: 2.35,
        side: THREE.DoubleSide,
      });
      const blackPlasticMat = new THREE.MeshStandardMaterial({
        color: 0x151515,
        metalness: 0.04,
        roughness: 0.90,
        envMapIntensity: 0.18,
        side: THREE.DoubleSide,
      });
      const blindBackMat = new THREE.MeshStandardMaterial({
        color: 0x121212,
        metalness: 0.05,
        roughness: 0.90,
        envMapIntensity: 0.25,
        side: THREE.DoubleSide,
      });
      const ferBezelMat = new THREE.MeshStandardMaterial({
        color: 0xf6f9fc,
        metalness: 0.96,
        roughness: 0.06,
        envMapIntensity: 2.35,
        side: THREE.DoubleSide,
      });
      const reflectorMat = new THREE.MeshStandardMaterial({
        color: 0xfafcff,
        emissive: 0x7c8a98,
        emissiveMap: reflectorGlowTex,
        emissiveIntensity: 0.48,
        metalness: 0.86,
        roughness: 0.14,
        envMapIntensity: 2.5,
        side: THREE.DoubleSide,
      });
      const headMat = new THREE.MeshPhysicalMaterial({
        map: headGlass.colorMap,
        color: 0xffffff,
        emissive: 0xffe09c,
        emissiveMap: headGlass.emissiveMap,
        emissiveIntensity: 0,
        roughness: 0.05,
        metalness: 0.06,
        ior: 1.52,
        reflectivity: 1.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        normalMap: headGlass.normalMap,
        normalScale: new THREE.Vector2(1.75, 1.75),
        roughnessMap: headGlass.roughnessMap,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        envMapIntensity: 2.6,
        side: THREE.DoubleSide,
      });
      headMat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          `
          float izhFres = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 2.5);
          gl_FragColor.rgb += vec3(0.84, 0.92, 1.0) * izhFres * 0.48;
          gl_FragColor.a = clamp(gl_FragColor.a + izhFres * 0.56, 0.26, 0.92);
          #include <dithering_fragment>
          `
        );
      };
      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xfff5dc,
        emissive: 0xffe096,
        emissiveIntensity: 0,
        roughness: 0.15,
        metalness: 0.2,
      });
      const amberMat = new THREE.MeshPhysicalMaterial({
        color: 0xe67e00,
        emissive: 0xff8800,
        emissiveIntensity: 0,
        roughness: 0.14,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.6,
        side: THREE.DoubleSide,
      });
      const cornerAmberMat = new THREE.MeshPhysicalMaterial({
        map: cornerTex.amberMap,
        emissiveMap: cornerTex.amberEmissiveMap,
        color: 0xffffff,
        emissive: 0xff7b00,
        emissiveIntensity: 0,
        roughness: 0.11,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        normalMap: cornerTex.amberNormal,
        normalScale: new THREE.Vector2(1.65, 1.65),
        envMapIntensity: 1.95,
        side: THREE.DoubleSide,
      });
      const tailMat = new THREE.MeshPhysicalMaterial({
        color: 0xb0151d,
        emissive: 0xd90808,
        emissiveIntensity: 0,
        roughness: 0.14,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.65,
        side: THREE.DoubleSide,
      });
      const tailAmberMat = new THREE.MeshPhysicalMaterial({
        map: tailTex.amberMap,
        normalMap: tailTex.normalMap,
        normalScale: new THREE.Vector2(1.4, 1.4),
        color: 0xffffff,
        emissive: 0xff8800,
        emissiveIntensity: 0,
        roughness: 0.11,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.85,
        side: THREE.DoubleSide,
      });
      const tailRedMat = new THREE.MeshPhysicalMaterial({
        map: tailTex.redMap,
        emissiveMap: tailTex.redEmissiveMap,
        normalMap: tailTex.normalMap,
        normalScale: new THREE.Vector2(1.4, 1.4),
        color: 0xffffff,
        emissive: 0xe61212,
        emissiveIntensity: 0,
        roughness: 0.11,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.9,
        side: THREE.DoubleSide,
      });
      const reverseMat = new THREE.MeshPhysicalMaterial({
        color: 0xf4f2ea,
        emissive: 0xfff5d8,
        emissiveIntensity: 0,
        roughness: 0.12,
        clearcoat: 0.95,
        normalMap: cornerTex.whiteNormal,
        normalScale: new THREE.Vector2(1.1, 1.1),
        envMapIntensity: 1.6,
        side: THREE.DoubleSide,
      });
      const cornerParkMat = new THREE.MeshPhysicalMaterial({
        map: cornerTex.whiteMap,
        emissiveMap: cornerTex.whiteEmissiveMap,
        color: 0xffffff,
        emissive: 0xffefc2,
        emissiveIntensity: 0,
        roughness: 0.11,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        normalMap: cornerTex.whiteNormal,
        normalScale: new THREE.Vector2(1.65, 1.65),
        envMapIntensity: 1.95,
        side: THREE.DoubleSide,
      });
      const izh1500Mat = new THREE.MeshStandardMaterial({
        map: izh1500Tex,
        color: 0xffffff,
        emissive: 0x22262e,
        emissiveIntensity: 0.16,
        metalness: 0.22,
        roughness: 0.28,
        envMapIntensity: 1.4,
        side: THREE.DoubleSide,
      });
      const tireMat = new THREE.MeshStandardMaterial({
        color: 0x222529,
        roughness: 0.78,
        metalness: 0.05,
        bumpMap: tireTreadBump,
        bumpScale: 0.006,
        side: THREE.DoubleSide,
      });
      const rimMat = new THREE.MeshStandardMaterial({
        color: 0xd9dce0,
        metalness: 0.48,
        roughness: 0.30,
        envMapIntensity: 1.85,
        side: THREE.DoubleSide,
      });
      const trimMat = new THREE.MeshStandardMaterial({
        color: 0x1d2023,
        roughness: 0.72,
        metalness: 0.12,
        side: THREE.DoubleSide,
      });
      const cabinMat = new THREE.MeshStandardMaterial({
        color: 0x262523,
        roughness: 0.86,
        metalness: 0.04,
        side: THREE.DoubleSide,
      });
      const seatLeatherMat = new THREE.MeshPhysicalMaterial({
        color: 0x9b5a30,
        roughness: 0.52,
        metalness: 0.04,
        clearcoat: 0.22,
        clearcoatRoughness: 0.45,
        envMapIntensity: 0.95,
        side: THREE.DoubleSide,
      });
      const headlinerMat = new THREE.MeshStandardMaterial({
        color: 0xd8d1bf,
        roughness: 0.92,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      const bucketMat = new THREE.MeshStandardMaterial({
        color: 0x141619,
        roughness: 0.85,
        metalness: 0.15,
        side: THREE.DoubleSide,
      });

      const matMap: Record<string, THREE.Material> = {
        paint: paintMat,
        glass: glassMat,
        chrome: chromeMat,
        head: headMat,
        amber: amberMat,
        tail: tailMat,
        tire: tireMat,
        rim: rimMat,
        rimdark: trimMat,
        trim: trimMat,
        cabin: cabinMat,
        seat: seatLeatherMat,
        headliner: headlinerMat,
        bucket: bucketMat,
      };

      const carBodyGroup = new THREE.Group();
      scene.add(carBodyGroup);
      const wheelGroupRoot = new THREE.Group();
      scene.add(wheelGroupRoot);

      // Authentic IZH-2125 front-hinged "alligator" hood pivot (hinges by front grille, lifts at windshield!)
      const HOOD_HINGE = new THREE.Vector3(-2.025, 0.812, 0);
      const hoodPivot = new THREE.Group();
      hoodPivot.position.copy(HOOD_HINGE);
      carBodyGroup.add(hoodPivot);

      // Roof-hinged 5th hatchback tailgate pivot (boot_hi_ok sits inside!)
      const BOOT_HINGE = new THREE.Vector3(1.292, 1.312, 0);
      const bootPivot = new THREE.Group();
      bootPivot.position.copy(BOOT_HINGE);
      carBodyGroup.add(bootPivot);

      // A-pillar hinged LHD driver's door pivot (door_lf_hi_ok + chrome window trim + vent bar sit inside!)
      const DOOR_LF_HINGE = new THREE.Vector3(-0.770, 0, 0.775);
      const doorLfPivot = new THREE.Group();
      doorLfPivot.position.copy(DOOR_LF_HINGE);
      carBodyGroup.add(doorLfPivot);

      const paintMeshes: THREE.Mesh[] = [];
      const wheelRoots: THREE.Group[] = [];
      let spareWheelBuiltRoot: THREE.Group | null = null;
      const frontWheelSteerPivots: THREE.Group[] = [];
      const wheelSteelGroups: THREE.Group[] = [];
      const wheelAlloyGroups: THREE.Group[] = [];
      const caliperGroups: THREE.Group[] = [];
      const hubCaps: THREE.Mesh[] = [];
      const lugRings: THREE.Group[] = [];
      const centerDustCaps: THREE.Mesh[] = [];
      const grilleMat = new THREE.MeshStandardMaterial({
        color: 0xdbe1ea,
        metalness: 0.94,
        roughness: 0.14,
        envMapIntensity: 1.9,
        side: THREE.DoubleSide,
      });
      const exhaustMat = new THREE.MeshStandardMaterial({
        color: 0x5c626b,
        metalness: 0.82,
        roughness: 0.36,
        envMapIntensity: 1.4,
        side: THREE.DoubleSide,
      });
      const radMat = new THREE.MeshStandardMaterial({ color: 0x1e2124, roughness: 0.65, metalness: 0.5 });

      const buildPartGeometries = (part: (typeof meshBundle.parts)[number], rimThresholdM: number) => {
        const flipZ = part.name !== meshBundle.wheel;
        const rawPos = decodeBase64Typed(part.pos, Int16Array);
        const pos = new Float32Array(rawPos.length);
        for (let i = 0; i < rawPos.length; i += 3) {
          pos[i] = (rawPos[i] - X_CENTER_MM) / 1000;
          pos[i + 1] = rawPos[i + 1] / 1000;
          pos[i + 2] = (flipZ ? -rawPos[i + 2] : rawPos[i + 2]) / 1000;
        }

        let cx = 0;
        let cy = 0;
        let maxDim = 0;
        if (part.name === meshBundle.wheel) {
          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity;
          let maxY = -Infinity;
          let minZ = Infinity;
          let maxZ = -Infinity;
          for (let i = 0; i < pos.length; i += 3) {
            if (pos[i] < minX) minX = pos[i];
            if (pos[i] > maxX) maxX = pos[i];
            if (pos[i + 1] < minY) minY = pos[i + 1];
            if (pos[i + 1] > maxY) maxY = pos[i + 1];
            if (pos[i + 2] < minZ) minZ = pos[i + 2];
            if (pos[i + 2] > maxZ) maxZ = pos[i + 2];
          }
          maxDim = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
          cx = (minX + maxX) / 2;
          cy = (minY + maxY) / 2;
        }

        const out: { srcGi: number; cls: string; geo: THREE.BufferGeometry }[] = [];
        const isWingPart = part.name === 'wing_rf_hi_ok.003' || part.name === 'wing_lf_hi_ok.003';
        const isFrontDoor = part.name === 'door_rf_hi_ok' || part.name === 'door_lf_hi_ok';
        const isRearDoor = part.name === 'door_rr_hi_ok' || part.name === 'door_lr_hi_ok';

        for (let srcGi = 0; srcGi < part.g.length; srcGi += 1) {
          const g = part.g[srcGi];
          const srcIdx = decodeBase64Typed(g.i, Uint16Array);
          if (flipZ) {
            for (let i = 0; i < srcIdx.length; i += 3) {
              const tmp = srcIdx[i + 1];
              srcIdx[i + 1] = srcIdx[i + 2];
              srcIdx[i + 2] = tmp;
            }
          }
          if (part.name === meshBundle.wheel && g.c === 'rim' && maxDim > 0.45) {
            const rimIdx: number[] = [];
            const tireIdx: number[] = [];
            for (let i = 0; i < srcIdx.length; i += 3) {
              const a = srcIdx[i];
              const b = srcIdx[i + 1];
              const c = srcIdx[i + 2];
              const r =
                (Math.hypot(pos[a * 3] - cx, pos[a * 3 + 1] - cy) +
                  Math.hypot(pos[b * 3] - cx, pos[b * 3 + 1] - cy) +
                  Math.hypot(pos[c * 3] - cx, pos[c * 3 + 1] - cy)) /
                3;
              if (r > rimThresholdM) tireIdx.push(a, b, c);
              else rimIdx.push(a, b, c);
            }
            for (const sub of [
              { cls: 'rim', idx: rimIdx },
              { cls: 'tire', idx: tireIdx },
            ]) {
              if (!sub.idx.length) continue;
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
              geo.setIndex(new Uint16Array(sub.idx).length ? new THREE.BufferAttribute(new Uint16Array(sub.idx), 1) : null);
              geo.computeVertexNormals();
              out.push({ srcGi, cls: sub.cls, geo });
            }
          } else if (part.name === 'Chassis' && srcGi === 0) {
            // Omit overlapping native Chassis[0] mudflap fragments (clean front+rear flaps added by addExteriorStyleExtras),
            // and split front center grille badge mount -> badgeMount (hidden on non-1973 grilles)
            const bodyIdx: number[] = [];
            const badgeMountIdx: number[] = [];
            for (let i = 0; i < srcIdx.length; i += 3) {
              const a = srcIdx[i];
              const b = srcIdx[i + 1];
              const c = srcIdx[i + 2];
              const tx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
              const ty = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
              const tz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
              if (tx > 1.47 && tx < 1.54 && ty < 0.23 && Math.abs(tz) > 0.48) {
                continue;
              } else if (tx < -1.95 && ty > 0.55 && Math.abs(tz) < 0.05) {
                badgeMountIdx.push(a, b, c);
              } else {
                bodyIdx.push(a, b, c);
              }
            }
            for (const sub of [
              { cls: 'paint', idx: bodyIdx },
              { cls: 'badgeMount', idx: badgeMountIdx },
            ]) {
              if (!sub.idx.length) continue;
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
              geo.setIndex(new THREE.BufferAttribute(new Uint16Array(sub.idx), 1));
              geo.computeVertexNormals();
              out.push({ srcGi, cls: sub.cls, geo });
            }
          } else if (part.name === 'Chassis' && srcGi === 2) {
            // Split native tailpipe triangles (right side after LHD flip: z in [-0.445..-0.345]) and front bay inner paint cutout (hidden on non-1973)
            const bodyIdx: number[] = [];
            const pipeIdx: number[] = [];
            const bayIdx: number[] = [];
            for (let i = 0; i < srcIdx.length; i += 3) {
              const a = srcIdx[i];
              const b = srcIdx[i + 1];
              const c = srcIdx[i + 2];
              const tx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
              const ty = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
              const tz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
              if (tx > 1.50 && ty < 0.378 && tz < -0.345 && tz > -0.445) {
                pipeIdx.push(a, b, c);
              } else if (tx < -1.93 && ty > 0.495 && ty < 0.745) {
                bayIdx.push(a, b, c);
              } else {
                bodyIdx.push(a, b, c);
              }
            }
            for (const sub of [
              { cls: 'paint', idx: bodyIdx },
              { cls: 'exhaust', idx: pipeIdx },
              { cls: 'bayPaint', idx: bayIdx },
            ]) {
              if (!sub.idx.length) continue;
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
              geo.setIndex(new THREE.BufferAttribute(new Uint16Array(sub.idx), 1));
              geo.computeVertexNormals();
              out.push({ srcGi, cls: sub.cls, geo });
            }
          } else if (part.name === 'Chassis' && srcGi === 3) {
            // Split front spectacle surround (cx < -1.96) out of Chassis[3] body paint and remove static windshield wipers
            const bodyIdx: number[] = [];
            const specIdx: number[] = [];
            for (let i = 0; i < srcIdx.length; i += 3) {
              const a = srcIdx[i];
              const b = srcIdx[i + 1];
              const c = srcIdx[i + 2];
              const tx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
              const ty = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
              const tz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
              if (tx > -1.03 && tx < -0.78 && ty > 1.008 && ty < 1.115 && Math.abs(tz) < 0.605) {
                continue;
              }
              if (tx < -1.96) specIdx.push(a, b, c);
              else bodyIdx.push(a, b, c);
            }
            for (const sub of [
              { cls: 'paint', idx: bodyIdx },
              { cls: 'spectacle', idx: specIdx },
            ]) {
              if (!sub.idx.length) continue;
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
              geo.setIndex(new THREE.BufferAttribute(new Uint16Array(sub.idx), 1));
              geo.computeVertexNormals();
              out.push({ srcGi, cls: sub.cls, geo });
            }
          } else if (part.name === 'Interior' && srcGi === 8) {
            // Split Interior[8] by connected component so seats never suffer sawtooth centroid slicing,
            // rearview mirror housing stays dark charcoal trim, sun visors stay headliner,
            // and native shifter stalk/knob are omitted while keeping the native rubber gaiter & bezel.
            // Tuck rear cargo/shelf vertices inward so they never bleed through the rear quarter or above taillights.
            const adjPos = pos.slice();
            for (let k = 0; k < adjPos.length; k += 3) {
              if (adjPos[k] > 1.18) {
                adjPos[k + 2] *= 0.93;
              }
              if (adjPos[k] > 1.84) {
                adjPos[k] = Math.min(adjPos[k], 1.93);
              }
            }
            const part8 = partitionInterior8Indices(adjPos, srcIdx);
            for (const sub of [
              { cls: 'seat', idx: part8.seat },
              { cls: 'headliner', idx: part8.headliner },
              { cls: 'trim', idx: part8.trim },
              { cls: 'cabin', idx: part8.cabin },
            ]) {
              if (!sub.idx.length) continue;
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(adjPos.slice(), 3));
              geo.setIndex(new THREE.BufferAttribute(new Uint16Array(sub.idx), 1));
              geo.computeVertexNormals();
              out.push({ srcGi, cls: sub.cls, geo });
            }
          } else if (part.name === 'Interior' && srcGi === 1) {
            // Keep steering column + indicator stalks, omit overlapping native steering wheel rim/spokes
            const part1 = partitionInterior1Indices(pos, srcIdx);
            if (part1.cabin.length) {
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
              geo.setIndex(new THREE.BufferAttribute(new Uint16Array(part1.cabin), 1));
              geo.computeVertexNormals();
              out.push({ srcGi, cls: 'cabin', geo });
            }
          } else if (part.name === 'Interior' && srcGi === 0) {
            // Omit vertical sedan bulkhead wall at x ≈ 0.965 and tuck rear quarter lining inward
            const adjPos = pos.slice();
            for (let k = 0; k < adjPos.length; k += 3) {
              if (adjPos[k] > 1.18) {
                adjPos[k + 2] *= 0.935;
                if (adjPos[k] > 1.84) adjPos[k] = Math.min(adjPos[k], 1.93);
              }
            }
            const part0 = partitionInterior0Indices(adjPos, srcIdx);
            if (part0.cabin.length) {
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(adjPos, 3));
              geo.setIndex(new THREE.BufferAttribute(new Uint16Array(part0.cabin), 1));
              geo.computeVertexNormals();
              out.push({ srcGi, cls: 'cabin', geo });
            }
          } else if (part.name === 'windscreen_hi_ok.003') {
            // Merge lower (g[0]) & upper (g[1]) panes AND weld all 25 duplicated seam vertices so normals flow seamlessly with zero white line
            if (srcGi === 0) {
              const g1Idx = part.g[1] ? decodeBase64Typed(part.g[1].i, Uint16Array) : new Uint16Array(0);
              if (flipZ) {
                for (let i = 0; i < g1Idx.length; i += 3) {
                  const tmp = g1Idx[i + 1];
                  g1Idx[i + 1] = g1Idx[i + 2];
                  g1Idx[i + 2] = tmp;
                }
              }
              const mergedIdx = new Uint16Array(srcIdx.length + g1Idx.length);
              mergedIdx.set(srcIdx, 0);
              mergedIdx.set(g1Idx, srcIdx.length);
              const { weldedIndices } = weldCoincidentVertices(pos, mergedIdx);
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
              geo.setIndex(new THREE.BufferAttribute(weldedIndices, 1));
              geo.computeVertexNormals();
              out.push({ srcGi, cls: 'glass', geo });
            }
          } else if (isWingPart && (srcGi === 1 || srcGi === 2)) {
            // Wing[1]: upper front fender eyebrow (ty > 0.746 -> hoodEyebrowMat), corner lamp bezel (ty <= 0.746 -> spectacleMat), plus A-pillar badge & mirror
            // Wing[2]: lower front corner turn/park lens (cx < -1.88) + fender badge (cx > -1.10) -> chrome
            const mainIdx: number[] = [];
            const chromeIdx: number[] = [];
            const fenderEyebrowIdx: number[] = [];
            const cornerChromeIdx: number[] = [];
            const amberIdx: number[] = [];
            for (let i = 0; i < srcIdx.length; i += 3) {
              const a = srcIdx[i];
              const b = srcIdx[i + 1];
              const c = srcIdx[i + 2];
              const tx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
              const ty = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
              const tz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
              if (tx > -1.10 || (srcGi === 1 && ty > 0.88 && Math.abs(tz) > 0.72)) {
                chromeIdx.push(a, b, c);
              } else if (tx < -1.88 && (srcGi === 2 || ty > 0.495)) {
                if (srcGi === 1) {
                  if (ty > 0.746) fenderEyebrowIdx.push(a, b, c);
                  else cornerChromeIdx.push(a, b, c);
                } else {
                  amberIdx.push(a, b, c);
                }
              } else {
                mainIdx.push(a, b, c);
              }
            }
            for (const sub of [
              { cls: 'trim', idx: mainIdx },
              { cls: 'chrome', idx: chromeIdx },
              { cls: 'fenderEyebrow', idx: fenderEyebrowIdx },
              { cls: 'cornerChrome', idx: cornerChromeIdx },
              { cls: 'amber', idx: amberIdx },
            ]) {
              if (!sub.idx.length) continue;
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
              if (sub.cls === 'amber') {
                const uvs = new Float32Array((pos.length / 3) * 2);
                for (let k = 0; k < pos.length / 3; k += 1) {
                  uvs[k * 2] = (Math.abs(pos[k * 3 + 2]) - 0.61) * 9.0;
                  uvs[k * 2 + 1] = (pos[k * 3 + 1] - 0.5) * 8.0;
                }
                geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
              }
              geo.setIndex(new THREE.BufferAttribute(new Uint16Array(sub.idx), 1));
              geo.computeVertexNormals();
              if (sub.cls === 'amber') computeUVTangentsSafe(geo);
              out.push({ srcGi, cls: sub.cls, geo });
            }
          } else if ((isFrontDoor && srcGi === 2) || (isRearDoor && srcGi === 3)) {
            // Split native exterior push-button door handles out of door window/seal trim -> chrome!
            const sealIdx: number[] = [];
            const handleIdx: number[] = [];
            for (let i = 0; i < srcIdx.length; i += 3) {
              const a = srcIdx[i];
              const b = srcIdx[i + 1];
              const c = srcIdx[i + 2];
              const tx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
              const ty = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
              const tz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
              const inHandleZone = isFrontDoor ? tx > -0.13 && tx < 0.075 : tx > 0.74 && tx < 0.94;
              if (Math.abs(tz) > 0.705 && ty < 0.968 && inHandleZone) {
                handleIdx.push(a, b, c);
              } else {
                sealIdx.push(a, b, c);
              }
            }
            for (const sub of [
              { cls: 'trim', idx: sealIdx },
              { cls: 'chrome', idx: handleIdx },
            ]) {
              if (!sub.idx.length) continue;
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
              geo.setIndex(new THREE.BufferAttribute(new Uint16Array(sub.idx), 1));
              geo.computeVertexNormals();
              out.push({ srcGi, cls: sub.cls, geo });
            }
          } else {
            const adjPos = pos.slice();
            // Tuck inner black door shut-face edges & upper A-pillar Interior[13] slightly inward so they never bleed past outer paint
            if ((isFrontDoor && srcGi === 4) || (isRearDoor && srcGi === 5)) {
              for (let k = 0; k < adjPos.length; k += 3) {
                if (Math.abs(adjPos[k + 2]) > 0.745) {
                  adjPos[k + 2] *= 0.986;
                }
              }
            } else if (part.name === 'Interior' && srcGi === 13) {
              for (let k = 0; k < adjPos.length; k += 3) {
                if (adjPos[k + 1] > 0.76 && Math.abs(adjPos[k + 2]) > 0.67) {
                  adjPos[k + 2] *= 0.94;
                }
              }
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(adjPos, 3));
            // Procedural planar UVs so optical normalMaps & badge texture map cleanly on UV-less native parts
            if (isWingPart && srcGi === 3) {
              const uvs = new Float32Array((adjPos.length / 3) * 2);
              for (let k = 0; k < adjPos.length / 3; k += 1) {
                uvs[k * 2] = (Math.abs(adjPos[k * 3 + 2]) - 0.61) * 9.0;
                uvs[k * 2 + 1] = (adjPos[k * 3 + 1] - 0.5) * 8.0;
              }
              geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
            } else if (part.name === 'Chassis' && srcGi === 8) {
              const uvs = new Float32Array((adjPos.length / 3) * 2);
              for (let k = 0; k < adjPos.length / 3; k += 1) {
                uvs[k * 2] = (adjPos[k * 3 + 2] - 0.242) / 0.086;
                uvs[k * 2 + 1] = (adjPos[k * 3 + 1] - 0.58) / 0.056;
              }
              geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
            } else if (part.name === 'boot_hi_ok' && srcGi === 2) {
              // Right-mounted ИЖ 1500 badge on z in [-0.603..-0.371], mapped left-to-right facing tailgate
              const uvs = new Float32Array((adjPos.length / 3) * 2);
              for (let k = 0; k < adjPos.length / 3; k += 1) {
                uvs[k * 2] = clamp((-adjPos[k * 3 + 2] - 0.371) / (0.603 - 0.371), 0, 1);
                uvs[k * 2 + 1] = clamp((adjPos[k * 3 + 1] - 0.777) / (0.824 - 0.777), 0, 1);
              }
              geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
            }
            geo.setIndex(new THREE.BufferAttribute(srcIdx, 1));
            geo.computeVertexNormals();
            if (isWingPart && srcGi === 3) computeUVTangentsSafe(geo);
            // Interior trim sub-groups & rear-door front flange classification fixes
            let finalCls = isRearDoor && srcGi === 1 ? 'paint' : g.c;
            if (part.name === 'Interior' && (srcGi === 2 || srcGi === 6 || srcGi === 9)) {
              finalCls = 'chrome';
            }
            out.push({ srcGi, cls: finalCls, geo });
          }
        }
        return out;
      };

      const bodyShellRawGeos: THREE.BufferGeometry[] = [];
      const bonnetPaintGeos: THREE.BufferGeometry[] = [];
      const bootPaintGeos: THREE.BufferGeometry[] = [];
      const doorLfPaintGeos: THREE.BufferGeometry[] = [];
      const nativeGrilleMeshes: THREE.Mesh[] = [];
      const cornerLampMeshes: THREE.Mesh[] = [];
      const cornerUpperMeshes: THREE.Mesh[] = [];
      const cornerLowerMeshes: THREE.Mesh[] = [];
      const chassisSpectacleMeshes: THREE.Mesh[] = [];
      const spectaclePocketMeshes: THREE.Mesh[] = [];
      const chassisCenterMountMeshes: THREE.Mesh[] = [];
      const chassisBayPaintMeshes: THREE.Mesh[] = [];
      const bumperOverriderMeshes: THREE.Mesh[] = [];

      const paperEdgesMat = new THREE.LineBasicMaterial({
        color: 0x1e2124,
        transparent: true,
        opacity: 0.72,
      });
      const paperEdgesMeshes: THREE.LineSegments[] = [];
      const attachPaperEdge = (geo: THREE.BufferGeometry, parent: THREE.Object3D, offset?: THREE.Vector3) => {
        const edgeGeo = new THREE.EdgesGeometry(geo, 28);
        const lines = new THREE.LineSegments(edgeGeo, paperEdgesMat);
        if (offset) lines.position.copy(offset);
        lines.visible = false;
        parent.add(lines);
        paperEdgesMeshes.push(lines);
      };

      for (const part of meshBundle.parts) {
        if (part.name === meshBundle.wheel) continue;
        // Skip flat taillight/headlight placeholders, non-stock upper windscreen strip, and static parcel shelf
        if (part.name === 'stopaki.001' || part.name === 'light') continue;
        const isBonnet = part.name === 'bonnet_hi_ok';
        const isBoot = part.name === 'boot_hi_ok';
        const isDoorLf = part.name === 'door_lf_hi_ok';
        const isWingPart = part.name === 'wing_rf_hi_ok.003' || part.name === 'wing_lf_hi_ok.003';
        const isBumperPart = part.name === 'bump_front_hi_ok' || part.name === 'bump_rear_hi_ok';
        const geoms = buildPartGeometries(part, 0.205);
        for (const { srcGi, cls, geo } of geoms) {
          if (part.name === 'Chassis' && cls === 'head') continue;
          if (part.name === 'Chassis' && srcGi === 10) continue;
          if (part.name === 'Interior' && srcGi === 10) continue;
          if (part.name === 'Chassis' && (cls === 'badgeMount' || cls === 'bayPaint')) {
            const mesh = new THREE.Mesh(geo, paintMat);
            if (!isSoftwareGl) mesh.castShadow = true;
            paintMeshes.push(mesh);
            if (cls === 'badgeMount') chassisCenterMountMeshes.push(mesh);
            else chassisBayPaintMeshes.push(mesh);
            carBodyGroup.add(mesh);
            continue;
          }

          // Native material corrections to match real 1973 / 1982 / Rally ИЖ-2125 trim (indexed strictly by srcGi!):
          const isNativeGrille = part.name === 'Chassis' && srcGi === 4;
          const isChassisUnderHood = part.name === 'Chassis' && srcGi === 5;
          const isChassisRad = part.name === 'Chassis' && srcGi === 7;
          const isChassisRev = part.name === 'Chassis' && srcGi === 8;
          const isChassisSpectacle = part.name === 'Chassis' && (srcGi === 13 || srcGi === 14);
          const isChassisOuterSpectacle = part.name === 'Chassis' && cls === 'spectacle';
          const isHoodEyebrow = isBonnet && srcGi === 1;
          const isFenderEyebrow = isWingPart && cls === 'fenderEyebrow';
          const isBootBadge = isBoot && srcGi === 2;
          const isCornerWhitePark = isWingPart && srcGi === 3;
          const isCornerAmberTurn = isWingPart && cls === 'amber';
          const isCornerChromeBezel = isWingPart && cls === 'cornerChrome';
          const isWingMirrorGlass = isWingPart && srcGi === 4;

          let mat: THREE.Material;
          if (cls === 'exhaust') mat = exhaustMat;
          else if (isNativeGrille) mat = grilleMat;
          else if (isChassisUnderHood) mat = trimMat;
          else if (isChassisRad) mat = radMat;
          else if (isChassisRev) mat = reverseMat;
          else if (isBootBadge) mat = izh1500Mat;
          else if (isCornerWhitePark) mat = cornerParkMat;
          else if (isCornerAmberTurn) mat = cornerAmberMat;
          else if (isCornerChromeBezel) mat = spectacleMat;
          else if (isWingMirrorGlass) mat = mirrorMat;
          else if (isChassisSpectacle || isChassisOuterSpectacle) mat = spectacleMat;
          else if (isHoodEyebrow || isFenderEyebrow) mat = hoodEyebrowMat;
          else mat = matMap[cls] ?? trimMat;

          if (mat === paintMat) {
            if (isBonnet) bonnetPaintGeos.push(geo);
            else if (isBoot) bootPaintGeos.push(geo);
            else if (isDoorLf) doorLfPaintGeos.push(geo);
            else bodyShellRawGeos.push(geo);
            continue;
          }

          const mesh = new THREE.Mesh(geo, mat);
          if (part.name === 'bump_front_hi_ok' && srcGi <= 2) {
            bumperOverriderMeshes.push(mesh);
          }
          if (isNativeGrille) nativeGrilleMeshes.push(mesh);
          if (isChassisOuterSpectacle) chassisSpectacleMeshes.push(mesh);
          if (isChassisSpectacle) spectaclePocketMeshes.push(mesh);
          if (isCornerWhitePark) cornerUpperMeshes.push(mesh);
          if (isCornerAmberTurn) cornerLowerMeshes.push(mesh);
          if (isCornerWhitePark || isCornerAmberTurn) {
            cornerLampMeshes.push(mesh);
          }
          if (!isSoftwareGl) mesh.castShadow = cls !== 'glass';
          if (mat === glassMat) mesh.renderOrder = 4;
          if (isBonnet) {
            mesh.position.set(-HOOD_HINGE.x, -HOOD_HINGE.y, -HOOD_HINGE.z);
            hoodPivot.add(mesh);
          } else if (isBoot) {
            mesh.position.set(-BOOT_HINGE.x, -BOOT_HINGE.y, -BOOT_HINGE.z);
            bootPivot.add(mesh);
          } else if (isDoorLf) {
            mesh.position.set(-DOOR_LF_HINGE.x, -DOOR_LF_HINGE.y, -DOOR_LF_HINGE.z);
            doorLfPivot.add(mesh);
          } else {
            carBodyGroup.add(mesh);
            if (isBumperPart) {
              attachPaperEdge(geo, carBodyGroup);
            }
          }
        }
      }

      // Orient & unify body normals tightly (8mm radius, 30deg crease cap) so door/wing transitions are smooth while preserving the beltline character crease!
      const unifiedBodyGeos = unifyAutomotiveNormals(bodyShellRawGeos, { radius: 0.008, cosThreshold: 0.86 });
      for (const g of bodyShellRawGeos) g.dispose();
      for (const g of unifiedBodyGeos) {
        const mesh = new THREE.Mesh(g, paintMat);
        if (!isSoftwareGl) mesh.castShadow = true;
        paintMeshes.push(mesh);
        carBodyGroup.add(mesh);
        attachPaperEdge(g, carBodyGroup);
      }

      if (doorLfPaintGeos.length) {
        const unifiedDoorLf = unifyAutomotiveNormals(doorLfPaintGeos, { radius: 0.008, cosThreshold: 0.86 });
        for (const g of doorLfPaintGeos) g.dispose();
        for (const g of unifiedDoorLf) {
          const mesh = new THREE.Mesh(g, paintMat);
          if (!isSoftwareGl) mesh.castShadow = true;
          mesh.position.set(-DOOR_LF_HINGE.x, -DOOR_LF_HINGE.y, -DOOR_LF_HINGE.z);
          paintMeshes.push(mesh);
          doorLfPivot.add(mesh);
          attachPaperEdge(g, doorLfPivot, new THREE.Vector3(-DOOR_LF_HINGE.x, -DOOR_LF_HINGE.y, -DOOR_LF_HINGE.z));
        }
      }

      if (bonnetPaintGeos.length) {
        const unifiedBonnet = unifyAutomotiveNormals(bonnetPaintGeos, { radius: 0.008, cosThreshold: 0.86 });
        for (const g of bonnetPaintGeos) g.dispose();
        for (const g of unifiedBonnet) {
          const mesh = new THREE.Mesh(g, paintMat);
          if (!isSoftwareGl) mesh.castShadow = true;
          mesh.position.set(-HOOD_HINGE.x, -HOOD_HINGE.y, -HOOD_HINGE.z);
          paintMeshes.push(mesh);
          hoodPivot.add(mesh);
          attachPaperEdge(g, hoodPivot, new THREE.Vector3(-HOOD_HINGE.x, -HOOD_HINGE.y, -HOOD_HINGE.z));
        }
      }
      if (bootPaintGeos.length) {
        const unifiedBoot = unifyAutomotiveNormals(bootPaintGeos, { radius: 0.008, cosThreshold: 0.86 });
        for (const g of bootPaintGeos) g.dispose();
        for (const g of unifiedBoot) {
          const mesh = new THREE.Mesh(g, paintMat);
          if (!isSoftwareGl) mesh.castShadow = true;
          mesh.position.set(-BOOT_HINGE.x, -BOOT_HINGE.y, -BOOT_HINGE.z);
          paintMeshes.push(mesh);
          bootPivot.add(mesh);
          attachPaperEdge(g, bootPivot, new THREE.Vector3(-BOOT_HINGE.x, -BOOT_HINGE.y, -BOOT_HINGE.z));
        }
      }

      // High-Poly Under-Hood 3D UZAM-412 Engine Bay (authentic 1973-82 IZH-2125 LHD layout!)
      const bayShellGroup = new THREE.Group();
      bayShellGroup.position.set(-1.54, 0.63, 0);
      carBodyGroup.add(bayShellGroup);

      const bayEngineGroup = new THREE.Group();
      bayEngineGroup.position.set(-1.54, 0.63, 0);
      carBodyGroup.add(bayEngineGroup);

      const aluMat = new THREE.MeshStandardMaterial({
        color: 0xbcc4ca,
        metalness: 0.78,
        roughness: 0.34,
        envMapIntensity: 1.45,
      });
      const valveCastMat = new THREE.MeshStandardMaterial({
        color: 0xc8cfd4,
        metalness: 0.72,
        roughness: 0.38,
        envMapIntensity: 1.35,
      });
      const airCleanerMat = new THREE.MeshPhysicalMaterial({
        color: 0x33383e,
        roughness: 0.42,
        metalness: 0.45,
        clearcoat: 0.35,
      });
      const yellowFanMat = new THREE.MeshStandardMaterial({
        color: 0xdca428,
        roughness: 0.44,
        metalness: 0.05,
      });
      const bayUnderTrayMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9, metalness: 0.12 });
      const hoseMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.88, metalness: 0.05 });
      const htWireMat = new THREE.MeshStandardMaterial({ color: 0xa82a24, roughness: 0.45, metalness: 0.08 });
      const distCapMat = new THREE.MeshStandardMaterial({ color: 0x6b2f1f, roughness: 0.4, metalness: 0.08 });
      const washerGreenMat = new THREE.MeshPhysicalMaterial({
        color: 0x6ca879,
        roughness: 0.28,
        transmission: 0.28,
        transparent: true,
        opacity: 0.88,
      });
      const expansionTankMat = new THREE.MeshPhysicalMaterial({
        color: 0xe6d6ad,
        roughness: 0.32,
        transparent: true,
        opacity: 0.88,
      });
      const bottleCapMat = new THREE.MeshStandardMaterial({ color: 0xe6e6e2, roughness: 0.5 });
      const exhaustShieldMat = new THREE.MeshStandardMaterial({
        color: 0x45494e,
        metalness: 0.65,
        roughness: 0.48,
      });
      const batteryYellowMat = new THREE.MeshStandardMaterial({ color: 0xe8b923, roughness: 0.38 });

      // Body-colored engine bay enclosure (sealed wheelhouse aprons, firewall & front tie bar)
      const bayPan = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.02, 0.86), bayUnderTrayMat);
      bayPan.position.set(0.03, -0.14, 0);
      bayShellGroup.add(bayPan);

      const bayFirewall = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.34, 0.88), paintMat);
      bayFirewall.position.set(0.41, 0.04, 0);
      paintMeshes.push(bayFirewall);
      bayShellGroup.add(bayFirewall);

      for (const zSign of [-1, 1]) {
        const innerApron = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.24, 0.022), paintMat);
        innerApron.position.set(0.03, 0.02, zSign * 0.435);
        paintMeshes.push(innerApron);
        bayShellGroup.add(innerApron);

        const strutBlister = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 0.14, 16), paintMat);
        strutBlister.position.set(-0.04, 0.06, zSign * 0.37);
        paintMeshes.push(strutBlister);
        bayShellGroup.add(strutBlister);
      }

      const slamPanelBar = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.022, 0.88), paintMat);
      slamPanelBar.position.set(-0.37, 0.205, 0);
      paintMeshes.push(slamPanelBar);
      bayShellGroup.add(slamPanelBar);

      // Harness loom running along firewall
      const harnessCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.395, 0.16, -0.41),
        new THREE.Vector3(0.395, 0.175, -0.15),
        new THREE.Vector3(0.395, 0.17, 0.18),
        new THREE.Vector3(0.395, 0.14, 0.41),
      ]);
      bayShellGroup.add(new THREE.Mesh(new THREE.TubeGeometry(harnessCurve, 16, 0.006, 8, false), hoseMat));

      // Fixed ancillaries in genuine LHD positions (+Z = Left/Driver, -Z = Right/Passenger):
      // 1. Front-Left (+Z): 6CT-55 black battery with yellow caps & hold-down strap
      const batteryBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.165, 0.155), trimMat);
      batteryBox.position.set(-0.19, 0.035, 0.335);
      bayShellGroup.add(batteryBox);
      const battStrap = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.012, 0.022), aluMat);
      battStrap.position.set(-0.19, 0.12, 0.335);
      bayShellGroup.add(battStrap);
      for (const px of [-0.24, -0.19, -0.14]) {
        const cellCap = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.01, 14), batteryYellowMat);
        cellCap.position.set(px, 0.122, 0.335);
        bayShellGroup.add(cellCap);
      }
      for (const pz of [0.285, 0.385]) {
        const termPad = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.04), batteryYellowMat);
        termPad.position.set(-0.26, 0.122, pz);
        bayShellGroup.add(termPad);
      }

      // 2. Rear-Left (+Z): Vacuum brake booster (ГВУТ) + dual master cylinder + fluid reservoir
      const booster = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.062, 24), aluMat);
      booster.rotation.z = Math.PI / 2;
      booster.position.set(0.34, 0.09, 0.245);
      bayShellGroup.add(booster);
      const masterCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.095, 16), aluMat);
      masterCyl.rotation.z = Math.PI / 2;
      masterCyl.position.set(0.27, 0.09, 0.245);
      bayShellGroup.add(masterCyl);
      const brakeReservoir = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.052, 0.058), bottleCapMat);
      brakeReservoir.position.set(0.27, 0.128, 0.245);
      bayShellGroup.add(brakeReservoir);
      const reservoirCap = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.012, 14), trimMat);
      reservoirCap.position.set(0.27, 0.158, 0.245);
      bayShellGroup.add(reservoirCap);

      // 3. Front-Right (-Z): Translucent amber coolant expansion tank + rubber strap
      const expTank = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.145, 0.105), expansionTankMat);
      expTank.position.set(-0.22, 0.065, -0.35);
      bayShellGroup.add(expTank);
      const expCap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 14), trimMat);
      expCap.position.set(-0.22, 0.142, -0.35);
      bayShellGroup.add(expCap);
      const expStrap = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.014, 0.112), hoseMat);
      expStrap.position.set(-0.22, 0.07, -0.35);
      bayShellGroup.add(expStrap);

      // 4. Rear-Right (-Z): Translucent green windshield washer bottle + cylindrical pump cap
      const washerBottle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.145, 0.105), washerGreenMat);
      washerBottle.position.set(0.31, 0.075, -0.34);
      bayShellGroup.add(washerBottle);
      const washerPumpCap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.044, 16), bottleCapMat);
      washerPumpCap.position.set(0.31, 0.165, -0.34);
      bayShellGroup.add(washerPumpCap);

      // 5. Front Radiator Core + Upgradable Copper/Aluminum Tank + Electric Fan Shroud
      const copperRadMat = new THREE.MeshStandardMaterial({ color: 0xb87333, roughness: 0.34, metalness: 0.82 });
      const siliconeBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.42, metalness: 0.05 });
      const strutRedMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.32, metalness: 0.45 });
      const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a448, roughness: 0.28, metalness: 0.86 });
      const headerBronzeMat = new THREE.MeshStandardMaterial({ color: 0x9c7b52, roughness: 0.28, metalness: 0.82 });

      const radiatorCore = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.29, 0.52), radMat);
      radiatorCore.position.set(-0.34, 0.03, 0);
      bayShellGroup.add(radiatorCore);
      const radTopTank = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.5, 20), radMat);
      radTopTank.rotation.x = Math.PI / 2;
      radTopTank.position.set(-0.34, 0.175, 0);
      bayShellGroup.add(radTopTank);
      const radCap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 18), chromeMat);
      radCap.position.set(-0.34, 0.212, -0.14);
      bayShellGroup.add(radCap);
      const fanShroud = new THREE.Mesh(
        new THREE.CylinderGeometry(0.132, 0.132, 0.04, 24, 1, true),
        radMat
      );
      fanShroud.rotation.z = Math.PI / 2;
      fanShroud.position.set(-0.295, 0.045, 0);
      bayShellGroup.add(fanShroud);

      // Electric radiator cooling fan shroud & motor hub (enabled when coolingLevel >= 1)
      const bayElectricFanShroud = new THREE.Group();
      bayElectricFanShroud.visible = false;
      const elecRing = new THREE.Mesh(new THREE.TorusGeometry(0.134, 0.011, 8, 24), siliconeBlueMat);
      elecRing.rotation.y = Math.PI / 2;
      elecRing.position.set(-0.305, 0.045, 0);
      bayElectricFanShroud.add(elecRing);
      const elecMotor = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.032, 16), trimMat);
      elecMotor.rotation.z = Math.PI / 2;
      elecMotor.position.set(-0.305, 0.045, 0);
      bayElectricFanShroud.add(elecMotor);
      bayShellGroup.add(bayElectricFanShroud);

      // Optional upper strut tower brace ("Распорка стаканов") mounted cleanly across shock blisters
      const bayStrutBraceGroup = new THREE.Group();
      bayStrutBraceGroup.visible = false;
      for (const zSign of [-1, 1]) {
        const ringPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.068, 0.008, 18), strutRedMat);
        ringPlate.position.set(-0.04, 0.134, zSign * 0.37);
        bayStrutBraceGroup.add(ringPlate);
        for (let b = 0; b < 3; b += 1) {
          const ang = (b * Math.PI * 2) / 3;
          const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 6), chromeMat);
          nut.position.set(-0.04 + Math.cos(ang) * 0.044, 0.141, zSign * 0.37 + Math.sin(ang) * 0.044);
          bayStrutBraceGroup.add(nut);
        }
      }
      const braceCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.04, 0.145, -0.37),
        new THREE.Vector3(0.04, 0.215, -0.30),
        new THREE.Vector3(0.14, 0.232, 0),
        new THREE.Vector3(0.04, 0.215, 0.30),
        new THREE.Vector3(-0.04, 0.145, 0.37),
      ]);
      bayStrutBraceGroup.add(new THREE.Mesh(new THREE.TubeGeometry(braceCurve, 28, 0.012, 10, false), strutRedMat));
      bayShellGroup.add(bayStrutBraceGroup);

      // Authentic 20° RIGHT-CANTED UZAM-412 Engine Block inside vibrating bayEngineGroup
      const bayCantGroup = new THREE.Group();
      bayCantGroup.rotation.x = THREE.MathUtils.degToRad(-20);
      bayEngineGroup.add(bayCantGroup);

      const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.19, 0.185), aluMat);
      engineBlock.position.set(0.02, -0.005, 0);
      bayCantGroup.add(engineBlock);

      const headBlock = new THREE.Mesh(new THREE.BoxGeometry(0.455, 0.068, 0.168), aluMat);
      headBlock.position.set(0.02, 0.118, 0);
      bayCantGroup.add(headBlock);

      const vcGeo = createUzamValveCoverGeometry(0.435, 1.0);
      const valveCover = new THREE.Mesh(vcGeo, valveCastMat);
      valveCover.position.set(0.02, 0.15, 0);
      bayCantGroup.add(valveCover);

      const bayOilCap = createUzamOilCapGroup(valveCastMat, aluMat, 0.9);
      bayOilCap.position.set(-0.115, 0.208, 0);
      bayCantGroup.add(bayOilCap);

      // Intake options on upper +Z side, tucked cleanly below hood:
      // A) Stock K-126N + pancake "кастрюля"
      const bayStockIntakeGroup = new THREE.Group();
      for (let c = 0; c < 4; c += 1) {
        const rx = -0.13 + c * 0.10;
        const runner = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.085, 10), aluMat);
        runner.rotation.x = Math.PI / 2;
        runner.position.set(rx, 0.125, 0.105);
        bayStockIntakeGroup.add(runner);
      }
      const plenum = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 14), aluMat);
      plenum.rotation.z = Math.PI / 2;
      plenum.position.set(0.02, 0.128, 0.145);
      bayStockIntakeGroup.add(plenum);
      bayCantGroup.add(bayStockIntakeGroup);

      const bayStockCarbAirGroup = new THREE.Group();
      const carbTower = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.065, 16), aluMat);
      carbTower.rotation.x = THREE.MathUtils.degToRad(20);
      carbTower.position.set(0.02, 0.15, 0.11);
      bayStockCarbAirGroup.add(carbTower);

      const airCleaner = createUzamAirCleanerGroup(airCleanerMat, chromeMat, aluMat, {
        scale: 0.94,
        snorkelYaw: 0.35,
      });
      airCleaner.position.set(0.02, 0.172, 0.11);
      bayStockCarbAirGroup.add(airCleaner);
      bayEngineGroup.add(bayStockCarbAirGroup);

      // B) 2× Weber 40 DCOE / Dellorto DHLA horizontal twin carbs + spun chrome trumpets + brass tops + fuel lines
      const bayTwinCarbGroup = new THREE.Group();
      bayTwinCarbGroup.visible = false;
      for (const pairX of [-0.075, 0.115]) {
        const carbBody = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.072, 0.088), aluMat);
        carbBody.position.set(pairX, 0.135, 0.155);
        bayTwinCarbGroup.add(carbBody);
        const topPlate = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.010, 0.055), brassMat);
        topPlate.position.set(pairX, 0.174, 0.152);
        bayTwinCarbGroup.add(topPlate);
        for (const dz of [-0.036, 0.036]) {
          const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.017, 0.056, 16, 1, true), chromeMat);
          stack.rotation.x = Math.PI / 2;
          stack.position.set(pairX + dz, 0.135, 0.222);
          bayTwinCarbGroup.add(stack);
          const bellLip = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.003, 6, 16), chromeMat);
          bellLip.position.set(pairX + dz, 0.135, 0.250);
          bayTwinCarbGroup.add(bellLip);
        }
      }
      const linkageRod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.32, 10), chromeMat);
      linkageRod.rotation.z = Math.PI / 2;
      linkageRod.position.set(0.02, 0.176, 0.155);
      bayTwinCarbGroup.add(linkageRod);
      const weberFuelLine = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.24, 8), htWireMat);
      weberFuelLine.rotation.z = Math.PI / 2;
      weberFuelLine.position.set(0.02, 0.178, 0.125);
      bayTwinCarbGroup.add(weberFuelLine);
      bayCantGroup.add(bayTwinCarbGroup);

      // C) 4-barrel ITB aluminum throttles + anodized red injectors/rail + flared velocity stacks
      const bayItbGroup = new THREE.Group();
      bayItbGroup.visible = false;
      for (let c = 0; c < 4; c += 1) {
        const rx = -0.13 + c * 0.10;
        const tb = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.018, 0.075, 14), aluMat);
        tb.rotation.x = Math.PI / 2;
        tb.position.set(rx, 0.132, 0.115);
        bayItbGroup.add(tb);
        const trumpet = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.019, 0.068, 16, 1, true), chromeMat);
        trumpet.rotation.x = Math.PI / 2;
        trumpet.position.set(rx, 0.132, 0.185);
        bayItbGroup.add(trumpet);
        const bellLip = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.003, 6, 16), brassMat);
        bellLip.position.set(rx, 0.132, 0.219);
        bayItbGroup.add(bellLip);
        const injector = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.028, 10), strutRedMat);
        injector.rotation.x = 0.65;
        injector.position.set(rx, 0.148, 0.098);
        bayItbGroup.add(injector);
      }
      const itbFuelRail = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.36, 12), htWireMat);
      itbFuelRail.rotation.z = Math.PI / 2;
      itbFuelRail.position.set(0.02, 0.158, 0.092);
      bayItbGroup.add(itbFuelRail);
      bayCantGroup.add(bayItbGroup);

      // D) Single-point EFI plenum + fuel rail + injectors + cone cold-air filter
      const bayEfiGroup = new THREE.Group();
      bayEfiGroup.visible = false;
      for (let c = 0; c < 4; c += 1) {
        const rx = -0.13 + c * 0.10;
        const runner = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.088, 10), aluMat);
        runner.rotation.x = Math.PI / 2;
        runner.position.set(rx, 0.128, 0.11);
        bayEfiGroup.add(runner);
        const inj = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.026, 8), siliconeBlueMat);
        inj.rotation.x = 0.55;
        inj.position.set(rx, 0.150, 0.115);
        bayEfiGroup.add(inj);
      }
      const efiPlenum = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.36, 16), aluMat);
      efiPlenum.rotation.z = Math.PI / 2;
      efiPlenum.position.set(0.02, 0.134, 0.168);
      bayEfiGroup.add(efiPlenum);
      const efiRail = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 10), chromeMat);
      efiRail.rotation.z = Math.PI / 2;
      efiRail.position.set(0.02, 0.158, 0.115);
      bayEfiGroup.add(efiRail);
      const efiFilterCone = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.044, 0.085, 16), strutRedMat);
      efiFilterCone.rotation.z = Math.PI / 2;
      efiFilterCone.position.set(-0.20, 0.134, 0.168);
      bayEfiGroup.add(efiFilterCone);
      bayCantGroup.add(bayEfiGroup);

      // Cast-iron exhaust manifold & stamped pre-heat shroud (-Z passenger side) vs distinct 4-2-1 Tri-Y & 4-1 headers
      const exhShroud = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.062, 0.048), exhaustShieldMat);
      exhShroud.position.set(0.02, 0.105, -0.118);
      bayCantGroup.add(exhShroud);

      const bayHeader421Group = new THREE.Group();
      bayHeader421Group.visible = false;
      for (const pair of [
        { ports: [-0.13, 0.17], secZ: -0.152 },
        { ports: [-0.03, 0.07], secZ: -0.132 },
      ]) {
        const mergeX = (pair.ports[0] + pair.ports[1]) * 0.5;
        for (const rx of pair.ports) {
          const c421 = new THREE.CatmullRomCurve3([
            new THREE.Vector3(rx, 0.118, -0.085),
            new THREE.Vector3(rx * 0.9, 0.095, pair.secZ),
            new THREE.Vector3(mergeX, 0.048, pair.secZ),
            new THREE.Vector3(0.09, -0.02, -0.145),
          ]);
          bayHeader421Group.add(new THREE.Mesh(new THREE.TubeGeometry(c421, 14, 0.012, 8, false), headerBronzeMat));
        }
      }
      bayCantGroup.add(bayHeader421Group);

      const bayHeader41Group = new THREE.Group();
      bayHeader41Group.visible = false;
      for (let c = 0; c < 4; c += 1) {
        const rx = -0.13 + c * 0.10;
        const headerCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(rx, 0.118, -0.085),
          new THREE.Vector3(rx * 0.85, 0.095, -0.155),
          new THREE.Vector3(0.08, -0.01, -0.148),
        ]);
        bayHeader41Group.add(
          new THREE.Mesh(new THREE.TubeGeometry(headerCurve, 12, 0.0135, 8, false), chromeMat)
        );
      }
      bayCantGroup.add(bayHeader41Group);

      // Distributor on lower front-right (-Z) + 4 red HT leads to angled spark plugs
      const distCap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.048, 18), distCapMat);
      distCap.position.set(-0.14, 0.025, -0.165);
      distCap.rotation.x = -0.35;
      bayEngineGroup.add(distCap);

      for (let c = 0; c < 4; c += 1) {
        const cx = -0.13 + c * 0.10;
        const wireCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.14, 0.048, -0.175),
          new THREE.Vector3(cx * 0.7, 0.115, -0.165),
          new THREE.Vector3(cx, 0.095, -0.105),
        ]);
        bayEngineGroup.add(new THREE.Mesh(new THREE.TubeGeometry(wireCurve, 10, 0.0042, 6, false), htWireMat));
      }

      const ignCoil = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.08, 16), trimMat);
      ignCoil.position.set(0.18, 0.08, -0.35);
      bayShellGroup.add(ignCoil);

      // Central high-tension coil-to-distributor lead & vacuum brake booster line
      const coilLeadCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.18, 0.122, -0.35),
        new THREE.Vector3(0.03, 0.135, -0.29),
        new THREE.Vector3(-0.14, 0.052, -0.175),
      ]);
      bayEngineGroup.add(new THREE.Mesh(new THREE.TubeGeometry(coilLeadCurve, 14, 0.0046, 6, false), htWireMat));

      const boosterVacCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.32, 0.145, 0.245),
        new THREE.Vector3(0.28, 0.185, 0.18),
        new THREE.Vector3(0.16, 0.175, 0.145),
      ]);
      bayShellGroup.add(new THREE.Mesh(new THREE.TubeGeometry(boosterVacCurve, 12, 0.0065, 8, false), hoseMat));

      // Alternator Г-250 (lower front-right) + Thermostat + Curved Hoses + Yellow 6-Blade Fan + V-Belt
      const bayAlternator = createAlternatorAssembly(aluMat, trimMat, batteryYellowMat, 0.92);
      bayAlternator.position.set(-0.19, 0.005, -0.15);
      bayEngineGroup.add(bayAlternator);

      const thermoNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.048, 14), aluMat);
      thermoNeck.position.set(-0.21, 0.135, -0.025);
      bayEngineGroup.add(thermoNeck);

      const upperHoseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.32, 0.17, -0.06),
        new THREE.Vector3(-0.26, 0.175, -0.045),
        new THREE.Vector3(-0.21, 0.145, -0.025),
      ]);
      const upperHoseMesh = new THREE.Mesh(new THREE.TubeGeometry(upperHoseCurve, 12, 0.016, 10, false), hoseMat);
      bayEngineGroup.add(upperHoseMesh);

      const lowerHoseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.32, -0.06, -0.08),
        new THREE.Vector3(-0.26, -0.04, -0.09),
        new THREE.Vector3(-0.21, 0.02, -0.07),
      ]);
      const lowerHoseMesh = new THREE.Mesh(new THREE.TubeGeometry(lowerHoseCurve, 10, 0.015, 10, false), hoseMat);
      bayEngineGroup.add(lowerHoseMesh);

      const bayFanGroup = createCoolingFanGroup(6, 0.115, yellowFanMat, aluMat);
      bayFanGroup.position.set(-0.275, 0.045, -0.015);
      bayEngineGroup.add(bayFanGroup);

      const bayBeltCurve = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(-0.258, -0.042, -0.015),
          new THREE.Vector3(-0.258, 0.05, -0.045),
          new THREE.Vector3(-0.258, 0.072, -0.015),
          new THREE.Vector3(-0.258, 0.01, -0.155),
          new THREE.Vector3(-0.258, -0.032, -0.065),
        ],
        true
      );
      bayEngineGroup.add(new THREE.Mesh(new THREE.TubeGeometry(bayBeltCurve, 28, 0.0045, 8, true), hoseMat));


      const izhBlueMat = new THREE.MeshPhysicalMaterial({
        color: 0x1e5c9a,
        roughness: 0.22,
        metalness: 0.35,
        clearcoat: 0.95,
      });
      const hubMedallionMat = new THREE.MeshStandardMaterial({
        color: 0x3b424c,
        roughness: 0.25,
        metalness: 0.78,
        envMapIntensity: 1.8,
      });
      const rubberMat = new THREE.MeshStandardMaterial({
        color: 0x111214,
        roughness: 0.94,
        metalness: 0.02,
      });
      const plateLampLensMat = new THREE.MeshBasicMaterial({ color: 0x22201b });
      const carDetailsMats = {
        chromeMat,
        rubberMat,
        trimMat,
        cabinMat,
        paintMat,
        seatLeatherMat,
        plateLampLensMat,
        izhBlueMat,
        hubMedallionMat,
      };

      // Mount 4 wheels independently using native tire sidewall/tread + sculpted 48-seg stamped steel dish / hubcap / alloy assembly
      const wheelPart = meshBundle.parts.find((p) => p.name === meshBundle.wheel);
      if (wheelPart) {
        const wGeos = buildPartGeometries(wheelPart, (propsRef.current.partStyles.rimR ?? 205) / 1000);
        wGeos[0].geo.computeBoundingBox();
        const center = wGeos[0].geo.boundingBox!.getCenter(new THREE.Vector3());

        const mirrorZ = (geo: THREE.BufferGeometry) => {
          const cloned = geo.clone();
          const p = cloned.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < p.count; i += 1) {
            p.setZ(i, -p.getZ(i));
          }
          const idx = cloned.index!.array as Uint16Array;
          for (let i = 0; i < idx.length; i += 3) {
            const tmp = idx[i + 1];
            idx[i + 1] = idx[i + 2];
            idx[i + 2] = tmp;
          }
          cloned.index!.needsUpdate = true;
          cloned.computeVertexNormals();
          return cloned;
        };

        const wheelOffsets = [
          { dx: 0, mir: false },
          { dx: 0, mir: true },
          { dx: WHEELBASE_M, mir: false },
          { dx: WHEELBASE_M, mir: true },
        ];
        for (const wOff of wheelOffsets) {
          const wRoot = new THREE.Group();
          const wx = wOff.dx + center.x;
          const wy = center.y;
          const wz = wOff.mir ? -center.z : center.z;
          for (const { srcGi, cls, geo } of wGeos) {
            // Skip native low-poly center dish/flange sub-groups (1, 4, 6) so sculpted 48-seg LatheGeometry wheel dish fits cleanly
            if (srcGi === 1 || srcGi === 4 || srcGi === 6) continue;
            const mat = matMap[cls] ?? trimMat;
            const wMesh = new THREE.Mesh(wOff.mir ? mirrorZ(geo) : geo, mat);
            wMesh.position.set(-center.x, -center.y, wOff.mir ? center.z : -center.z);
            if (!isSoftwareGl) wMesh.castShadow = true;
            wRoot.add(wMesh);
          }

          const zSign = wOff.mir ? -1 : 1;
          const isFrontWheel = wOff.dx === 0;
          let steerPivot: THREE.Group | undefined;
          if (isFrontWheel) {
            steerPivot = new THREE.Group();
            steerPivot.position.set(wx, wy, wz);
            steerPivot.add(wRoot);
            wheelGroupRoot.add(steerPivot);
            frontWheelSteerPivots.push(steerPivot);
          } else {
            wRoot.position.set(wx, wy, wz);
            wheelGroupRoot.add(wRoot);
          }

          const extraWheel = enhanceWheelAssembly(wRoot, zSign, rimMat, carDetailsMats, {
            isFront: isFrontWheel,
            steerPivot,
          });
          wheelSteelGroups.push(extraWheel.steelGroup);
          wheelAlloyGroups.push(extraWheel.alloyGroup);
          if (extraWheel.caliperGroup) caliperGroups.push(extraWheel.caliperGroup);
          hubCaps.push(extraWheel.hubCap);
          lugRings.push(extraWheel.lugRing);
          centerDustCaps.push(extraWheel.centerDustCap);
          wheelRoots.push(wRoot);
        }

        // 5th matching full-size car wheel stowed flat inside trunk spare-wheel well (syncs automatically with wheel tuning!)
        const spareRoot = new THREE.Group();
        for (const { srcGi, cls, geo } of wGeos) {
          if (srcGi === 1 || srcGi === 4 || srcGi === 6) continue;
          const mat = matMap[cls] ?? trimMat;
          const wMesh = new THREE.Mesh(geo, mat);
          wMesh.position.set(-center.x, -center.y, -center.z);
          spareRoot.add(wMesh);
        }
        const spareExtra = enhanceWheelAssembly(spareRoot, 1, rimMat, carDetailsMats, { isFront: false });
        wheelSteelGroups.push(spareExtra.steelGroup);
        wheelAlloyGroups.push(spareExtra.alloyGroup);
        hubCaps.push(spareExtra.hubCap);
        lugRings.push(spareExtra.lugRing);
        centerDustCaps.push(spareExtra.centerDustCap);
        // Rotate -90deg around X so +Z hubcap/rim face points straight UP (+Y) inside the well
        spareRoot.rotation.x = -Math.PI / 2;
        spareRoot.scale.set(0.90, 0.90, 0.72);
        spareWheelBuiltRoot = spareRoot;
      }

      const fasciaGroup = new THREE.Group();
      const makeRoundedRectShape = (w: number, h: number, r: number) => {
        const s = new THREE.Shape();
        const hw = w / 2;
        const hh = h / 2;
        s.moveTo(-hw + r, -hh);
        s.lineTo(hw - r, -hh);
        s.quadraticCurveTo(hw, -hh, hw, -hh + r);
        s.lineTo(hw, hh - r);
        s.quadraticCurveTo(hw, hh, hw - r, hh);
        s.lineTo(-hw + r, hh);
        s.quadraticCurveTo(-hw, hh, -hw, hh - r);
        s.lineTo(-hw, -hh + r);
        s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
        return s;
      };

      // Helper for smooth squircle/rounded-rectangle perimeter point at angle theta
      const evalRoundedLoop = (theta: number, hw: number, hh: number, r: number): [number, number] => {
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        const iw = Math.max(0.001, hw - r);
        const ih = Math.max(0.001, hh - r);
        // Superellipse blending straight sides with smooth rounded corners
        const p = 5.5;
        const scale = Math.pow(Math.pow(Math.abs(c), p) + Math.pow(Math.abs(s), p), -1 / p);
        const rx = c * scale;
        const ry = s * scale;
        return [
          clamp(rx * hw, -iw, iw) + (rx * hw - clamp(rx * hw, -iw, iw)),
          clamp(ry * hh, -ih, ih) + (ry * hh - clamp(ry * hh, -ih, ih)),
        ];
      };

      // Tapered inward-sloping chrome funnel bezel ("покатый переход" matching FG-140 photo)
      const createTaperedFunnelBezel = () => {
        const rings: { x: number; hw: number; hh: number; r: number }[] = [
          { x: -0.007, hw: 0.116, hh: 0.072, r: 0.025 },
          { x: -0.003, hw: 0.108, hh: 0.066, r: 0.023 },
          { x: 0.002, hw: 0.101, hh: 0.061, r: 0.020 },
          { x: 0.008, hw: 0.094, hh: 0.056, r: 0.018 },
          { x: 0.014, hw: 0.089, hh: 0.052, r: 0.017 },
          { x: 0.011, hw: 0.087, hh: 0.050, r: 0.016 },
          { x: 0.018, hw: 0.085, hh: 0.049, r: 0.015 },
        ];
        const segU = 56;
        const positions: number[] = [];
        const indices: number[] = [];
        for (let rIdx = 0; rIdx < rings.length; rIdx += 1) {
          const rg = rings[rIdx];
          for (let i = 0; i <= segU; i += 1) {
            const ang = (i / segU) * Math.PI * 2;
            const [lz, ly] = evalRoundedLoop(ang, rg.hw, rg.hh, rg.r);
            positions.push(rg.x, ly, lz);
          }
        }
        const stride = segU + 1;
        for (let rIdx = 0; rIdx < rings.length - 1; rIdx += 1) {
          for (let i = 0; i < segU; i += 1) {
            const a = rIdx * stride + i;
            const b = a + 1;
            const c = (rIdx + 1) * stride + i;
            const d = c + 1;
            indices.push(a, c, b, b, c, d);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return geo;
      };

      // True convex domed FG-140 glass lens with [0..1] optical UVs
      const createDomedLensGeometry = (hw: number, hh: number, bulge: number) => {
        const segU = 28;
        const segV = 20;
        const positions: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];
        const p = 5.0;
        for (let j = 0; j <= segV; j += 1) {
          const v = j / segV;
          const sv = v * 2 - 1;
          for (let i = 0; i <= segU; i += 1) {
            const u = i / segU;
            const su = u * 2 - 1;
            // Map square [-1, 1]^2 smoothly onto superellipse rounded-rectangle
            const radial = Math.max(Math.abs(su), Math.abs(sv));
            let wz = su * hw;
            let wy = sv * hh;
            if (radial > 1e-4) {
              const norm = Math.pow(Math.pow(Math.abs(su), p) + Math.pow(Math.abs(sv), p), 1 / p);
              const k = radial / norm;
              wz = su * k * hw;
              wy = sv * k * hh;
            }
            const r2 = clamp(su * su * 0.55 + sv * sv * 0.72, 0, 1);
            const lx = -bulge * (1 - r2);
            positions.push(lx, wy, wz);
            uvs.push(u, v);
          }
        }
        const stride = segU + 1;
        for (let j = 0; j < segV; j += 1) {
          for (let i = 0; i < segU; i += 1) {
            const a = j * stride + i;
            const b = a + 1;
            const c = (j + 1) * stride + i;
            const d = c + 1;
            indices.push(a, b, d, a, d, c);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return geo;
      };

      const bezelGeo = createTaperedFunnelBezel();
      const rectLensGeo = computeUVTangentsSafe(createDomedLensGeometry(0.088, 0.052, 0.015));
      const screwGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 0.004, 12);
      screwGeo.rotateZ(Math.PI / 2);

      // Rectangular superellipse parabolic reflector dish matching FG-140 bezel aperture (zero side crescents!)
      const createRectReflectorGeometry = () => {
        const rings: { x: number; scale: number; uvR: number }[] = [
          { x: -0.002, scale: 1.0, uvR: 0.5 },
          { x: 0.008, scale: 0.84, uvR: 0.4 },
          { x: 0.019, scale: 0.64, uvR: 0.28 },
          { x: 0.029, scale: 0.42, uvR: 0.16 },
          { x: 0.036, scale: 0.2, uvR: 0.06 },
          { x: 0.039, scale: 0.02, uvR: 0.0 },
        ];
        const segU = 48;
        const positions: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];
        for (let rIdx = 0; rIdx < rings.length; rIdx += 1) {
          const rg = rings[rIdx];
          for (let i = 0; i <= segU; i += 1) {
            const ang = (i / segU) * Math.PI * 2;
            const [lz, ly] = evalRoundedLoop(ang, 0.091 * rg.scale, 0.055 * rg.scale, 0.016 * rg.scale);
            positions.push(rg.x, ly, lz);
            uvs.push(0.5 + Math.cos(ang) * rg.uvR, 0.5 + Math.sin(ang) * rg.uvR);
          }
        }
        const stride = segU + 1;
        for (let rIdx = 0; rIdx < rings.length - 1; rIdx += 1) {
          for (let i = 0; i < segU; i += 1) {
            const a = rIdx * stride + i;
            const b = a + 1;
            const c = (rIdx + 1) * stride + i;
            const d = c + 1;
            indices.push(a, b, d, a, d, c);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return geo;
      };
      const reflectorGeo = createRectReflectorGeometry();

      const h4CollarGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.01, 20);
      h4CollarGeo.rotateZ(Math.PI / 2);
      const h4GlassGeo = new THREE.CylinderGeometry(0.0062, 0.0062, 0.017, 16);
      h4GlassGeo.rotateZ(Math.PI / 2);
      const h4TipGeo = new THREE.SphereGeometry(0.0062, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
      h4TipGeo.rotateZ(Math.PI / 2);
      const h4CoreGeo = new THREE.CylinderGeometry(0.0044, 0.0044, 0.011, 14);
      h4CoreGeo.rotateZ(Math.PI / 2);

      // Universal matte-black (#121212) blind backing across entire front fascia bay (zero paint or sky bleed!)
      const blindBackFullGroup = new THREE.Group();
      blindBackFullGroup.visible = false;
      const blindRearWall = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.254, 1.460), blindBackMat);
      blindRearWall.position.set(-1.922, 0.620, 0);
      blindBackFullGroup.add(blindRearWall);
      const blindCenterBaffle = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.246, 0.810), blindBackMat);
      blindCenterBaffle.position.set(-1.983, 0.620, 0);
      blindBackFullGroup.add(blindCenterBaffle);
      const blindTopSeal = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.012, 1.460), blindBackMat);
      blindTopSeal.position.set(-1.943, 0.741, 0);
      blindBackFullGroup.add(blindTopSeal);
      const blindBotSeal = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.012, 1.460), blindBackMat);
      blindBotSeal.position.set(-1.943, 0.499, 0);
      blindBackFullGroup.add(blindBotSeal);
      for (const zSide of [-1, 1]) {
        const blindSideWall = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.244, 0.024), blindBackMat);
        blindSideWall.position.set(-1.946, 0.620, zSide * 0.714);
        blindBackFullGroup.add(blindSideWall);
      }
      fasciaGroup.add(blindBackFullGroup);

      // Recessed #121212 backing strictly behind the native 1973 chrome grille ribs (keeps 1973 front geometry untouched)
      const blindBackCenterMesh = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.236, 0.760), blindBackMat);
      blindBackCenterMesh.position.set(-1.984, 0.622, 0);
      fasciaGroup.add(blindBackCenterMesh);

      // Matte-black (#181818) FER surround mask for cross-pairings with non-classic grilles
      const ferMaskShape = makeRoundedRectShape(0.234, 0.248, 0.008);
      ferMaskShape.holes.push(makeRoundedRectShape(0.214, 0.134, 0.020));
      const ferMaskGeo = new THREE.ExtrudeGeometry(ferMaskShape, {
        depth: 0.046,
        bevelEnabled: false,
        curveSegments: 20,
      });
      ferMaskGeo.rotateY(Math.PI / 2);

      // Round 7" FG-140 lens & matte-black mask (1982 IZH-21251): strictly #181818 base, deep #121212 well, slim chrome ring, fluted round glass
      const roundMaskShape = makeRoundedRectShape(0.188, 0.248, 0.006);
      const roundHolePath = new THREE.Path();
      roundHolePath.absarc(0, 0, 0.077, 0, Math.PI * 2, true);
      roundMaskShape.holes.push(roundHolePath);
      const roundMaskGeo = new THREE.ExtrudeGeometry(roundMaskShape, {
        depth: 0.052,
        bevelEnabled: false,
        curveSegments: 32,
      });
      roundMaskGeo.rotateY(Math.PI / 2);

      const roundWellGeo = new THREE.CylinderGeometry(0.0782, 0.077, 0.032, 36, 1, true);
      roundWellGeo.rotateZ(Math.PI / 2);
      const roundRimGeo = new THREE.TorusGeometry(0.0772, 0.0038, 14, 48);
      roundRimGeo.rotateY(Math.PI / 2);
      const roundReflectorGeo = new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.002, 0.040),
          new THREE.Vector2(0.030, 0.032),
          new THREE.Vector2(0.056, 0.018),
          new THREE.Vector2(0.0765, 0.001),
        ],
        36
      );
      roundReflectorGeo.rotateZ(-Math.PI / 2);
      const roundLensRaw = new THREE.SphereGeometry(0.0765, 32, 20, 0, Math.PI * 2, 0, 0.52);
      roundLensRaw.rotateZ(Math.PI / 2);
      roundLensRaw.scale(0.42, 1, 1);
      // Planar Cartesian UVs so vertical Fresnel flutes run top-to-bottom cleanly instead of polar distortion
      const rlPos = roundLensRaw.attributes.position as THREE.BufferAttribute;
      const rlUv = new Float32Array(rlPos.count * 2);
      for (let i = 0; i < rlPos.count; i += 1) {
        rlUv[i * 2] = clamp(0.5 + rlPos.getZ(i) / (2 * 0.0765), 0.02, 0.98);
        rlUv[i * 2 + 1] = clamp(0.5 + rlPos.getY(i) / (2 * 0.0765), 0.02, 0.98);
      }
      roundLensRaw.setAttribute('uv', new THREE.BufferAttribute(rlUv, 2));
      const roundLensGeo = computeUVTangentsSafe(roundLensRaw);

      // Export Rally AZLK (Moskvitch-2140 style): wide horizontal rectangular headlamp touching fender outer edge with zero corner gap
      const rallyMaskShape = makeRoundedRectShape(0.280, 0.248, 0.006);
      rallyMaskShape.holes.push(makeRoundedRectShape(0.236, 0.136, 0.010));
      const rallyMaskGeo = new THREE.ExtrudeGeometry(rallyMaskShape, {
        depth: 0.084,
        bevelEnabled: false,
        curveSegments: 20,
      });
      rallyMaskGeo.rotateY(Math.PI / 2);

      const rallyInnerWellShape = makeRoundedRectShape(0.238, 0.138, 0.010);
      rallyInnerWellShape.holes.push(makeRoundedRectShape(0.228, 0.128, 0.008));
      const rallyInnerWellGeo = new THREE.ExtrudeGeometry(rallyInnerWellShape, {
        depth: 0.034,
        bevelEnabled: false,
        curveSegments: 16,
      });
      rallyInnerWellGeo.rotateY(Math.PI / 2);

      const rallyTrimShape = makeRoundedRectShape(0.242, 0.142, 0.010);
      rallyTrimShape.holes.push(makeRoundedRectShape(0.233, 0.133, 0.008));
      const rallyTrimGeo = new THREE.ExtrudeGeometry(rallyTrimShape, {
        depth: 0.008,
        bevelEnabled: false,
        curveSegments: 16,
      });
      rallyTrimGeo.rotateY(Math.PI / 2);
      const rallyLensGeo = computeUVTangentsSafe(createDomedLensGeometry(0.116, 0.066, 0.011));

      // Planar UV helper for bumper-mounted 2-sector Moskvitch-2140 turn/park lenses
      const createPlanarBoxLensGeo = (dx: number, dy: number, dz: number) => {
        const g = new THREE.BoxGeometry(dx, dy, dz);
        const p = g.attributes.position as THREE.BufferAttribute;
        const uvs = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i += 1) {
          uvs[i * 2] = clamp(0.5 + p.getZ(i) / Math.max(dz, 0.001), 0.02, 0.98);
          uvs[i * 2 + 1] = clamp(0.5 + p.getY(i) / Math.max(dy, 0.001), 0.02, 0.98);
        }
        g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        return computeUVTangentsSafe(g);
      };
      const bumperAmberLensGeo = createPlanarBoxLensGeo(0.010, 0.025, 0.068);
      const bumperParkLensGeo = createPlanarBoxLensGeo(0.010, 0.025, 0.060);

      const rectFerGroups: THREE.Group[] = [];
      const ferMaskMeshes: THREE.Mesh[] = [];
      const ferChromeInnerRims: THREE.Mesh[] = [];
      const round82Groups: THREE.Group[] = [];
      const rallyAzlkGroups: THREE.Group[] = [];
      const sideTransitionPanels: THREE.Mesh[] = [];
      const bumperSignalGroups: THREE.Group[] = [];
      const cornerSeps: THREE.Mesh[] = [];

      // Slim inner chrome rim for transitional black-FER look
      const ferInnerRimPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i += 1) {
        const ang = (i / 48) * Math.PI * 2;
        const [lz, ly] = evalRoundedLoop(ang, 0.092, 0.055, 0.017);
        ferInnerRimPts.push(new THREE.Vector3(0.007, ly, lz));
      }
      const ferInnerRimGeo = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(ferInnerRimPts, true),
        52,
        0.0032,
        6,
        true
      );

      for (const zSide of [-1, 1]) {
        const hlGroup = new THREE.Group();
        hlGroup.position.set(-2.008, 0.621, zSide * 0.504);
        hlGroup.rotation.y = zSide * 0.045;

        // 1) Rectangular FER / FG-122 assembly (1973 Chrome + Black FER)
        const rectFerGroup = new THREE.Group();
        const ferMaskMesh = new THREE.Mesh(ferMaskGeo, blackPlasticMat);
        ferMaskMesh.position.set(-0.012, 0, 0);
        ferMaskMesh.visible = false;
        rectFerGroup.add(ferMaskMesh);
        ferMaskMeshes.push(ferMaskMesh);

        const bezel = new THREE.Mesh(bezelGeo, ferBezelMat);
        rectFerGroup.add(bezel);

        const ferInnerRim = new THREE.Mesh(ferInnerRimGeo, chromeMat);
        ferInnerRim.visible = false;
        rectFerGroup.add(ferInnerRim);
        ferChromeInnerRims.push(ferInnerRim);

        const screwCoords: [number, number, number][] = [
          [0.005, 0.034, zSide * 0.092],
          [0.006, 0.0, zSide * 0.095],
          [0.005, -0.034, zSide * 0.092],
          [0.005, -0.058, 0],
        ];
        for (const [sx, sy, sz] of screwCoords) {
          const sc = new THREE.Mesh(screwGeo, chromeMat);
          sc.position.set(sx, sy, sz);
          rectFerGroup.add(sc);
        }

        const reflector = new THREE.Mesh(reflectorGeo, reflectorMat);
        reflector.position.set(0.016, 0, 0);
        rectFerGroup.add(reflector);

        const h4Collar = new THREE.Mesh(h4CollarGeo, chromeMat);
        h4Collar.position.set(0.036, 0, 0);
        rectFerGroup.add(h4Collar);
        const h4Core = new THREE.Mesh(h4CoreGeo, bulbMat);
        h4Core.position.set(0.024, 0, 0);
        rectFerGroup.add(h4Core);
        const h4Glass = new THREE.Mesh(h4GlassGeo, glassMat);
        h4Glass.position.set(0.023, 0, 0);
        rectFerGroup.add(h4Glass);
        const h4Tip = new THREE.Mesh(h4TipGeo, chromeMat);
        h4Tip.position.set(0.015, 0, 0);
        rectFerGroup.add(h4Tip);

        const lens = new THREE.Mesh(rectLensGeo, headMat);
        lens.position.set(0.011, 0, 0);
        lens.renderOrder = 6;
        rectFerGroup.add(lens);
        hlGroup.add(rectFerGroup);
        rectFerGroups.push(rectFerGroup);
        fasciaGroup.add(hlGroup);

        // 2) Round 7" FG-140 in solid #181818 mask + deep #121212 barrel + slim chrome ring (1982 IZH-21251)
        const round82Group = new THREE.Group();
        round82Group.visible = false;
        round82Group.position.set(-2.030, 0.621, zSide * 0.528);
        round82Group.rotation.y = zSide * 0.055;

        const roundMask = new THREE.Mesh(roundMaskGeo, blackPlasticMat);
        round82Group.add(roundMask);

        const roundWell = new THREE.Mesh(roundWellGeo, blindBackMat);
        roundWell.position.set(0.014, 0, 0);
        round82Group.add(roundWell);

        const roundRim = new THREE.Mesh(roundRimGeo, chromeMat);
        roundRim.position.set(-0.001, 0, 0);
        round82Group.add(roundRim);

        for (const sz of [-0.076, 0.076]) {
          const rSc = new THREE.Mesh(screwGeo, chromeMat);
          rSc.position.set(-0.001, 0.098, sz);
          round82Group.add(rSc);
        }

        const roundReflector = new THREE.Mesh(roundReflectorGeo, reflectorMat);
        roundReflector.position.set(0.006, 0, 0);
        round82Group.add(roundReflector);

        const rCollar = new THREE.Mesh(h4CollarGeo, chromeMat);
        rCollar.position.set(0.035, 0, 0);
        round82Group.add(rCollar);
        const rCore = new THREE.Mesh(h4CoreGeo, bulbMat);
        rCore.position.set(0.023, 0, 0);
        round82Group.add(rCore);
        const rGlass = new THREE.Mesh(h4GlassGeo, glassMat);
        rGlass.position.set(0.022, 0, 0);
        round82Group.add(rGlass);
        const rTip = new THREE.Mesh(h4TipGeo, chromeMat);
        rTip.position.set(0.014, 0, 0);
        round82Group.add(rTip);

        const roundLens = new THREE.Mesh(roundLensGeo, headMat);
        roundLens.position.set(0.026, 0, 0);
        roundLens.renderOrder = 6;
        round82Group.add(roundLens);
        fasciaGroup.add(round82Group);
        round82Groups.push(round82Group);

        // 3) Export Rally AZLK wide horizontal rectangular headlamps (touching outer fender edges cleanly)
        const rallyAzlkGroup = new THREE.Group();
        rallyAzlkGroup.visible = false;
        rallyAzlkGroup.position.set(-2.024, 0.620, zSide * 0.580);
        rallyAzlkGroup.rotation.y = zSide * 0.065;

        const rMask = new THREE.Mesh(rallyMaskGeo, blackPlasticMat);
        rallyAzlkGroup.add(rMask);

        const rWell = new THREE.Mesh(rallyInnerWellGeo, blindBackMat);
        rWell.position.set(0.002, 0, 0);
        rallyAzlkGroup.add(rWell);

        const rTrim = new THREE.Mesh(rallyTrimGeo, chromeMat);
        rTrim.position.set(-0.003, 0, 0);
        rallyAzlkGroup.add(rTrim);

        for (const [sy, sz] of [
          [0.096, -0.126],
          [0.096, 0.126],
          [-0.096, -0.126],
          [-0.096, 0.126],
        ] as [number, number][]) {
          const rs = new THREE.Mesh(screwGeo, chromeMat);
          rs.position.set(-0.002, sy, sz);
          rallyAzlkGroup.add(rs);
        }

        const rallyReflector = new THREE.Mesh(reflectorGeo, reflectorMat);
        rallyReflector.scale.set(1.0, 1.24, 1.29);
        rallyReflector.position.set(0.010, 0, 0);
        rallyAzlkGroup.add(rallyReflector);

        const rzCollar = new THREE.Mesh(h4CollarGeo, chromeMat);
        rzCollar.position.set(0.033, 0, 0);
        rallyAzlkGroup.add(rzCollar);
        const rzCore = new THREE.Mesh(h4CoreGeo, bulbMat);
        rzCore.position.set(0.021, 0, 0);
        rallyAzlkGroup.add(rzCore);
        const rzGlass = new THREE.Mesh(h4GlassGeo, glassMat);
        rzGlass.position.set(0.020, 0, 0);
        rallyAzlkGroup.add(rzGlass);
        const rzTip = new THREE.Mesh(h4TipGeo, chromeMat);
        rzTip.position.set(0.012, 0, 0);
        rallyAzlkGroup.add(rzTip);

        const rallyLens = new THREE.Mesh(rallyLensGeo, headMat);
        rallyLens.position.set(0.004, 0, 0);
        rallyLens.renderOrder = 6;
        rallyAzlkGroup.add(rallyLens);
        fasciaGroup.add(rallyAzlkGroup);
        rallyAzlkGroups.push(rallyAzlkGroup);

        // 4) Dynamic blind #181818 transition plate between center grille edge and headlamp mask (zero-gap fit)
        const sidePanel = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.248, 1.0), blackPlasticMat);
        sidePanel.visible = false;
        sidePanel.position.set(-2.012, 0.621, zSide * 0.38);
        sidePanel.rotation.y = zSide * 0.035;
        fasciaGroup.add(sidePanel);
        sideTransitionPanels.push(sidePanel);

        // 5) Moskvitch-2140 bumper-integrated 2-sector turn/park signal pod recessed flush inside AZLK rubber strip
        const bSigGroup = new THREE.Group();
        bSigGroup.visible = false;
        bSigGroup.position.set(-2.094, 0.439, zSide * 0.565);
        bSigGroup.rotation.y = zSide * 0.015;
        const bPod = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.032, 0.144), blackPlasticMat);
        bSigGroup.add(bPod);
        const bDiv = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.026, 0.005), blackPlasticMat);
        bDiv.position.set(-0.005, 0, 0);
        bSigGroup.add(bDiv);
        const bAmber = new THREE.Mesh(bumperAmberLensGeo, cornerAmberMat);
        bAmber.position.set(-0.005, 0, zSide * 0.036);
        bSigGroup.add(bAmber);
        const bPark = new THREE.Mesh(bumperParkLensGeo, cornerParkMat);
        bPark.position.set(-0.005, 0, -zSide * 0.032);
        bSigGroup.add(bPark);
        for (const sz of [-0.068, 0.068]) {
          const bs = new THREE.Mesh(screwGeo, chromeMat);
          bs.position.set(-0.009, 0, sz);
          bSigGroup.add(bs);
        }
        fasciaGroup.add(bSigGroup);
        bumperSignalGroups.push(bSigGroup);

        // Slim horizontal divider strip separating upper & lower corner lenses
        const cornerSep = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.005, 0.104), chromeMat);
        cornerSep.position.set(-2.012, 0.625, zSide * 0.672);
        cornerSep.rotation.y = zSide * 0.18;
        fasciaGroup.add(cornerSep);
        cornerSeps.push(cornerSep);
      }

      // Wrap-around chrome bumper side wing extensions (closes fender-to-wheel-arch corner cleanly on all models)
      const createBumperSideExtensionGeo = (zSign: number) => {
        const segX = 12;
        const segP = 6;
        const positions: number[] = [];
        const indices: number[] = [];
        for (let ix = 0; ix <= segX; ix += 1) {
          const u = ix / segX;
          const x = -1.840 + u * 0.096;
          const zOut = zSign * (0.762 - u * 0.011);
          const zIn = zSign * (0.736 - u * 0.004);
          const halfH = 0.036 * (1 - 0.16 * u);
          const yc = 0.440;
          const ring: [number, number][] = [
            [yc + halfH * 0.92, zIn],
            [yc + halfH, zSign * (Math.abs(zOut) - 0.010)],
            [yc + halfH * 0.62, zOut],
            [yc, zSign * (Math.abs(zOut) + 0.003)],
            [yc - halfH * 0.62, zOut],
            [yc - halfH, zSign * (Math.abs(zOut) - 0.010)],
            [yc - halfH * 0.92, zIn],
          ];
          for (const [py, pz] of ring) positions.push(x, py, pz);
        }
        const stride = segP + 1;
        for (let ix = 0; ix < segX; ix += 1) {
          for (let ip = 0; ip < segP; ip += 1) {
            const a = ix * stride + ip;
            const b = a + 1;
            const c = (ix + 1) * stride + ip;
            const d = c + 1;
            if (zSign > 0) indices.push(a, c, d, a, d, b);
            else indices.push(a, d, c, a, b, d);
          }
        }
        // Rounded closed chrome end-cap at x = -1.744 (just ahead of front wheel arch lip)
        const capBase = positions.length / 3;
        positions.push(-1.740, 0.440, zSign * 0.741);
        const lastRingStart = segX * stride;
        for (let ip = 0; ip < segP; ip += 1) {
          const a = lastRingStart + ip;
          const b = a + 1;
          if (zSign > 0) indices.push(a, capBase, b);
          else indices.push(a, b, capBase);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return geo;
      };
      for (const zSign of [-1, 1]) {
        fasciaGroup.add(new THREE.Mesh(createBumperSideExtensionGeo(zSign), chromeMat));
      }

      // Continuous AZLK Moskvitch-2140 matte-black rubber bumper strip hugging full front blade & side wraps
      const azlkBumperStripGroup = new THREE.Group();
      azlkBumperStripGroup.visible = false;
      {
        const halfContour: [number, number][] = [
          [-2.0945, 0.0],
          [-2.0945, 0.42],
          [-2.0940, 0.675],
          [-2.0908, 0.700],
          [-2.0790, 0.725],
          [-2.0580, 0.746],
          [-2.0300, 0.761],
          [-2.0010, 0.771],
          [-1.9665, 0.774],
          [-1.8895, 0.768],
          [-1.8155, 0.759],
          [-1.7475, 0.750],
        ];
        const fullCtrlPts: THREE.Vector3[] = [];
        for (let i = halfContour.length - 1; i >= 1; i -= 1) {
          fullCtrlPts.push(new THREE.Vector3(halfContour[i][0], 0.439, -halfContour[i][1]));
        }
        for (let i = 0; i < halfContour.length; i += 1) {
          fullCtrlPts.push(new THREE.Vector3(halfContour[i][0], 0.439, halfContour[i][1]));
        }
        const stripCurve = new THREE.CatmullRomCurve3(fullCtrlPts, false, 'centripetal', 0.25);
        const stripSamples = stripCurve.getSpacedPoints(80);
        const prof: [number, number][] = [
          [-0.005, 0.0175],
          [0.0075, 0.0145],
          [0.0075, -0.0145],
          [-0.005, -0.0175],
        ];
        const sPos: number[] = [];
        const sIdx: number[] = [];
        for (let i = 0; i < stripSamples.length; i += 1) {
          const p = stripSamples[i];
          const pPrev = stripSamples[Math.max(0, i - 1)];
          const pNext = stripSamples[Math.min(stripSamples.length - 1, i + 1)];
          const tx = pNext.x - pPrev.x;
          const tz = pNext.z - pPrev.z;
          // Tangent runs from -Z side -> front -> +Z side, so outward normal in XZ is (-tz, tx)
          const nLen = Math.hypot(tx, tz) || 1;
          const nx = -tz / nLen;
          const nz = tx / nLen;
          for (const [nOff, yOff] of prof) {
            sPos.push(p.x + nx * nOff, 0.439 + yOff, p.z + nz * nOff);
          }
        }
        const ringN = prof.length;
        for (let i = 0; i < stripSamples.length - 1; i += 1) {
          for (let j = 0; j < ringN; j += 1) {
            const jNext = (j + 1) % ringN;
            const a = i * ringN + j;
            const b = i * ringN + jNext;
            const c = (i + 1) * ringN + j;
            const d = (i + 1) * ringN + jNext;
            sIdx.push(a, b, d, a, d, c);
          }
        }
        // End caps at both wheel-arch tips
        sIdx.push(0, 3, 2, 0, 2, 1);
        const endBase = (stripSamples.length - 1) * ringN;
        sIdx.push(endBase, endBase + 1, endBase + 2, endBase, endBase + 2, endBase + 3);
        const stripGeo = new THREE.BufferGeometry();
        stripGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
        stripGeo.setIndex(sIdx);
        stripGeo.computeVertexNormals();
        azlkBumperStripGroup.add(new THREE.Mesh(stripGeo, blackPlasticMat));
      }
      fasciaGroup.add(azlkBumperStripGroup);

      // Authentic lower front valance ("фартук") 4 stamped stiffening ribs & recessed intake louvers (matching 1973/1982 photos)
      const apronRibsGroup = new THREE.Group();
      {
        const evalApronPoint = (t: number): { x: number; y: number } => {
          const omt = 1 - t;
          return {
            x: omt * omt * -1.868 + 2 * omt * t * -1.932 + t * t * -1.964,
            y: omt * omt * 0.281 + 2 * omt * t * 0.333 + t * t * 0.385,
          };
        };
        const apronNx = -0.735;
        const apronNy = -0.678;

        // Dark recessed intake backing pocket sitting 2mm proud of Chassis[1] flat valance
        const slotSteps = 10;
        const slotPos: number[] = [];
        const slotIdx: number[] = [];
        for (let i = 0; i <= slotSteps; i += 1) {
          const t = 0.06 + (i / slotSteps) * 0.84;
          const pt = evalApronPoint(t);
          const x = pt.x + apronNx * 0.002;
          const y = pt.y + apronNy * 0.002;
          slotPos.push(x, y, -0.192, x, y, 0.192);
        }
        for (let i = 0; i < slotSteps; i += 1) {
          const a = i * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          slotIdx.push(a, b, d, a, d, c);
        }
        const slotGeo = new THREE.BufferGeometry();
        slotGeo.setAttribute('position', new THREE.Float32BufferAttribute(slotPos, 3));
        slotGeo.setIndex(slotIdx);
        slotGeo.computeVertexNormals();
        apronRibsGroup.add(new THREE.Mesh(slotGeo, blindBackMat));

        // 4 stamped body-painted ribs + 2 outer louver cheek ribs
        const buildApronRibGeo = (zCenter: number, halfW: number, peakH: number) => {
          const segT = 12;
          const segW = 6;
          const rPos: number[] = [];
          const rIdx: number[] = [];
          for (let it = 0; it <= segT; it += 1) {
            const u = it / segT;
            const t = 0.04 + u * 0.90;
            const pt = evalApronPoint(t);
            const envT = Math.sin(u * Math.PI);
            for (let iw = 0; iw <= segW; iw += 1) {
              const s = (iw / segW) * 2 - 1;
              const ridge = Math.max(0, 1 - s * s);
              const off = 0.001 + peakH * envT * ridge;
              rPos.push(pt.x + apronNx * off, pt.y + apronNy * off, zCenter + s * halfW);
            }
          }
          const stride = segW + 1;
          for (let it = 0; it < segT; it += 1) {
            for (let iw = 0; iw < segW; iw += 1) {
              const a = it * stride + iw;
              const b = a + 1;
              const c = (it + 1) * stride + iw;
              const d = c + 1;
              rIdx.push(a, b, d, a, d, c);
            }
          }
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
          geo.setIndex(rIdx);
          geo.computeVertexNormals();
          return geo;
        };

        for (const [rz, rHalfW, rPeak] of [
          [-0.194, 0.015, 0.008],
          [-0.135, 0.017, 0.012],
          [-0.045, 0.017, 0.012],
          [0.045, 0.017, 0.012],
          [0.135, 0.017, 0.012],
          [0.194, 0.015, 0.008],
        ] as [number, number, number][]) {
          const ribMesh = new THREE.Mesh(buildApronRibGeo(rz, rHalfW, rPeak), paintMat);
          paintMeshes.push(ribMesh);
          apronRibsGroup.add(ribMesh);
        }
      }
      fasciaGroup.add(apronRibsGroup);

      // Compound-curved full-height rear panel builder (zero Z-fighting, exact rear fender curve)
      const rearPocketFrontX = (zAbs: number) =>
        2.060 - 0.003 * Math.pow(clamp((zAbs - 0.38) / 0.27, 0, 1), 1.5);

      const createCurvedRearBox = (
        zSide: number,
        zIn: number,
        zOut: number,
        yBot: number,
        yTop: number,
        rTop: number,
        rBot: number,
        xBack: number,
        xFrontOffset: number,
        bulge: number
      ) => {
        const segU = 22;
        const segV = 12;
        const positions: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];

        const evalPanelXY = (u: number, v: number): { y: number; z: number; xFront: number } => {
          const zA = zIn + (zOut - zIn) * (zSide > 0 ? 1 - u : u);
          const yA = yBot + (yTop - yBot) * v;
          const rCur = v > 0.5 ? rTop : rBot;
          const halfZ = (zOut - zIn) / 2;
          const halfY = (yTop - yBot) / 2;
          const midZ = (zIn + zOut) / 2;
          const midY = (yBot + yTop) / 2;
          const dz = Math.max(0, Math.abs(zA - midZ) - (halfZ - rCur));
          const dy = Math.max(0, Math.abs(yA - midY) - (halfY - rCur));
          let clampedZ = zA;
          let clampedY = yA;
          if (dz > 0 && dy > 0 && rCur > 0.0005) {
            const dist = Math.hypot(dz, dy);
            if (dist > rCur) {
              const s = rCur / dist;
              clampedZ = midZ + Math.sign(zA - midZ) * (halfZ - rCur + dz * s);
              clampedY = midY + Math.sign(yA - midY) * (halfY - rCur + dy * s);
            }
          }
          const su = u * 2 - 1;
          const sv = v * 2 - 1;
          const dome = bulge * Math.max(0, 1 - su * su * 0.65 - sv * sv * 0.65);
          return {
            y: clampedY,
            z: zSide * clampedZ,
            xFront: rearPocketFrontX(clampedZ) + xFrontOffset + dome,
          };
        };

        // Front UV face grid
        for (let j = 0; j <= segV; j += 1) {
          const v = j / segV;
          for (let i = 0; i <= segU; i += 1) {
            const u = i / segU;
            const pt = evalPanelXY(u, v);
            positions.push(pt.xFront, pt.y, pt.z);
            uvs.push(u, v);
          }
        }
        const stride = segU + 1;
        for (let j = 0; j < segV; j += 1) {
          for (let i = 0; i < segU; i += 1) {
            const a = j * stride + i;
            const b = a + 1;
            const c = (j + 1) * stride + i;
            const d = c + 1;
            indices.push(a, c, d, a, d, b);
          }
        }

        // Side skirt extruded cleanly back to xBack inside pocket
        const perim: { u: number; v: number }[] = [];
        for (let i = 0; i < segU; i += 1) perim.push({ u: i / segU, v: 0 });
        for (let j = 0; j < segV; j += 1) perim.push({ u: 1, v: j / segV });
        for (let i = segU; i > 0; i -= 1) perim.push({ u: i / segU, v: 1 });
        for (let j = segV; j > 0; j -= 1) perim.push({ u: 0, v: j / segV });

        const wallBase = positions.length / 3;
        for (let k = 0; k < perim.length; k += 1) {
          const pt = evalPanelXY(perim[k].u, perim[k].v);
          positions.push(pt.xFront, pt.y, pt.z);
          uvs.push(perim[k].u, perim[k].v);
          positions.push(xBack, pt.y, pt.z);
          uvs.push(perim[k].u, perim[k].v);
        }
        for (let k = 0; k < perim.length; k += 1) {
          const kNext = (k + 1) % perim.length;
          const f0 = wallBase + k * 2;
          const b0 = f0 + 1;
          const f1 = wallBase + kNext * 2;
          const b1 = f1 + 1;
          indices.push(f0, b0, b1, f0, b1, f1);
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return geo;
      };

      // Bright chrome center horizontal crossbar (1973 only) + ИЖ Saturn badge
      const centerGrilleBar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.02, 0.74), chromeMat);
      centerGrilleBar.position.set(-2.036, 0.625, 0);
      fasciaGroup.add(centerGrilleBar);

      const izhGridBadgeTex = makeIzhGridBadgeTexture();
      const izhBadgeGroup = new THREE.Group();
      const badgeRim = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.048, 0.048), chromeMat);
      badgeRim.position.set(-2.044, 0.625, 0);
      izhBadgeGroup.add(badgeRim);
      const badgeCore = new THREE.Mesh(
        new THREE.PlaneGeometry(0.038, 0.038),
        new THREE.MeshBasicMaterial({ map: izhGridBadgeTex })
      );
      badgeCore.position.set(-2.052, 0.625, 0);
      badgeCore.rotation.y = -Math.PI / 2;
      izhBadgeGroup.add(badgeCore);
      fasciaGroup.add(izhBadgeGroup);

      // 1982 IZH-21251 central ~45% matte-black vertical-rib grille (zero chrome crossbar!) + sport mesh overlay
      const black1982GrilleGroup = new THREE.Group();
      black1982GrilleGroup.visible = false;
      const b82Back = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.234, 0.634), blindBackMat);
      b82Back.position.set(-2.008, 0.620, 0);
      black1982GrilleGroup.add(b82Back);
      const b82Top = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.656), blackPlasticMat);
      b82Top.position.set(-2.026, 0.736, 0);
      black1982GrilleGroup.add(b82Top);
      const b82Bot = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.656), blackPlasticMat);
      b82Bot.position.set(-2.026, 0.504, 0);
      black1982GrilleGroup.add(b82Bot);
      for (const zPost of [-0.318, 0.318]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.246, 0.016), blackPlasticMat);
        post.position.set(-2.026, 0.620, zPost);
        black1982GrilleGroup.add(post);
      }
      for (let rIdx = 0; rIdx < 25; rIdx += 1) {
        const rz = -0.296 + rIdx * 0.0247;
        const archX = -0.004 * (1 - Math.pow(rz / 0.32, 2));
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.220, 0.0065), blackPlasticMat);
        rib.position.set(-2.026 + archX, 0.620, rz);
        black1982GrilleGroup.add(rib);
      }
      const b82MidBand = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.024, 0.634), blackPlasticMat);
      b82MidBand.position.set(-2.024, 0.620, 0);
      black1982GrilleGroup.add(b82MidBand);
      const b82BadgePad = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.052, 0.054), blackPlasticMat);
      b82BadgePad.position.set(-2.032, 0.620, 0);
      black1982GrilleGroup.add(b82BadgePad);
      const black1982MeshOverlay = new THREE.Group();
      black1982MeshOverlay.visible = false;
      for (const my of [0.54, 0.58, 0.62, 0.66, 0.70]) {
        const mWire = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.0045, 0.628), blackPlasticMat);
        mWire.position.set(-2.031, my, 0);
        black1982MeshOverlay.add(mWire);
      }
      black1982GrilleGroup.add(black1982MeshOverlay);
      fasciaGroup.add(black1982GrilleGroup);

      // Export AZLK (Moskvitch-2140 style) wide horizontal-slat grille (6 sparse slats) + unstretched centered AZLK badge
      const azlkBadgeTex = makeAzlkBadgeTexture();
      const azlkGrilleGroup = new THREE.Group();
      azlkGrilleGroup.visible = false;
      const azlkBaseW = AZLK_GRILLE_BASE_HALF_WIDTH * 2;
      const azlkBack = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.236, azlkBaseW - 0.016), blindBackMat);
      azlkBack.position.set(-2.012, 0.620, 0);
      azlkGrilleGroup.add(azlkBack);
      for (let sIdx = 0; sIdx < 6; sIdx += 1) {
        const sy = 0.530 + sIdx * 0.036;
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.010, azlkBaseW - 0.012), blackPlasticMat);
        slat.position.set(-2.027, sy, 0);
        azlkGrilleGroup.add(slat);
      }
      const azlkFrameTop = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.014, azlkBaseW), blackPlasticMat);
      azlkFrameTop.position.set(-2.027, 0.736, 0);
      azlkGrilleGroup.add(azlkFrameTop);
      const azlkFrameBot = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.014, azlkBaseW), blackPlasticMat);
      azlkFrameBot.position.set(-2.027, 0.504, 0);
      azlkGrilleGroup.add(azlkFrameBot);
      for (const zDiv of [-(AZLK_GRILLE_BASE_HALF_WIDTH - 0.008), AZLK_GRILLE_BASE_HALF_WIDTH - 0.008]) {
        const divBar = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.246, 0.016), blackPlasticMat);
        divBar.position.set(-2.027, 0.620, zDiv);
        azlkGrilleGroup.add(divBar);
      }
      fasciaGroup.add(azlkGrilleGroup);

      const azlkBadgeGroup = new THREE.Group();
      azlkBadgeGroup.visible = false;
      const azlkBadgePlaque = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.026, 0.118), blackPlasticMat);
      azlkBadgePlaque.position.set(-2.038, 0.620, 0);
      azlkBadgeGroup.add(azlkBadgePlaque);
      const azlkBadgeFace = new THREE.Mesh(
        new THREE.PlaneGeometry(0.116, 0.024),
        new THREE.MeshBasicMaterial({ map: azlkBadgeTex })
      );
      azlkBadgeFace.position.set(-2.047, 0.620, 0);
      azlkBadgeFace.rotation.y = -Math.PI / 2;
      azlkBadgeGroup.add(azlkBadgeFace);
      fasciaGroup.add(azlkBadgeGroup);

      // Front license plate centered between bumper overiders
      const plateTex = makePlateTexture();
      const frontPlate = new THREE.Mesh(
        new THREE.PlaneGeometry(0.4, 0.095),
        new THREE.MeshBasicMaterial({ map: plateTex })
      );
      frontPlate.position.set(-2.096, 0.442, 0);
      frontPlate.rotation.y = -Math.PI / 2;
      fasciaGroup.add(frontPlate);

      // Authentic Exterior Trim matching 1973 photos: flush door/hood/tailgate shut-lines, roof drip rails, C-pillar vents & 3D cargo bay
      // (Sill-to-fender seam uses native flush geometry with zero protruding sillBridge!)
      const panelGapMat = new THREE.MeshStandardMaterial({
        color: 0x161412,
        roughness: 0.92,
        metalness: 0.05,
      });

      // Underside support prop rod (native double-sided hood skin renders body-colored sheetmetal cleanly with zero black strips)
      const hoodPropRod = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 1, 8), chromeMat);
      hoodPropRod.visible = false;
      carBodyGroup.add(hoodPropRod);

      // Matte dark-rubber trunk aperture weatherstrip mounted inside fixed body opening (clean closed seam & zero rim on open hatch)
      const bootOpeningContour: [number, number, number][] = [
        [1.318, 1.248, -0.553],
        [1.305, 1.263, -0.530],
        [1.301, 1.278, -0.468],
        [1.295, 1.310, -0.152],
        [1.291, 1.316, 0.0],
        [1.295, 1.310, 0.152],
        [1.301, 1.278, 0.468],
        [1.305, 1.263, 0.530],
        [1.318, 1.248, 0.553],
        [1.351, 1.221, 0.571],
        [1.436, 1.161, 0.578],
        [1.550, 1.083, 0.588],
        [1.692, 0.983, 0.601],
        [1.857, 0.896, 0.611],
        [1.972, 0.861, 0.625],
        [2.008, 0.804, 0.625],
        [2.025, 0.746, 0.625],
        [2.026, 0.746, 0.0],
        [2.025, 0.746, -0.625],
        [2.008, 0.804, -0.625],
        [1.972, 0.861, -0.625],
        [1.857, 0.896, -0.611],
        [1.692, 0.983, -0.601],
        [1.550, 1.083, -0.588],
        [1.436, 1.161, -0.578],
        [1.351, 1.221, -0.571],
        [1.318, 1.248, -0.553],
      ];
      const bootGasketCurve = new THREE.CatmullRomCurve3(
        bootOpeningContour.map(([x, y, z]) => new THREE.Vector3(x - 0.014, y - 0.010, z * 0.94))
      );
      carBodyGroup.add(new THREE.Mesh(new THREE.TubeGeometry(bootGasketCurve, 72, 0.0032, 5, false), panelGapMat));

      // Tailgate chrome push-button lock on native double-walled 3D boot_hi_ok
      const bootLockBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.014, 16), chromeMat);
      bootLockBezel.rotation.z = Math.PI / 2;
      bootLockBezel.position.set(2.002 - BOOT_HINGE.x, 0.838 - BOOT_HINGE.y, 0);
      bootPivot.add(bootLockBezel);

      // Body-colored Kombi cargo deck, recessed spare-wheel well & folding seat are built inside addRearBenchAndFuelHatch()

      // Twin telescopic hatch support struts anchored along C-pillar jambs
      const trunkStruts: { mesh: THREE.Mesh; zSign: number }[] = [];
      for (const zSign of [-1, 1]) {
        const strutMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 1, 8), trimMat);
        strutMesh.visible = false;
        carBodyGroup.add(strutMesh);
        trunkStruts.push({ mesh: strutMesh, zSign });
      }

      for (const zSign of [-1, 1]) {
        // Slim rear-corner quarter window air extractor louver tucked flush inside Object01.001 lower-rear corner
        const qVentGroup = new THREE.Group();
        qVentGroup.position.set(1.430, 0.966, zSign * 0.659);
        qVentGroup.rotation.x = zSign * -0.17;
        for (let s = 0; s < 3; s += 1) {
          const slat = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.042 - s * 0.008, 0.004), panelGapMat);
          slat.position.set(s * 0.015, -s * 0.004, 0);
          slat.rotation.z = -0.35;
          qVentGroup.add(slat);
        }
        fasciaGroup.add(qVentGroup);

        // Crisp hairline vertical door shut-lines along exact measured contours (only on fixed doors; driver door edge pivots cleanly)
        const shutLineContours: [number, number, number][][] = [
          // Front fender / front door shut-line continuing cleanly down to lower sill edge
          [
            [-0.723, 0.270, 0.7116],
            [-0.734, 0.312, 0.7336],
            [-0.742, 0.353, 0.7456],
            [-0.762, 0.432, 0.7646],
            [-0.769, 0.500, 0.7746],
            [-0.775, 0.607, 0.7786],
            [-0.772, 0.739, 0.7756],
            [-0.762, 0.814, 0.7736],
            [-0.747, 0.881, 0.7456],
            [-0.734, 0.936, 0.6866],
          ],
          // Front door / rear door center shut-line (B-pillar vertical gap)
          [
            [0.088, 0.353, 0.7476],
            [0.088, 0.502, 0.7786],
            [0.088, 0.610, 0.7856],
            [0.088, 0.739, 0.7806],
            [0.088, 0.811, 0.7746],
            [0.088, 0.890, 0.7376],
            [0.088, 0.965, 0.7006],
          ],
          // Rear door / rear quarter shut-line above wheel arch
          [
            [0.956, 0.601, 0.7806],
            [0.957, 0.692, 0.7806],
            [0.959, 0.793, 0.7766],
            [0.960, 0.858, 0.7486],
            [0.960, 0.934, 0.7076],
          ],
        ];
        for (const pts of shutLineContours) {
          const seamCurve = new THREE.CatmullRomCurve3(
            pts.map(([x, y, z]) => new THREE.Vector3(x, y, zSign * z))
          );
          const seamMesh = new THREE.Mesh(
            new THREE.TubeGeometry(seamCurve, 18, 0.0014, 5, false),
            panelGapMat
          );
          fasciaGroup.add(seamMesh);
        }

        // Iconic chrome roof rain-gutter drip rail (водосток крыши) proudly tracing exact outer Chassis roof edge
        const dripCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.548, 1.251, zSign * 0.651),
          new THREE.Vector3(-0.406, 1.381, zSign * 0.626),
          new THREE.Vector3(-0.204, 1.395, zSign * 0.634),
          new THREE.Vector3(0.044, 1.393, zSign * 0.647),
          new THREE.Vector3(0.458, 1.372, zSign * 0.648),
          new THREE.Vector3(0.816, 1.338, zSign * 0.649),
          new THREE.Vector3(1.022, 1.306, zSign * 0.651),
          new THREE.Vector3(1.188, 1.253, zSign * 0.656),
          new THREE.Vector3(1.242, 1.208, zSign * 0.662),
        ]);
        const dripRail = new THREE.Mesh(new THREE.TubeGeometry(dripCurve, 36, 0.0038, 8, false), chromeMat);
        fasciaGroup.add(dripRail);

        // Front door triangular vent-window (форточка) slanted chrome divider bar (attached to doorLfPivot on driver side)
        const ventBar = new THREE.Mesh(new THREE.BoxGeometry(0.0085, 0.33, 0.009), chromeMat);
        ventBar.rotation.z = 0.21;
        ventBar.rotation.x = zSign * -0.17;
        if (zSign > 0) {
          ventBar.position.set(-0.428 - DOOR_LF_HINGE.x, 1.142 - DOOR_LF_HINGE.y, 0.635 - DOOR_LF_HINGE.z);
          doorLfPivot.add(ventBar);
        } else {
          ventBar.position.set(-0.428, 1.142, zSign * 0.635);
          fasciaGroup.add(ventBar);
        }

        // Small orange fender side turn repeater near A-pillar
        const sideRepeater = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.018, 0.01), amberMat);
        sideRepeater.position.set(-0.91, 0.855, zSign * 0.772);
        fasciaGroup.add(sideRepeater);

        // Full-height compound-curved ФП-133 taillight assembly (rubber gasket, chrome bezel, amber upper, divider+screws, 3-cell red+cat's-eye)
        const rearGasket = new THREE.Mesh(
          createCurvedRearBox(zSign, 0.384, 0.650, 0.581, 0.724, 0.032, 0.032, 2.012, 0.002, 0.0),
          rubberMat
        );
        fasciaGroup.add(rearGasket);

        const rearChromeFrame = new THREE.Mesh(
          createCurvedRearBox(zSign, 0.389, 0.645, 0.586, 0.719, 0.028, 0.028, 2.022, 0.006, 0.001),
          chromeMat
        );
        fasciaGroup.add(rearChromeFrame);

        const rearUpperAmber = new THREE.Mesh(
          createCurvedRearBox(zSign, 0.395, 0.639, 0.656, 0.713, 0.022, 0.003, 2.036, 0.008, 0.005),
          tailAmberMat
        );
        fasciaGroup.add(rearUpperAmber);

        const rearMidDivider = new THREE.Mesh(
          createCurvedRearBox(zSign, 0.391, 0.643, 0.650, 0.655, 0.001, 0.001, 2.040, 0.011, 0.003),
          chromeMat
        );
        fasciaGroup.add(rearMidDivider);

        for (const sz of [0.399, 0.634]) {
          const tScrew = new THREE.Mesh(screwGeo, chromeMat);
          tScrew.position.set(rearPocketFrontX(sz) + 0.014, 0.6525, zSign * sz);
          fasciaGroup.add(tScrew);
        }

        const rearLowerRed = new THREE.Mesh(
          createCurvedRearBox(zSign, 0.395, 0.639, 0.592, 0.649, 0.003, 0.022, 2.036, 0.008, 0.005),
          tailRedMat
        );
        fasciaGroup.add(rearLowerRed);
      }

      // Slim rubber gasket & chrome perimeter frame around native driver-side (+Z) reverse light Chassis[8]
      const revBezelOuter = makeRoundedRectShape(0.096, 0.064, 0.014);
      revBezelOuter.holes.push(makeRoundedRectShape(0.082, 0.050, 0.010));
      const revBezelGeo = new THREE.ExtrudeGeometry(revBezelOuter, {
        depth: 0.008,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 2,
        curveSegments: 16,
      });
      revBezelGeo.rotateY(Math.PI / 2);
      const revGasketMesh = new THREE.Mesh(revBezelGeo, rubberMat);
      revGasketMesh.scale.set(1, 1.07, 1.07);
      revGasketMesh.position.set(2.033, 0.608, 0.285);
      fasciaGroup.add(revGasketMesh);
      const revChromeMesh = new THREE.Mesh(revBezelGeo, chromeMat);
      revChromeMesh.position.set(2.035, 0.608, 0.285);
      fasciaGroup.add(revChromeMesh);

      // Slim telescopic chrome radio antenna on right passenger front fender (-Z), matching real 1973 photos
      const antennaMast = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0038, 0.54, 10), chromeMat);
      antennaMast.position.set(-0.92, 1.24, -0.67);
      fasciaGroup.add(antennaMast);

      const driveshaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.5, 16), trimMat);
      driveshaft.rotation.z = Math.PI / 2;
      driveshaft.position.set(0.25, 0.28, 0);
      fasciaGroup.add(driveshaft);
      const rearDiff = new THREE.Mesh(new THREE.SphereGeometry(0.105, 20, 16), trimMat);
      rearDiff.position.set(1.01, 0.295, 0);
      fasciaGroup.add(rearDiff);

      // Enriched chrome window moldings, hood spine crease, cowl vent, rear bumper cushions/lamps, polished tailpipe, LHD interior, folding Kombi bench & hinged fuel filler hatch
      addChromeWindowAndBodyTrim(
        fasciaGroup,
        { bootPivot, bootHinge: BOOT_HINGE },
        { doorLfPivot, doorLfHinge: DOOR_LF_HINGE },
        carDetailsMats
      );
      addHoodAndCowlDetails(
        fasciaGroup,
        { hoodPivot, hoodHinge: HOOD_HINGE, paintMeshes },
        carDetailsMats
      );
      addRearBumperAndExhaustDetails(fasciaGroup, carDetailsMats);
      const cabinRefs = addInteriorCabinDetails(
        carBodyGroup,
        { doorLfPivot, doorLfHinge: DOOR_LF_HINGE },
        carDetailsMats
      );
      addWheelhouseAndValanceLiners(carBodyGroup, carDetailsMats);
      const styleExtras = addExteriorStyleExtras(carBodyGroup, carDetailsMats);
      const rearFuelRefs = addRearBenchAndFuelHatch(carBodyGroup, plateTex, carDetailsMats, paintMeshes);
      if (spareWheelBuiltRoot) {
        rearFuelRefs.spareWheelMount.add(spareWheelBuiltRoot);
      }

      const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8c1a, transparent: true, opacity: 0 });
      const cutoffFlameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.2, 10), flameMat);
      cutoffFlameMesh.rotation.z = -Math.PI / 2;
      cutoffFlameMesh.position.set(2.14, 0.341, -0.395);
      fasciaGroup.add(cutoffFlameMesh);

      carBodyGroup.add(fasciaGroup);

      // Animated 3D Windshield Wipers mounted along cowl base (parked cleanly horizontal on lower glass, only 2!)
      const WIPER_REST_ROT = -1.30;
      const wiperPivots: THREE.Group[] = [];
      const wiperCapGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.018, 12);
      for (const wz of [-0.24, 0.22]) {
        const wMount = new THREE.Group();
        wMount.position.set(-0.97, 1.022, wz);
        wMount.rotation.z = -0.76; // Align along windshield plane
        const cap = new THREE.Mesh(wiperCapGeo, chromeMat);
        cap.position.set(-0.006, 0.006, 0);
        wMount.add(cap);

        const arm = new THREE.Group();
        arm.rotation.x = WIPER_REST_ROT;
        const rod = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.31, 0.008), chromeMat);
        rod.position.set(0, 0.155, 0);
        arm.add(rod);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.25, 0.014), trimMat);
        blade.position.set(0.005, 0.235, 0);
        arm.add(blade);
        wMount.add(arm);
        carBodyGroup.add(wMount);
        wiperPivots.push(arm);
      }

      // Pooled 3D exhaust smoke puffs (8 puffs, zero GC per frame)
      interface SmokePuff {
        mesh: THREE.Mesh;
        mat: THREE.MeshBasicMaterial;
        age: number;
        life: number;
      }
      const smokePuffs: SmokePuff[] = [];
      const puffGeo = new THREE.SphereGeometry(0.06, 8, 8);
      for (let i = 0; i < 8; i += 1) {
        const pMat = new THREE.MeshBasicMaterial({
          color: 0xd1d5db,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        const pMesh = new THREE.Mesh(puffGeo, pMat);
        pMesh.visible = false;
        scene.add(pMesh);
        smokePuffs.push({ mesh: pMesh, mat: pMat, age: i * 0.12, life: 0.9 });
      }

      // Additive Soft Atmospheric Corona Blooms + Road Ground Beam Projection
      const headHaloTex = headCoronaTex;
      const parkHaloTex = makeGlowDiscTexture('rgba(255,244,210,0.62)', 'rgba(255,232,175,0.14)');
      const tailHaloTex = makeGlowDiscTexture('rgba(255,24,16,0.72)', 'rgba(195,8,8,0.18)');
      const roadPoolTex = makeHeadlightPoolTexture();

      const beamConeCanvas = document.createElement('canvas');
      beamConeCanvas.width = 64;
      beamConeCanvas.height = 128;
      const bcCtx = beamConeCanvas.getContext('2d')!;
      const bcGrad = bcCtx.createLinearGradient(0, 0, 0, 128);
      bcGrad.addColorStop(0, 'rgba(255,242,196,0.66)');
      bcGrad.addColorStop(0.42, 'rgba(255,232,168,0.24)');
      bcGrad.addColorStop(1, 'rgba(255,220,145,0)');
      bcCtx.fillStyle = bcGrad;
      bcCtx.fillRect(0, 0, 64, 128);
      const beamConeTex = new THREE.CanvasTexture(beamConeCanvas);
      beamConeTex.colorSpace = THREE.SRGBColorSpace;

      const frontHaloMat = new THREE.MeshBasicMaterial({
        map: headHaloTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const parkHaloMat = new THREE.MeshBasicMaterial({
        map: parkHaloTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const tailHaloMat = new THREE.MeshBasicMaterial({
        map: tailHaloTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const frontHalos: THREE.Mesh[] = [];
      const parkHalos: THREE.Mesh[] = [];
      const tailHalos: THREE.Mesh[] = [];

      const haloGeo = new THREE.PlaneGeometry(0.28, 0.16);
      const parkHaloGeo = new THREE.PlaneGeometry(0.09, 0.12);
      const tailHaloGeo = new THREE.PlaneGeometry(0.28, 0.15);

      for (const bz of [-0.504, 0.504]) {
        const fh = new THREE.Mesh(haloGeo, frontHaloMat);
        fh.rotation.y = -Math.PI / 2;
        fh.position.set(-2.025, 0.625, bz);
        fh.visible = false;
        carBodyGroup.add(fh);
        frontHalos.push(fh);
      }
      for (const pz of [-0.675, 0.675]) {
        const ph = new THREE.Mesh(parkHaloGeo, parkHaloMat);
        ph.rotation.y = -Math.PI / 2;
        ph.position.set(-2.022, 0.675, pz);
        ph.visible = false;
        carBodyGroup.add(ph);
        parkHalos.push(ph);
      }
      for (const tz of [-0.52, 0.52]) {
        const th = new THREE.Mesh(tailHaloGeo, tailHaloMat);
        th.rotation.y = Math.PI / 2;
        th.position.set(2.084, 0.62, tz);
        th.visible = false;
        carBodyGroup.add(th);
        tailHalos.push(th);
      }

      // Ground asphalt beam projection plane ahead of the front bumper
      const beamPoolMat = new THREE.MeshBasicMaterial({
        map: roadPoolTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const beamPoolMesh = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 5.4), beamPoolMat);
      beamPoolMesh.rotation.x = -Math.PI / 2;
      beamPoolMesh.position.set(-8.2, 0.024, 0);
      beamPoolMesh.visible = false;
      scene.add(beamPoolMesh);

      // Soft feathered volumetric headlight cones originating directly from headlight glass (y=0.621)
      const beamConeMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: beamConeTex },
          uOpacity: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vViewNorm;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            vViewNorm = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPosition.xyz);
            gl_Position = projectionMatrix * mvPosition;
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vViewNorm;
          varying vec3 vViewDir;
          void main() {
            vec4 tex = texture2D(uMap, vUv);
            float coneEdge = pow(clamp(abs(dot(normalize(vViewNorm), normalize(vViewDir))), 0.0, 1.0), 1.65);
            gl_FragColor = vec4(tex.rgb, tex.a * coneEdge * uOpacity);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const beamCones: THREE.Mesh[] = [];
      const coneGeo = new THREE.CylinderGeometry(0.072, 0.42, 2.55, 20, 1, true);
      coneGeo.translate(0, -1.275, 0); // Pivot sits cleanly at narrow headlight source end
      for (const bz of [-0.504, 0.504]) {
        const cone = new THREE.Mesh(coneGeo, beamConeMat);
        cone.rotation.z = -Math.PI / 2 - 0.055; // Slight downward dipped-beam pitch from headlight glass
        cone.position.set(-2.055, 0.621, bz);
        cone.visible = false;
        carBodyGroup.add(cone);
        beamCones.push(cone);
      }

      // Front headlamp SpotLight (GPU path)
      const headSpotL = !isSoftwareGl ? new THREE.SpotLight(0xfff0cc, 0, 22, Math.PI / 4, 0.45, 1.4) : null;
      if (headSpotL) {
        headSpotL.position.set(-2.05, 0.7, 0.45);
        headSpotL.target.position.set(-11, 0.15, 0.45);
        carBodyGroup.add(headSpotL);
        carBodyGroup.add(headSpotL.target);
      }

      const applyPaint = () => {
        const { bodyColorId: bcId, partStyles: ps } = propsRef.current;
        const bodyColor = BODY_COLORS.find((c) => c.id === bcId) ?? BODY_COLORS[0];
        const rgb = hexToLinearRgb(bodyColor.mid);

        for (const m of paintMeshes) {
          const pos = m.geometry.attributes.position as THREE.BufferAttribute;
          let col = m.geometry.attributes.color as THREE.BufferAttribute | undefined;
          if (!col || col.count !== pos.count) {
            col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
            m.geometry.setAttribute('color', col);
          }
          for (let i = 0; i < pos.count; i += 1) {
            col.setXYZ(i, rgb[0], rgb[1], rgb[2]);
          }
          col.needsUpdate = true;
        }
        if (ps.wheel === 'paint') {
          rimMat.color.set(bodyColor.mid);
        }
      };

      let rafId = 0;
      let timerId: number | null = null;
      let disposed = false;
      let prevT = performance.now();
      let dist = 0;
      let pitchSmooth = 0;
      let hoodAngleSmooth = 0;
      let bootAngleSmooth = 0;
      let doorAngleSmooth = 0;
      let benchFoldSmooth = 0;
      let spareAngleSmooth = 0;
      let fuelAngleSmooth = 0;
      let wheelSteerSmooth = 0;
      let wiperClock = -Math.PI / 2;
      let needsRender = true;

      const applySceneState = () => {
        const { env: envMode, suspDrop: dropId, lights: lg, partStyles: ps, bodyColorId: bcId, dynoRollers: dynoMode } =
          propsRef.current;
        const pal = ENV_PALETTES[envMode] ?? ENV_PALETTES.road;

        if (pal.bg === null) {
          scene.background = null;
          scene.fog = null;
        } else {
          scene.background = new THREE.Color(pal.bg);
          scene.fog = new THREE.Fog(pal.bg, pal.fogNear, pal.fogFar);
        }

        hemi.color.setHex(pal.hemiSky);
        hemi.groundColor.setHex(pal.hemiGround);
        hemi.intensity = pal.hemiInt;
        keyLight.color.setHex(pal.sunColor);
        keyLight.intensity = pal.sunInt;
        if (envMode === 'sunset') keyLight.position.set(-10, 2.8, -5.5);
        else if (envMode === 'box') keyLight.position.set(-5, 7, 5);
        else keyLight.position.set(-6, 8, 6);

        // Real workshop lamp ("переноска") & streetlamp illumination per environment
        const isBox = envMode === 'box';
        boxWorkLight.intensity = isBox ? 11.5 : 0;
        boxLampSpot.intensity = isBox ? 22.0 : 0;
        boxShopLight.intensity = isBox ? 3.2 : 0;
        nightStreetLight.intensity = envMode === 'night' ? 4.2 : 0;

        roadMat.color.setHex(envMode === 'road' || envMode === 'night' || envMode === 'rain' ? 0xffffff : pal.groundColor);
        roadMat.roughness =
          envMode === 'rain' ? 0.14 : envMode === 'studio' ? 0.28 : envMode === 'rollers' ? 0.36 : envMode === 'winter' ? 0.88 : 0.92;
        roadMat.metalness = envMode === 'studio' || envMode === 'rollers' ? 0.14 : envMode === 'rain' ? 0.18 : 0.02;
        roadMat.envMapIntensity = envMode === 'studio' || envMode === 'rollers' || envMode === 'rain' ? 1.45 : 0.35;
        rollersGroup.visible = envMode === 'rollers' || Boolean(dynoMode);
        for (const pe of paperEdgesMeshes) pe.visible = envMode === 'paper';
        envHandle.applyEnv(envMode, Boolean(dynoMode));

        const dropM = dropId === 'stock' ? 0 : 0.035;
        carBodyGroup.position.y = BODY_Y_OFFSET - dropM;

        const parkOn = lg.mode >= 1;
        const mainOn = lg.mode >= 2;
        const hi = mainOn && lg.beam === 'high';
        const isDarkEnv = envMode === 'night' || envMode === 'rain' || envMode === 'box' || envMode === 'rollers' || envMode === 'sunset';

        // True crisp ON/OFF switching across all exterior optical elements + bright silver daylight reflector shimmer
        reflectorMat.emissive.setHex(parkOn || mainOn ? 0xffe4a8 : 0x7c8a98);
        reflectorMat.emissiveIntensity = mainOn ? (hi ? 2.4 : 1.45) : parkOn ? 0.35 : 0.48;
        headMat.emissiveIntensity = mainOn ? (hi ? 1.0 : 0.6) : parkOn ? 0.14 : 0;
        bulbMat.emissiveIntensity = mainOn ? (hi ? 6.5 : 3.8) : parkOn ? 0.8 : 0;
        amberMat.emissiveIntensity = parkOn ? 0.28 : 0;
        cornerAmberMat.emissiveIntensity = parkOn ? 0.18 : 0;
        tailAmberMat.emissiveIntensity = 0;
        cornerParkMat.emissiveIntensity = parkOn ? (mainOn ? 0.52 : 0.72) : 0;
        plateLampLensMat.color.setHex(parkOn ? 0xfff1c9 : 0x22201b);

        const brakingNow = (liveRef.current.pedalBrake || 0) > 0.04;
        const tailGlowInit = (parkOn ? 0.95 : 0) + (brakingNow ? 1.55 : 0);
        tailMat.emissiveIntensity = tailGlowInit;
        tailRedMat.emissiveIntensity = tailGlowInit;
        tailHaloMat.opacity = brakingNow ? 0.85 : parkOn ? 0.42 : 0;
        for (const th of tailHalos) th.visible = parkOn || brakingNow;

        const layout = computeFrontFasciaLayout(ps);
        const {
          isStock1973,
          isClassicGrille,
          isBlackOrMeshGrille,
          isAzlkGrille,
          isRound82,
          isBlackFer,
          isRallyAzlk,
          isDarkGrille,
          useBlackSpectacles,
        } = layout;

        // Restrained outer atmospheric lens corona & corner/bumper park glow (never hides the glass flutes)
        frontHaloMat.opacity = mainOn ? (hi ? 0.34 : 0.20) : 0;
        for (let i = 0; i < frontHalos.length; i += 1) {
          const fh = frontHalos[i];
          const zSign = i === 0 ? -1 : 1;
          fh.visible = mainOn;
          fh.position.z = zSign * layout.haloZ;
          fh.scale.setScalar(hi ? 1.18 : 0.96);
        }
        parkHaloMat.opacity = parkOn ? (mainOn ? 0.16 : 0.24) : 0;
        for (let i = 0; i < parkHalos.length; i += 1) {
          const ph = parkHalos[i];
          const zSign = i === 0 ? -1 : 1;
          ph.visible = parkOn;
          ph.position.set(layout.parkHaloPos.x, layout.parkHaloPos.y, zSign * layout.parkHaloPos.zAbs);
        }

        // Volumetric forward light cones & asphalt light pool projection
        beamConeMat.uniforms.uOpacity.value = mainOn ? (hi ? (isDarkEnv ? 0.24 : 0.14) : isDarkEnv ? 0.16 : 0.09) : 0;
        for (let i = 0; i < beamCones.length; i += 1) {
          const bc = beamCones[i];
          const zSign = i === 0 ? -1 : 1;
          bc.visible = mainOn;
          bc.position.z = zSign * layout.haloZ;
          bc.scale.set(1, hi ? 1.35 : 1.0, hi ? 1.15 : 1.0);
          bc.rotation.z = -Math.PI / 2 - (hi ? 0.012 : 0.065);
        }
        beamPoolMesh.visible = mainOn && envMode !== 'paper';
        beamPoolMat.opacity = mainOn ? (hi ? (isDarkEnv ? 0.88 : 0.48) : isDarkEnv ? 0.65 : 0.34) : 0;
        beamPoolMesh.scale.set(hi ? 1.32 : 1.0, 1, hi ? 1.12 : 1.0);
        beamPoolMesh.position.x = hi ? -10.2 : -8.2;

        if (headSpotL) {
          headSpotL.intensity = mainOn ? (hi ? 150 : 85) : 0;
        }

        const wStyle = WHEEL_STYLE_MAP[ps.wheel] ?? WHEEL_STYLE_MAP['izh-cap'];
        const bodyHex = (BODY_COLORS.find((c) => c.id === bcId) ?? BODY_COLORS[0]).mid;
        rimMat.color.set(ps.wheel === 'paint' ? bodyHex : wStyle.color);
        rimMat.metalness = wStyle.metalness;
        rimMat.roughness = wStyle.roughness;

        const isAlloy = ps.wheel === 'alloy';
        const showCaps = ps.wheel === 'izh-cap';
        for (const sg of wheelSteelGroups) sg.visible = !isAlloy;
        for (const ag of wheelAlloyGroups) ag.visible = isAlloy;
        for (const cg of caliperGroups) cg.visible = isAlloy;
        for (const h of hubCaps) h.visible = !isAlloy && showCaps;
        for (const l of lugRings) l.visible = !isAlloy && !showCaps;
        for (const dc of centerDustCaps) dc.visible = !isAlloy && !showCaps;

        const grilleCol: Record<string, number> = {
          'izh-ref': 0xe0e5ec,
          early: 0xe8edf3,
          black: 0x151515,
          azlk: 0x151515,
          mesh: 0x1c1e22,
          horz: 0x151515,
        };
        grilleMat.color.setHex(grilleCol[ps.grille] ?? 0xe0e5ec);
        grilleMat.metalness = isDarkGrille ? 0.04 : 0.94;
        grilleMat.roughness = isDarkGrille ? 0.90 : 0.14;
        grilleMat.envMapIntensity = isDarkGrille ? 0.18 : 1.9;

        // Spectacle headlight surrounds ("очки"): bright chrome for 1973, uniform matte black #151515 for 1982 / transition / rally
        spectacleMat.color.setHex(useBlackSpectacles ? 0x151515 : 0xf6f9fc);
        spectacleMat.metalness = useBlackSpectacles ? 0.04 : 0.96;
        spectacleMat.roughness = useBlackSpectacles ? 0.90 : 0.08;
        spectacleMat.envMapIntensity = useBlackSpectacles ? 0.18 : 2.25;

        // Hood & fender front eyebrow lip: chrome on 1973 ONLY, painted body color on 1982 Round, Black FER, and Rally AZLK!
        if (useBlackSpectacles) {
          hoodEyebrowMat.color.set(bodyHex);
          hoodEyebrowMat.emissive.setHex(0x000000);
          hoodEyebrowMat.emissiveIntensity = 0;
          hoodEyebrowMat.metalness = 0.18;
          hoodEyebrowMat.roughness = 0.14;
          hoodEyebrowMat.clearcoat = isSoftwareGl ? 0.86 : 1.0;
          hoodEyebrowMat.envMapIntensity = 1.85;
        } else {
          hoodEyebrowMat.color.setHex(0xf6f9fc);
          hoodEyebrowMat.emissive.setHex(0x4b5563);
          hoodEyebrowMat.emissiveIntensity = 0.24;
          hoodEyebrowMat.metalness = 0.86;
          hoodEyebrowMat.roughness = 0.15;
          hoodEyebrowMat.clearcoat = 0;
          hoodEyebrowMat.envMapIntensity = 2.25;
        }

        // Universal blind #121212 backing & removal of protruding 1973 spectacle/bay-paint meshes on non-1973 modes
        blindBackFullGroup.visible = layout.showBlindBackFull;
        blindBackCenterMesh.visible = layout.showBlindBackCenter;
        for (const sp of spectaclePocketMeshes) sp.visible = layout.showNativeSpectacles;
        for (const cs of chassisSpectacleMeshes) cs.visible = layout.showNativeSpectacles;
        for (const cm of chassisCenterMountMeshes) cm.visible = isStock1973 || layout.showNativeSpectacles;
        for (const bp of chassisBayPaintMeshes) bp.visible = isStock1973;

        // 1982 Round has AMBER turn signal on TOP and WHITE park lamp on BOTTOM; 1973 has WHITE top / AMBER bottom
        for (const cm of cornerUpperMeshes) {
          cm.material = layout.cornerAmberTop ? cornerAmberMat : cornerParkMat;
        }
        for (const cm of cornerLowerMeshes) {
          cm.material = layout.cornerAmberTop ? cornerParkMat : cornerAmberMat;
        }

        // Center grilles: 1973 native chrome, 1982 ~45% black vertical ribs (no chrome bar), or Export AZLK 6 horizontal slats
        for (const gm of nativeGrilleMeshes) gm.visible = layout.showNativeGrille;
        centerGrilleBar.visible = layout.showCenterGrilleBar;
        izhBadgeGroup.visible = layout.showIzhBadge;
        black1982GrilleGroup.visible = isBlackOrMeshGrille;
        black1982MeshOverlay.visible = ps.grille === 'mesh';
        azlkGrilleGroup.visible = isAzlkGrille;
        azlkGrilleGroup.scale.z = isAzlkGrille ? layout.zGrilleHalf / AZLK_GRILLE_BASE_HALF_WIDTH : 1;
        azlkBadgeGroup.visible = layout.showAzlkBadge;

        // FER bezel finish (chrome on 1973, uniform matte black #151515 on transitional black-fer)
        ferBezelMat.color.setHex(isBlackFer ? 0x151515 : 0xf6f9fc);
        ferBezelMat.metalness = isBlackFer ? 0.04 : 0.96;
        ferBezelMat.roughness = isBlackFer ? 0.90 : 0.06;
        ferBezelMat.envMapIntensity = isBlackFer ? 0.18 : 2.35;

        // Lens tint for smoke/crystal vs classic warm clear
        headMat.color.setHex(
          ps.head === 'smoke' ? 0x4b5563 : ps.head === 'crystal' ? 0xeaf4ff : 0xffffff
        );

        for (const g of rectFerGroups) g.visible = layout.isFerOptic;
        for (const fm of ferMaskMeshes) fm.visible = layout.isFerOptic && !layout.showNativeSpectacles;
        for (const r of ferChromeInnerRims) r.visible = isBlackFer;
        for (let i = 0; i < round82Groups.length; i += 1) {
          const g = round82Groups[i];
          const zSign = i === 0 ? -1 : 1;
          g.visible = isRound82;
          g.position.z = zSign * layout.opticCenterZ;
        }
        for (let i = 0; i < rallyAzlkGroups.length; i += 1) {
          const g = rallyAzlkGroups[i];
          const zSign = i === 0 ? -1 : 1;
          g.visible = isRallyAzlk;
          g.position.z = zSign * layout.opticCenterZ;
        }

        // Dynamic zero-gap matte-black transition panels spanning from grille edge to headlamp inner edge
        const spanW = layout.transitionEndZ - layout.transitionStartZ;
        const showTransition = !isStock1973 && !layout.showNativeSpectacles && spanW > 0.004;
        for (let i = 0; i < sideTransitionPanels.length; i += 1) {
          const panel = sideTransitionPanels[i];
          const zSign = i === 0 ? -1 : 1;
          if (showTransition) {
            const zMid = (layout.transitionStartZ + layout.transitionEndZ) * 0.5;
            panel.visible = true;
            panel.scale.z = spanW;
            panel.position.set(-2.008 - 0.006 * (1 - zMid / 0.72), 0.621, zSign * zMid);
          } else {
            panel.visible = false;
          }
        }

        for (const s of cornerSeps) {
          s.visible = layout.showCornerLamps;
          s.material = useBlackSpectacles ? spectacleMat : chromeMat;
        }
        for (const cm of cornerLampMeshes) cm.visible = layout.showCornerLamps;
        for (const ov of bumperOverriderMeshes) ov.visible = layout.showBumperOverriders;
        azlkBumperStripGroup.visible = layout.showAzlkBumper;
        frontPlate.position.x = layout.showAzlkBumper ? -2.104 : -2.096;
        for (const bs of bumperSignalGroups) bs.visible = layout.showBumperSignals;

        // Live under-hood induction, exhaust, cooling & Стиль 3D extras sync
        const eng = propsRef.current.engine;
        const indMode = eng?.induction ?? 'carb';
        const isTwin = indMode === 'carb' && Boolean(eng?.tuning.twinCarb);
        const isItb = indMode === 'itb';
        const isEfi = indMode === 'injector';
        const isStockCarb = !isTwin && !isItb && !isEfi;
        bayStockIntakeGroup.visible = isStockCarb;
        bayStockCarbAirGroup.visible = isStockCarb;
        bayTwinCarbGroup.visible = isTwin;
        bayItbGroup.visible = isItb;
        bayEfiGroup.visible = isEfi;

        const exhMode = eng?.exhaust ?? 'stock';
        exhShroud.visible = exhMode !== '421' && exhMode !== '41';
        bayHeader421Group.visible = exhMode === '421';
        bayHeader41Group.visible = exhMode === '41';

        const coolLvl = eng?.coolingLevel ?? 0;
        bayElectricFanShroud.visible = coolLvl >= 1;
        radTopTank.material = coolLvl >= 2 ? aluMat : coolLvl >= 1 ? copperRadMat : radMat;
        upperHoseMesh.material = coolLvl >= 2 ? siliconeBlueMat : hoseMat;
        lowerHoseMesh.material = coolLvl >= 2 ? siliconeBlueMat : hoseMat;

        const mudMode = ps.mudflaps ?? 'stock';
        styleExtras.stockMudflapsGroup.visible = mudMode === 'stock';
        styleExtras.rallyMudflapsGroup.visible = mudMode === 'rally';
        styleExtras.roofRackGroup.visible = Boolean(ps.roofRack);
        const rallyFogOn = Boolean(ps.rallyFog);
        styleExtras.rallyFogGroup.visible = rallyFogOn;
        const fogLit = rallyFogOn && parkOn;
        styleExtras.fogLensMat.emissiveIntensity = fogLit ? (mainOn ? 2.2 : 1.15) : 0;
        styleExtras.fogHaloMat.opacity = fogLit ? (mainOn ? 0.42 : 0.24) : 0;
        for (const fh of styleExtras.fogHalos) fh.visible = fogLit;
        bayStrutBraceGroup.visible = Boolean(ps.strutBrace);

        applyPaint();
        needsRender = true;
      };

      const setView = (v: GarageCamView) => {
        setCamPos(v);
        controls.target.set(0, 0.7, 0);
        controls.update();
        needsRender = true;
      };

      apiRef.current = { applyState: applySceneState, setView };
      applySceneState();

      let resizeRafId = 0;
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
        needsRender = true;
        renderer.render(scene, camera);
        needsRender = false;
      };
      const scheduleResize = () => {
        if (disposed || resizeRafId) return;
        resizeRafId = requestAnimationFrame(resize);
      };
      const ro = new ResizeObserver(scheduleResize);
      ro.observe(container);
      resize();

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      controls.addEventListener('change', () => {
        needsRender = true;
      });

      const stepAndDraw = (now: number) => {
        const dt = Math.min(0.06, Math.max(0.001, (now - prevT) / 1000));
        prevT = now;

        const live = liveRef.current;
        const {
          env: envMode,
          lights: lg,
          dynoRollers: dynoMode,
          hoodOpen: isHoodOpen,
          bootOpen: isBootOpen,
          doorOpen: isDoorOpen,
          rearFolded: isRearFolded,
          spareOpen: isSpareOpen,
          fuelOpen: isFuelOpen,
          wheelTurn: turnLock,
          suspDrop: dropId,
        } = propsRef.current;
        const speedMs = live.speedMs || 0;
        const isMoving = Math.abs(speedMs) > 0.04;
        const rpmVal = live.rpm || 0;

        if (isMoving) {
          dist += speedMs * dt;
          // Car drives forward toward -X: +Z rotation lifts +Y -> -X (true forward roll)
          const wSpin = (speedMs / 0.283) * dt;
          if (dynoMode) {
            // On dyno rollers, rear wheels (indices 2, 3) drive drums while chocked front wheels stand still
            if (wheelRoots[2]) wheelRoots[2].rotation.z += wSpin;
            if (wheelRoots[3]) wheelRoots[3].rotation.z += wSpin;
          } else {
            for (const w of wheelRoots) {
              w.rotation.z += wSpin;
            }
          }
          for (const r of rollerWheels) {
            r.rotation.z -= wSpin * 1.45;
          }
          needsRender = true;
        }

        envHandle.step(dt, dist, speedMs, envMode, Boolean(dynoMode));
        if (envMode === 'rain') {
          needsRender = true;
        }
        if (rollersGroup.visible && (rpmVal > 200 || isMoving)) {
          dynoBlowerImpeller.rotation.x += dt * (8 + Math.min(48, rpmVal * 0.008));
          if (dynoMode) needsRender = true;
        }
        const tireSmokeActive = rollersGroup.visible && Math.abs(speedMs) > 12 && rpmVal > 4500;
        for (const tp of dynoTireSmoke) {
          tp.age += dt;
          if (tp.age >= tp.life) {
            tp.age = 0;
            if (tireSmokeActive) {
              tp.mesh.visible = true;
              tp.mesh.position.set(1.24, 0.09, tp.zSide * 0.635);
              tp.mesh.scale.setScalar(0.5);
            } else {
              tp.mesh.visible = false;
            }
          }
          if (tp.mesh.visible) {
            const frac = tp.age / tp.life;
            tp.mesh.position.x += dt * 1.1;
            tp.mesh.position.y += dt * 0.42;
            tp.mesh.scale.setScalar(0.5 + frac * 1.8);
            tp.mat.opacity = (1 - frac) * 0.34;
            needsRender = true;
          }
        }

        // Smooth front-hinged IZH-2125 hood opening animation (+0.76 rad lifts rear edge toward sky)
        const targetHood = isHoodOpen ? 0.76 : 0;
        if (Math.abs(targetHood - hoodAngleSmooth) > 0.002) {
          hoodAngleSmooth = THREE.MathUtils.damp(hoodAngleSmooth, targetHood, 7, dt);
          hoodPivot.rotation.z = hoodAngleSmooth;
          if (hoodAngleSmooth > 0.04) {
            const hx = -1.45 - HOOD_HINGE.x;
            const hy = 0.94 - HOOD_HINGE.y;
            const ca = Math.cos(hoodAngleSmooth);
            const sa = Math.sin(hoodAngleSmooth);
            const tip = new THREE.Vector3(HOOD_HINGE.x + hx * ca - hy * sa, HOOD_HINGE.y + hx * sa + hy * ca, 0.45);
            const base = new THREE.Vector3(-1.38, 0.72, 0.47);
            const dir = tip.clone().sub(base);
            hoodPropRod.visible = true;
            hoodPropRod.position.copy(base).addScaledVector(dir, 0.5);
            hoodPropRod.scale.set(1, dir.length(), 1);
            hoodPropRod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
          } else {
            hoodPropRod.visible = false;
          }
          needsRender = true;
        }

        // Smooth roof-hinged 5th hatchback tailgate opening animation (+1.06 rad lifts rear lip up)
        const targetBoot = isBootOpen ? 1.06 : 0;
        if (Math.abs(targetBoot - bootAngleSmooth) > 0.002) {
          bootAngleSmooth = THREE.MathUtils.damp(bootAngleSmooth, targetBoot, 6.5, dt);
          bootPivot.rotation.z = bootAngleSmooth;
          for (const st of trunkStruts) {
            if (bootAngleSmooth > 0.04) {
              const bx = 1.74 - BOOT_HINGE.x;
              const by = 0.94 - BOOT_HINGE.y;
              const ca = Math.cos(bootAngleSmooth);
              const sa = Math.sin(bootAngleSmooth);
              const tip = new THREE.Vector3(BOOT_HINGE.x + bx * ca - by * sa, BOOT_HINGE.y + bx * sa + by * ca, st.zSign * 0.56);
              const base = new THREE.Vector3(1.54, 1.00, st.zSign * 0.575);
              const dir = tip.clone().sub(base);
              st.mesh.visible = true;
              st.mesh.position.copy(base).addScaledVector(dir, 0.5);
              st.mesh.scale.set(1, dir.length(), 1);
              st.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
            } else {
              st.mesh.visible = false;
            }
          }
          needsRender = true;
        }

        // Smooth A-pillar hinged LHD driver's door opening animation (-0.92 rad swings rear outward toward +Z)
        const targetDoor = isDoorOpen ? -0.92 : 0;
        if (Math.abs(targetDoor - doorAngleSmooth) > 0.002) {
          doorAngleSmooth = THREE.MathUtils.damp(doorAngleSmooth, targetDoor, 6.8, dt);
          doorLfPivot.rotation.y = doorAngleSmooth;
          needsRender = true;
        }

        // Smooth flat-folding Kombi rear bench seat + side latches + stowing parcel shelf
        const targetFold = isRearFolded ? 1 : 0;
        if (Math.abs(targetFold - benchFoldSmooth) > 0.002) {
          benchFoldSmooth = THREE.MathUtils.damp(benchFoldSmooth, targetFold, 6.2, dt);
          rearFuelRefs.rearCushionPivot.rotation.z = benchFoldSmooth * 1.54;
          rearFuelRefs.rearBackPivot.rotation.z = -0.22 + benchFoldSmooth * (Math.PI * 0.5 + 0.22);
          for (const lever of rearFuelRefs.latchLevers) {
            lever.rotation.z = benchFoldSmooth * 0.48;
          }
          // Parcel shelf ("полка") smoothly drops & tucks down into the floor as the bench folds
          rearFuelRefs.cargoShelfGroup.position.y = -benchFoldSmooth * 0.46;
          rearFuelRefs.cargoShelfGroup.rotation.z = benchFoldSmooth * 0.28;
          rearFuelRefs.cargoShelfGroup.visible = benchFoldSmooth < 0.72;
          needsRender = true;
        }

        // Smooth hinged spare-wheel floor hatch lid ("лючок под запаску") + support stay rod
        const targetSpare = isSpareOpen ? 1.08 : 0;
        if (Math.abs(targetSpare - spareAngleSmooth) > 0.002) {
          spareAngleSmooth = THREE.MathUtils.damp(spareAngleSmooth, targetSpare, 7.2, dt);
          rearFuelRefs.spareHatchPivot.rotation.z = spareAngleSmooth;
          rearFuelRefs.sparePropRod.visible = spareAngleSmooth > 0.22;
          needsRender = true;
        }

        // Smooth spring-hinged rear license plate concealing chrome fuel filler cap
        const targetFuel = isFuelOpen ? -1.48 : 0;
        if (Math.abs(targetFuel - fuelAngleSmooth) > 0.002) {
          fuelAngleSmooth = THREE.MathUtils.damp(fuelAngleSmooth, targetFuel, 8, dt);
          rearFuelRefs.fuelPlatePivot.rotation.z = fuelAngleSmooth;
          needsRender = true;
        }

        // Animated interior gearshift lever throw per active gear + synchronized steering wheel & front wheel steer
        const gVal = live.gear || 0;
        const targetShiftZ =
          gVal === 1 || gVal === 3 || gVal === 5 ? 0.11 : gVal === 2 || gVal === 4 || gVal === -1 ? -0.11 : 0;
        const targetShiftX =
          gVal === 1 || gVal === 2 ? -0.075 : gVal === 5 || gVal === -1 ? 0.085 : 0;
        if (
          Math.abs(cabinRefs.shiftPivot.rotation.z - targetShiftZ) > 0.002 ||
          Math.abs(cabinRefs.shiftPivot.rotation.x - targetShiftX) > 0.002
        ) {
          cabinRefs.shiftPivot.rotation.z = THREE.MathUtils.damp(
            cabinRefs.shiftPivot.rotation.z,
            targetShiftZ,
            12,
            dt
          );
          cabinRefs.shiftPivot.rotation.x = THREE.MathUtils.damp(
            cabinRefs.shiftPivot.rotation.x,
            targetShiftX,
            12,
            dt
          );
          needsRender = true;
        }
        const manualSteer = turnLock === 'left' ? 1.35 : turnLock === 'right' ? -1.35 : 0;
        const rawSteer = Math.abs(live.steeringRad || 0) > 0.02 ? (live.steeringRad || 0) : manualSteer;
        const targetSteer = clamp(rawSteer, -2.5, 2.5);
        if (Math.abs(cabinRefs.steeringSpinGroup.rotation.z - targetSteer) > 0.002) {
          cabinRefs.steeringSpinGroup.rotation.z = THREE.MathUtils.damp(
            cabinRefs.steeringSpinGroup.rotation.z,
            targetSteer,
            10,
            dt
          );
          needsRender = true;
        }
        const targetWheelYaw = clamp(targetSteer * 0.28, -0.52, 0.52);
        if (Math.abs(wheelSteerSmooth - targetWheelYaw) > 0.002) {
          wheelSteerSmooth = THREE.MathUtils.damp(wheelSteerSmooth, targetWheelYaw, 10, dt);
          for (const sp of frontWheelSteerPivots) {
            sp.rotation.y = wheelSteerSmooth;
          }
          needsRender = true;
        }

        // Engine bay vibration & fan spin when engine is cranking/running
        if (rpmVal > 40) {
          const vib = clamp(live.vibration || 0, 0, 1);
          bayEngineGroup.position.y = 0.63 + Math.sin(now * 0.045) * 0.002 * (0.4 + vib * 1.8);
          bayFanGroup.rotation.x += ((rpmVal / 60) * Math.PI * 2 * dt) * (lg.fan ? 1.25 : 0.65);
          if (isHoodOpen) needsRender = true;
        }

        // Animated 3D windshield wipers (СМ-881 toggle)
        if (lg.wiper) {
          wiperClock += dt * 4.2;
          const sweep = Math.sin(wiperClock) * 0.66 - 0.64;
          for (const wp of wiperPivots) {
            wp.rotation.x = sweep;
          }
          needsRender = true;
        } else if (Math.abs(wiperPivots[0].rotation.x - WIPER_REST_ROT) > 0.004) {
          for (const wp of wiperPivots) {
            wp.rotation.x = THREE.MathUtils.damp(wp.rotation.x, WIPER_REST_ROT, 8, dt);
          }
          if (Math.abs(wiperPivots[0].rotation.x - WIPER_REST_ROT) <= 0.006) {
            for (const wp of wiperPivots) wp.rotation.x = WIPER_REST_ROT;
            wiperClock = -Math.PI / 2;
          }
          needsRender = true;
        }

        // Exhaust smoke puffs + dyno cutoff flame
        const flameAlpha = clamp(live.cutoffFlash || 0, 0, 1);
        if (Math.abs(flameMat.opacity - flameAlpha) > 0.02) {
          flameMat.opacity = flameAlpha;
          needsRender = true;
        }
        const exhaustDensity = rpmVal > 120 ? clamp(0.18 + (live.choke || 0) * 0.55 + Math.max(0, 45 - (live.coolantC ?? 85)) * 0.01, 0.18, 0.85) : 0;
        for (const p of smokePuffs) {
          p.age += dt;
          if (p.age >= p.life) {
            p.age = 0;
            if (exhaustDensity > 0.05) {
              p.mesh.visible = true;
              p.mesh.position.set(2.035, 0.341 - (dropId === 'stock' ? 0 : 0.035), -0.395);
              p.mesh.scale.setScalar(0.55);
            } else {
              p.mesh.visible = false;
            }
          }
          if (p.mesh.visible) {
            const frac = p.age / p.life;
            p.mesh.position.x += dt * (0.85 + Math.abs(speedMs) * 0.12);
            p.mesh.position.y += dt * 0.26;
            p.mesh.scale.setScalar(0.55 + frac * 1.45);
            p.mat.opacity = (1 - frac) * exhaustDensity * 0.42;
            needsRender = true;
          }
        }

        // Dynamic chassis squat/dive
        const targetPitch = clamp(-0.045 * (live.accelG || 0), -0.045, 0.045);
        if (Math.abs(targetPitch - pitchSmooth) > 0.0005) {
          pitchSmooth += (targetPitch - pitchSmooth) * Math.min(1, dt * 6);
          carBodyGroup.rotation.z =
            THREE.MathUtils.degToRad((dropId === 'drop35wedge' ? 2.5 : 0) * 0.15) + pitchSmooth;
          needsRender = true;
        }

        // Live tail, brake, reverse lamps & rear red glow halos
        const parkOn = lg.mode >= 1;
        const braking = live.pedalBrake > 0.04;
        const nextTailIntensity = (parkOn ? 0.95 : 0) + (braking ? 1.55 : 0);
        const nextReverseIntensity = live.gear === -1 ? 2.1 : 0;
        if (
          Math.abs(tailRedMat.emissiveIntensity - nextTailIntensity) > 0.01 ||
          Math.abs(reverseMat.emissiveIntensity - nextReverseIntensity) > 0.01
        ) {
          tailMat.emissiveIntensity = nextTailIntensity;
          tailRedMat.emissiveIntensity = nextTailIntensity;
          reverseMat.emissiveIntensity = nextReverseIntensity;
          const tailGlowActive = parkOn || braking;
          tailHaloMat.opacity = braking ? 0.85 : parkOn ? 0.42 : 0;
          for (const th of tailHalos) th.visible = tailGlowActive;
          needsRender = true;
        }

        controls.update();

        if (!isSoftwareGl || needsRender || isMoving) {
          renderer.render(scene, camera);
          needsRender = false;
        }
      };

      const scheduleSoftwareFrame = () => {
        if (disposed) return;
        stepAndDraw(performance.now());
        timerId = window.setTimeout(() => {
          rafId = requestAnimationFrame(scheduleSoftwareFrame);
        }, 70);
      };

      const loopGpu = (now: number) => {
        if (disposed) return;
        stepAndDraw(now);
        rafId = requestAnimationFrame(loopGpu);
      };

      if (isSoftwareGl) {
        stepAndDraw(performance.now());
        rafId = requestAnimationFrame(scheduleSoftwareFrame);
      } else {
        rafId = requestAnimationFrame(loopGpu);
      }

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        if (resizeRafId) cancelAnimationFrame(resizeRafId);
        if (timerId !== null) clearTimeout(timerId);
        ro.disconnect();
        controls.dispose();
        scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
            obj.geometry?.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) m?.dispose();
          }
        });
        paperEdgesMat.dispose();
        copperRadMat.dispose();
        siliconeBlueMat.dispose();
        strutRedMat.dispose();
        brassMat.dispose();
        headerBronzeMat.dispose();
        hoodEyebrowMat.dispose();
        spectacleMat.dispose();
        blackPlasticMat.dispose();
        blindBackMat.dispose();
        chromeMat.dispose();
        cornerAmberMat.dispose();
        cornerParkMat.dispose();
        headGlass.colorMap.dispose();
        headGlass.emissiveMap.dispose();
        headGlass.normalMap.dispose();
        headGlass.roughnessMap.dispose();
        reflectorGlowTex.dispose();
        headCoronaTex.dispose();
        cornerTex.whiteMap.dispose();
        cornerTex.whiteEmissiveMap.dispose();
        cornerTex.whiteNormal.dispose();
        cornerTex.amberMap.dispose();
        cornerTex.amberEmissiveMap.dispose();
        cornerTex.amberNormal.dispose();
        tailTex.amberMap.dispose();
        tailTex.redMap.dispose();
        tailTex.redEmissiveMap.dispose();
        tailTex.normalMap.dispose();
        izh1500Tex.dispose();
        izhGridBadgeTex.dispose();
        azlkBadgeTex.dispose();
        tireTreadBump.dispose();
        parkHaloTex.dispose();
        tailHaloTex.dispose();
        roadPoolTex.dispose();
        beamConeTex.dispose();
        envHandle.dispose();
        styleExtras.dispose();
        contactTex.dispose();
        envTex.dispose();
        renderer.dispose();
        apiRef.current = null;
      };
    }, [liveRef]);

    useEffect(() => {
      apiRef.current?.applyState();
    }, [
      env,
      bodyColorId,
      facelift,
      suspDrop,
      lights,
      partStyles,
      engine,
      dynoRollers,
      hoodOpen,
      bootOpen,
      doorOpen,
      rearFolded,
      spareOpen,
      fuelOpen,
      wheelTurn,
    ]);

    const currentColor = BODY_COLORS.find((c) => c.id === bodyColorId) ?? BODY_COLORS[0];

    const boxHeight =
      heightClass ?? (compact ? 'h-[210px]' : 'h-[230px] sm:h-[260px] lg:h-[265px]');
    const fillParent = boxHeight.includes('h-full');
    const activePartsCount =
      (hoodOpen ? 1 : 0) +
      (bootOpen ? 1 : 0) +
      (doorOpen ? 1 : 0) +
      (rearFolded ? 1 : 0) +
      (spareOpen ? 1 : 0) +
      (fuelOpen ? 1 : 0) +
      (wheelTurn !== 'center' ? 1 : 0);

    const renderBodyButtons = (extraClass = '') => (
      <>
        <button
          type="button"
          data-active={hoodOpen}
          data-testid="btn-toggle-hood"
          onClick={() => setHoodOpen((v) => !v)}
          className={`izh-btn px-1.5 py-0.5 text-[9.5px] ${extraClass}`}
          title="Открыть / закрыть капот УЗАМ-412"
        >
          {hoodOpen ? 'Капот: ОТКР' : 'Капот'}
        </button>
        <button
          type="button"
          data-active={doorOpen}
          data-testid="btn-toggle-door"
          onClick={() => setDoorOpen((v) => !v)}
          className={`izh-btn px-1.5 py-0.5 text-[9.5px] ${extraClass}`}
          title="Открыть / закрыть водительскую дверь"
        >
          {doorOpen ? 'Дверь: ОТКР' : 'Дверь'}
        </button>
        <button
          type="button"
          data-active={bootOpen}
          data-testid="btn-toggle-boot"
          onClick={() => setBootOpen((v) => !v)}
          className={`izh-btn px-1.5 py-0.5 text-[9.5px] ${extraClass}`}
          title="Открыть / закрыть пятую дверь багажника"
        >
          {bootOpen ? 'Багажник: ОТКР' : 'Багажник'}
        </button>
        <button
          type="button"
          data-active={spareOpen}
          data-testid="btn-toggle-spare"
          onClick={() => setSpareOpen((v) => !v)}
          className={`izh-btn px-1.5 py-0.5 text-[9.5px] ${extraClass}`}
          title="Открыть лючок запаски в полу багажника"
        >
          {spareOpen ? 'Запаска: ОТКР' : 'Запаска'}
        </button>
        <button
          type="button"
          data-active={rearFolded}
          data-testid="btn-toggle-bench"
          onClick={() => setRearFolded((v) => !v)}
          className={`izh-btn px-1.5 py-0.5 text-[9.5px] ${extraClass}`}
          title="Сложить задний диван ИЖ-2125 «Комби» в нишу ровного пола"
        >
          {rearFolded ? 'Диван: В ПОЛ' : 'Диван'}
        </button>
        <button
          type="button"
          data-active={fuelOpen}
          data-testid="btn-toggle-fuel"
          onClick={() => setFuelOpen((v) => !v)}
          className={`izh-btn px-1.5 py-0.5 text-[9.5px] ${extraClass}`}
          title="Откинуть задний номер и открыть лючок бензобака"
        >
          {fuelOpen ? 'Лючок: ОТКР' : 'Бензобак'}
        </button>
        <button
          type="button"
          data-active={wheelTurn !== 'center'}
          data-testid="btn-toggle-steer"
          onClick={() =>
            setWheelTurn((v) => (v === 'center' ? 'left' : v === 'left' ? 'right' : 'center'))
          }
          className={`izh-btn px-1.5 py-0.5 text-[9.5px] ${extraClass}`}
          title="Повернуть передние колёса и руль"
        >
          {wheelTurn === 'left' ? 'Колёса: ↺' : wheelTurn === 'right' ? 'Колёса: ↻' : 'Колёса'}
        </button>
      </>
    );

    const fsButton = (
      <button
        type="button"
        data-testid="btn-fullscreen"
        data-active={isFullscreen}
        onClick={() => setIsFullscreen((v) => !v)}
        className="izh-btn h-[22px] w-[22px] shrink-0 p-0 text-[11px] leading-none"
        aria-label={isFullscreen ? 'Свернуть из полноэкранного режима (Esc)' : 'Открыть во весь экран'}
        title={isFullscreen ? 'Свернуть (Esc)' : 'Во весь экран'}
      >
        {isFullscreen ? '✕' : '⛶'}
      </button>
    );

    return (
      <div
        className={
          isFullscreen
            ? 'fixed inset-0 z-50 flex flex-col gap-1.5 bg-[#f4efe6] p-2.5 sm:p-3'
            : `flex flex-col gap-1.5 ${fillParent ? 'h-full min-h-0' : ''}`
        }
      >
        <div
          className={`relative w-full overflow-hidden border-2 border-[#2b2b2b] bg-[#d8d3c5] ${
            isFullscreen ? 'min-h-[240px] flex-1' : fillParent ? 'min-h-[190px] flex-1' : boxHeight
          }`}
        >
          <div ref={mountRef} className="absolute inset-0 overflow-hidden" />

          {/* Clean camera preset bar (top-left) & aligned tools/fullscreen (top-right) */}
          {!hideViewBar ? (
            <div className="pointer-events-none absolute left-2 top-2 right-2 flex items-center justify-between gap-1">
              <div className="pointer-events-auto flex flex-wrap items-center gap-1">
                {(
                  [
                    ['q34', '3/4'],
                    ['side', 'Профиль'],
                    ['front', 'Анфас'],
                    ['rear', 'Корма'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    data-active={camView === id}
                    onClick={() => {
                      setCamView(id);
                      apiRef.current?.setView(id);
                    }}
                    className="izh-btn h-[22px] px-1.5 py-0 text-[9.5px] leading-none"
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="pointer-events-auto flex items-center gap-1">
                {/* Compact mode keeps body controls tucked into a clean toggle drawer in top-right */}
                {compact && (
                  <div className="relative">
                    <button
                      type="button"
                      data-active={partsMenuOpen || activePartsCount > 0}
                      data-testid="btn-parts-drawer"
                      onClick={() => setPartsMenuOpen((v) => !v)}
                      className="izh-btn h-[22px] px-2 py-0 text-[9.5px] leading-none"
                      title="Открыть узлы кузова и салона"
                    >
                      <span>{activePartsCount > 0 ? `Узлы (${activePartsCount})` : 'Узлы'}</span>
                      <span className="text-[7px] leading-none">▼</span>
                    </button>
                    {partsMenuOpen && (
                      <div className="absolute right-0 top-full z-20 mt-1 grid w-[196px] grid-cols-2 gap-1 border-2 border-[#2b2b2b] bg-[#fbf8f1] p-1.5 shadow-[2px_2px_0_#2b2b2b]">
                        {renderBodyButtons('w-full justify-center')}
                      </div>
                    )}
                  </div>
                )}
                {fsButton}
              </div>
            </div>
          ) : (
            <div className="pointer-events-none absolute right-2 top-2 flex items-center">
              <div className="pointer-events-auto">{fsButton}</div>
            </div>
          )}

          {/* Paint Swatches inside scene bottom-left corner */}
          {!hideColorBar && onBodyColorChange && (
            <div className="absolute bottom-2 left-2 flex items-center gap-1 border border-[#2b2b2b] bg-[#fbf8f1] px-1.5 py-1">
              {BODY_COLORS.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  title={col.name}
                  aria-label={`Цвет кузова: ${col.name}`}
                  onClick={() => onBodyColorChange(col.id)}
                  className={`h-3.5 w-3.5 border transition-transform ${
                    bodyColorId === col.id
                      ? 'scale-110 border-2 border-[#2b2b2b]'
                      : 'border-[#2b2b2b]/50'
                  }`}
                  style={{ backgroundColor: col.mid }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Dedicated non-overlapping body & interior dock right below viewport in main Garage view */}
        {!hideViewBar && !compact && (
          <div className="flex flex-wrap items-center gap-1 border border-[#2b2b2b]/35 bg-[#f4efe6] px-1.5 py-1">
            <span className="mr-1 font-mono text-[9px] font-bold uppercase text-[#6b6353]">
              Кузов:
            </span>
            {renderBodyButtons()}
          </div>
        )}

        {/* Caption */}
        {!hideColorBar && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-[#6b6353]">
            <span>
              ИЖ-2125 «Комби» · {currentColor.name} ·{' '}
              {partStyles.wheel === 'paint'
                ? 'В цвет кузова'
                : partStyles.wheel === 'alloy'
                  ? 'ВСМПО 8 спиц'
                  : partStyles.wheel === 'black'
                    ? 'Чёрная сталь'
                    : partStyles.wheel === 'dawn'
                      ? 'Тёмная сталь'
                      : 'Штамповка + колпак'}
            </span>
          </div>
        )}
      </div>
    );
  }
);

IzhGarageScene.displayName = 'IzhGarageScene';
