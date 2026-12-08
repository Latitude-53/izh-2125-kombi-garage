import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EngineAudioSynth } from './audio/engineAudio';
import { CompareView } from './components/CompareView';
import { DynoStandView } from './components/DynoStandView';
import { ElectroDiagramView } from './components/ElectroDiagramView';
import { EnginePosterView } from './components/EnginePosterView';
import { GarageView } from './components/GarageView';
import { JournalView } from './components/JournalView';
import { ControlsModal, TourModal } from './components/Modals';
import { TuningWorkshopView } from './components/TuningWorkshopView';
import type { LiveCarTelemetry } from './scene/IzhGarageScene';
import {
  DEFAULT_VEHICLE_CONFIG,
  ENGINE_CONSTANTS,
  FUEL_RON,
  GEARBOX_OPTIONS,
  TIRE_OPTIONS,
  buildVehicleSignature,
  loadPartStyles,
  normalizeEngineConfig,
  savePartStyles,
  sanitizeCompareSnapshots,
  sanitizeConfig,
  type ShowroomPreset,
} from './sim/catalog';
import { formatTireSize, tireRadiusFromSpec } from './sim/drivetrainMath';
import { checkCompatibility } from './sim/engineModel';
import type {
  CompareSnapshot,
  DashboardLightsState,
  FaceliftStyle,
  IgnitionKeyPos,
  KeyScheme,
  PartStyleConfig,
  RoadSurface,
  SceneEnvMode,
  SimSnapshot,
  VehicleConfig,
} from './sim/types';
import { VehicleSimulator, type SimVehicleSetup } from './sim/vehicleSim';

type TabId = 'garage' | 'engine' | 'tune' | 'dyno' | 'electric' | 'journal' | 'compare';

const TABS: { id: TabId; label: string }[] = [
  { id: 'garage', label: 'Гараж' },
  { id: 'engine', label: 'ДВС в разрезе' },
  { id: 'tune', label: 'Тюнинг ДВС' },
  { id: 'dyno', label: 'Диностенд' },
  { id: 'electric', label: 'Электросхема' },
  { id: 'journal', label: 'Бортжурнал' },
  { id: 'compare', label: 'Сравнение' },
];

const COMPARE_PALETTE = ['#1d5c8f', '#266b38', '#b45309', '#7c3aed', '#0f766e', '#be185d'];

const CFG_KEY = 'izh2125-garage-cfg';
const CMP_KEY = 'izh2125-compare-v1';
const KEY_SCHEME_KEY = 'izh2125-keyscheme';
const TOUR_SEEN_KEY = 'izh2125-tour-seen-v1';

function buildSimSetup(cfg: VehicleConfig): SimVehicleSetup {
  const gbSpec = GEARBOX_OPTIONS.find((g) => g.id === cfg.gearboxId) ?? GEARBOX_OPTIONS[0];
  const gb =
    gbSpec.id === 'custom'
      ? { ...gbSpec, gears: [...cfg.customGears], reverse: cfg.customReverse }
      : gbSpec;

  const tire = cfg.tireCustom
    ? { radius: tireRadiusFromSpec(cfg.tireCustom), name: formatTireSize(cfg.tireCustom) }
    : (TIRE_OPTIONS.find((t) => t.id === cfg.tireId) ?? TIRE_OPTIONS[0]);

  return {
    engine: cfg.engine,
    gearbox: gb,
    fd: cfg.fd,
    tire: { radius: tire.radius, name: tire.name },
    mass: ENGINE_CONSTANTS.curbMassKg + cfg.payload,
    cd: cfg.cd,
    frontalArea: cfg.frontalArea,
    fuel: cfg.fuel,
    ignitionBase: cfg.ignitionBase,
    autoClutch: cfg.autoClutch,
    masterCyl: cfg.masterCyl,
    suspDrop: cfg.suspDrop,
  };
}

function loadInitialConfig(): VehicleConfig {
  try {
    const raw = localStorage.getItem(CFG_KEY);
    if (!raw) return DEFAULT_VEHICLE_CONFIG;
    const sanitized = sanitizeConfig(JSON.parse(raw));
    return {
      ...DEFAULT_VEHICLE_CONFIG,
      ...sanitized,
      engine: normalizeEngineConfig({
        ...DEFAULT_VEHICLE_CONFIG.engine,
        ...(sanitized.engine ?? {}),
      }),
    };
  } catch {
    return DEFAULT_VEHICLE_CONFIG;
  }
}

function loadInitialCompare(): CompareSnapshot[] {
  try {
    const raw = localStorage.getItem(CMP_KEY);
    if (!raw) return [];
    return sanitizeCompareSnapshots(JSON.parse(raw));
  } catch {
    return [];
  }
}

function loadKeyScheme(): KeyScheme {
  try {
    return localStorage.getItem(KEY_SCHEME_KEY) === 'arrows' ? 'arrows' : 'wasd';
  } catch {
    return 'wasd';
  }
}

function shouldOpenTourInitially(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' || params.get('tour') === '0') {
      return false;
    }
    return localStorage.getItem(TOUR_SEEN_KEY) !== '1';
  } catch {
    return false;
  }
}

export default function App() {
  const [cfg, setCfg] = useState<VehicleConfig>(loadInitialConfig);
  const [compareList, setCompareList] = useState<CompareSnapshot[]>(loadInitialCompare);
  const [partStyles, setPartStyles] = useState<PartStyleConfig>(loadPartStyles);
  const [tab, setTab] = useState<TabId>('garage');

  const [env, setEnv] = useState<SceneEnvMode>('road');
  const [bodyColorId, setBodyColorId] = useState<string>('orange106');
  const [facelift, setFacelift] = useState<FaceliftStyle>('1973');
  const [lights, setLights] = useState<DashboardLightsState>({
    mode: 0,
    beam: 'low',
    wiper: false,
    fan: false,
  });

  const [ambientC, setAmbientC] = useState<number>(18);
  const [altitudeM, setAltitudeM] = useState<number>(0);
  const [road, setRoad] = useState<RoadSurface>('dry');
  const [slopeDeg, setSlopeDeg] = useState<number>(0);
  const [keyScheme, setKeyScheme] = useState<KeyScheme>(loadKeyScheme);

  const [muted, setMuted] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(0.6);
  const [tourOpen, setTourOpen] = useState<boolean>(shouldOpenTourInitially);
  const [controlsOpen, setControlsOpen] = useState<boolean>(false);

  const simRef = useRef<VehicleSimulator | null>(null);
  if (!simRef.current) {
    simRef.current = new VehicleSimulator(buildSimSetup(cfg));
  }

  const audioRef = useRef<EngineAudioSynth | null>(null);
  if (!audioRef.current) {
    audioRef.current = new EngineAudioSynth();
  }

  const [snap, setSnap] = useState<SimSnapshot>(() => simRef.current!.snapshot());
  const snapRef = useRef<SimSnapshot>(snap);
  snapRef.current = snap;

  const liveRef = useRef<LiveCarTelemetry>({
    speedMs: 0,
    accelG: 0,
    gear: 0,
    pedalBrake: 0,
  });

  const syncSnapNow = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    const next = sim.snapshot();
    snapRef.current = next;
    setSnap(next);
    liveRef.current.speedMs = next.signedSpeedMs;
    liveRef.current.accelG = next.accelG;
    liveRef.current.gear = next.gear;
    liveRef.current.pedalBrake = next.pedalBrake;
    liveRef.current.rpm = next.rpm;
    liveRef.current.vibration = next.vibration;
    liveRef.current.choke = next.choke;
    liveRef.current.coolantC = next.tempC;
    liveRef.current.running = next.running;
    liveRef.current.cranking = next.cranking;
  }, []);

  // Persist config, part styles, compare snapshots, keyScheme
  useEffect(() => {
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
    } catch {
      // ignore
    }
    simRef.current?.updateConfig(buildSimSetup(cfg));
  }, [cfg]);

  useEffect(() => {
    try {
      localStorage.setItem(CMP_KEY, JSON.stringify(compareList));
    } catch {
      // ignore
    }
  }, [compareList]);

  useEffect(() => {
    savePartStyles(partStyles);
  }, [partStyles]);

  useEffect(() => {
    try {
      localStorage.setItem(KEY_SCHEME_KEY, keyScheme);
    } catch {
      // ignore
    }
  }, [keyScheme]);

  // Unlock WebAudio cleanly on first user interaction
  const unlockAudio = useCallback(() => {
    audioRef.current?.unlock();
    audioRef.current?.setMuted(muted);
    audioRef.current?.setVolume(volume);
  }, [muted, volume]);

  // Fixed-dt 1000Hz simulation loop + 15Hz React telemetry sync + Audio synthesis
  useEffect(() => {
    let rafId = 0;
    let prevTime = performance.now();
    let accum = 0;
    let lastUiSync = prevTime;

    const frameLoop = (now: number) => {
      const frameDt = Math.min(0.05, Math.max(0.0005, (now - prevTime) / 1000));
      prevTime = now;

      const sim = simRef.current!;
      const audio = audioRef.current!;
      sim.newFrame();

      accum += frameDt;
      const fixedDt = 0.001;
      let steps = 0;
      while (accum >= fixedDt && steps < 50) {
        sim.step(fixedDt);
        accum -= fixedDt;
        steps += 1;
      }
      if (steps >= 50) accum = 0;

      // Update fast 3D telemetry ref every frame
      liveRef.current.speedMs = sim.speed;
      liveRef.current.accelG = sim.accelG;
      liveRef.current.gear = sim.gear;
      liveRef.current.pedalBrake = sim.brakeUser;
      liveRef.current.rpm = sim.rpm;
      liveRef.current.vibration = sim.vibration;
      liveRef.current.choke = sim.choke;
      liveRef.current.coolantC = sim.tempC;
      liveRef.current.running = sim.running;
      liveRef.current.cranking = sim.cranking;

      // Update WebAudio synthesizer
      const speedKmh = Math.abs(sim.speed) * 3.6;
      const gRatio =
        sim.gear < 0 ? sim.cfg.gearbox.reverse : (sim.cfg.gearbox.gears[sim.gear - 1] ?? 0);
      const gearWhineMul =
        sim.gear < 0 ? 1.0 : sim.gear === 0 ? 0 : gRatio <= 1.06 ? 0.12 : gRatio >= 3.0 ? 0.62 : 0.36;
      const whineHz = sim.gear !== 0 ? Math.min(2200, Math.abs(sim.rpm) * (sim.gear < 0 ? 0.3 : 0.22)) : 0;
      const whineLvl =
        sim.gear !== 0 && sim.clutchEng > 0.3
          ? Math.min(0.042, speedKmh * 0.00042 * gearWhineMul)
          : 0;
      const ujointBoom =
        sim.cfg.suspDrop === 'drop35' && speedKmh >= 70 && speedKmh <= 96
          ? 0.036 * (1 - Math.abs(speedKmh - 83) / 15)
          : 0;
      const mapLoad = Math.min(1, Math.max(0, (sim.mapKpa - 22) / 78));
      const audioLoad = sim.overrun ? 0.02 : Math.min(1, Math.max(0, mapLoad * 0.65 + sim.effThrottle * 0.35));

      audio.update({
        rpm: sim.rpm,
        load: audioLoad,
        running: sim.running,
        cranking: sim.cranking,
        keyOn: sim.key !== 'off',
        speedKmh,
        tempC: sim.tempC,
        overrun: sim.overrun,
        misfireEvents: sim.events.misfire,
        knockEvents: sim.events.knock,
        grind: sim.events.grind,
        keyClick: sim.events.keyClick,
        catchEvent: sim.events.startCatch,
        whineHz,
        whineLevel: whineLvl,
        axleHz: ujointBoom > 0 ? 118 : speedKmh * 4.5,
        axleLevel: Math.max(ujointBoom, speedKmh > 30 ? 0.012 : 0),
        squeal: sim.tireSpinSm,
        dispCc: sim.model.displacementL * 1000,
        camDuration: sim.model.camDuration,
        exhaustMm: sim.cfg.engine.exhaustMm,
        exhaust: sim.cfg.engine.exhaust,
        induction: sim.cfg.engine.induction,
      });

      // Throttle React state updates cleanly (~15 Hz)
      if (now - lastUiSync >= 66) {
        lastUiSync = now;
        const s = sim.snapshot();
        snapRef.current = s;
        setSnap(s);
      }

      rafId = requestAnimationFrame(frameLoop);
    };

    rafId = requestAnimationFrame(frameLoop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Cleanup AudioContext on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.dispose();
    };
  }, []);

  // Keyboard shortcuts for driving
  useEffect(() => {
    const held = { gas: false, brake: false, clutch: false };

    const isTextInput = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextInput(e.target)) return;
      const sim = simRef.current;
      if (!sim) return;
      unlockAudio();

      const code = e.code;
      const gasKey = keyScheme === 'wasd' ? 'KeyW' : 'ArrowUp';
      const brakeKey = keyScheme === 'wasd' ? 'KeyS' : 'ArrowDown';

      if (code === gasKey) {
        e.preventDefault();
        held.gas = true;
        sim.throttleTarget = 1;
      } else if (code === brakeKey) {
        e.preventDefault();
        held.brake = true;
        sim.brakeTarget = 1;
      } else if (code === 'Space') {
        e.preventDefault();
        held.clutch = true;
        sim.clutchPedalTarget = 1;
      } else if (!e.repeat) {
        if (code === 'KeyE') {
          sim.shiftUp();
          syncSnapNow();
        } else if (code === 'KeyQ') {
          sim.shiftDown();
          syncSnapNow();
        } else if (code === 'KeyN') {
          sim.setNeutral();
          syncSnapNow();
        } else if (code === 'KeyR') {
          sim.setGear(-1);
          syncSnapNow();
        } else if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4' || code === 'Digit5') {
          sim.setGear(Number(code.replace('Digit', '')));
          syncSnapNow();
        } else if (code === 'KeyK') {
          sim.setKey(sim.key === 'off' ? 'on' : 'off');
          syncSnapNow();
        } else if (code === 'Enter') {
          sim.setCranking(true);
          syncSnapNow();
        } else if (code === 'KeyC') {
          sim.armAccelTest();
          syncSnapNow();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const sim = simRef.current;
      if (!sim) return;
      const code = e.code;
      const gasKey = keyScheme === 'wasd' ? 'KeyW' : 'ArrowUp';
      const brakeKey = keyScheme === 'wasd' ? 'KeyS' : 'ArrowDown';

      if (code === gasKey && held.gas) {
        held.gas = false;
        sim.throttleTarget = 0;
      } else if (code === brakeKey && held.brake) {
        held.brake = false;
        sim.brakeTarget = 0;
      } else if (code === 'Space' && held.clutch) {
        held.clutch = false;
        sim.clutchPedalTarget = 0;
      } else if (code === 'Enter') {
        sim.setCranking(false);
        syncSnapNow();
      }
    };

    const onBlur = () => {
      const sim = simRef.current;
      if (!sim) return;
      held.gas = false;
      held.brake = false;
      held.clutch = false;
      sim.throttleTarget = 0;
      sim.brakeTarget = 0;
      sim.clutchPedalTarget = 0;
      sim.setCranking(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [keyScheme, syncSnapNow, unlockAudio]);

  const activeGearbox = useMemo(
    () => GEARBOX_OPTIONS.find((g) => g.id === cfg.gearboxId) ?? GEARBOX_OPTIONS[0],
    [cfg.gearboxId]
  );

  const handleCloseTour = () => {
    setTourOpen(false);
    try {
      localStorage.setItem(TOUR_SEEN_KEY, '1');
    } catch {
      // ignore
    }
  };

  const handleApplyFacelift = (
    nextFacelift: FaceliftStyle,
    styleOverrides?: Partial<PartStyleConfig>,
    resetExtras = false
  ) => {
    setFacelift(nextFacelift);
    setPartStyles((prev) => ({
      ...prev,
      grille: styleOverrides?.grille ?? (nextFacelift === '1982' ? 'black' : 'izh-ref'),
      head: styleOverrides?.head ?? (nextFacelift === '1982' ? 'round-82' : 'izh-ref'),
      ...(resetExtras
        ? {
            mudflaps: styleOverrides?.mudflaps ?? 'stock',
            roofRack: styleOverrides?.roofRack ?? false,
            rallyFog: styleOverrides?.rallyFog ?? false,
            strutBrace: styleOverrides?.strutBrace ?? false,
          }
        : {
            ...(styleOverrides?.mudflaps !== undefined ? { mudflaps: styleOverrides.mudflaps } : {}),
            ...(styleOverrides?.roofRack !== undefined ? { roofRack: styleOverrides.roofRack } : {}),
            ...(styleOverrides?.rallyFog !== undefined ? { rallyFog: styleOverrides.rallyFog } : {}),
            ...(styleOverrides?.strutBrace !== undefined ? { strutBrace: styleOverrides.strutBrace } : {}),
          }),
    }));
  };

  const handleApplyShowroom = (preset: ShowroomPreset) => {
    unlockAudio();
    handleApplyFacelift(preset.facelift, preset.partStyle, true);
    setBodyColorId(preset.bodyColor);
    setCfg((prev) => {
      const merged: VehicleConfig = {
        ...prev,
        ...preset.cfg,
        engine: normalizeEngineConfig({
          ...prev.engine,
          ...(preset.cfg.engine ?? {}),
        }),
        showroomId: preset.id,
      };
      merged.showroomSig = buildVehicleSignature(merged);
      return merged;
    });
    simRef.current?.log(`Загружен профиль шоу-рума: ${preset.name}`, 'info');
    syncSnapNow();
  };

  const handleSaveToCompare = () => {
    const sim = simRef.current;
    if (!sim) return;
    const spec = sim.spec;
    const issues = checkCompatibility(cfg.engine, spec, cfg.fuel, {
      exhaustLimitRpm: sim.model.exhaustLimitRpm,
      gearboxId: activeGearbox.id,
      gearboxType: activeGearbox.type,
    });
    const gb = activeGearbox.id === 'custom'
      ? { ...activeGearbox, gears: [...cfg.customGears] }
      : activeGearbox;
    const wheelR = cfg.tireCustom
      ? tireRadiusFromSpec(cfg.tireCustom)
      : (TIRE_OPTIONS.find((t) => t.id === cfg.tireId)?.radius ?? 0.283);

    const newSnap: CompareSnapshot = {
      id: Date.now(),
      label: `${cfg.showroomId || cfg.presetId} (${Math.round(spec.displacementL * 1000)} см³)`,
      color: COMPARE_PALETTE[compareList.length % COMPARE_PALETTE.length],
      hidden: false,
      redline: spec.redline,
      vsh: sim.model.wotCurve(100),
      gearing: {
        gears: [...gb.gears],
        fd: cfg.fd,
        wheelRadius: wheelR,
      },
      metrics: {
        dispCc: Math.round(spec.displacementL * 1000),
        powerHp: Math.round(spec.peakPowerHp),
        powerRpm: spec.peakPowerRpm,
        torqueNm: Math.round(spec.peakTorqueNm),
        torqueRpm: spec.peakTorqueRpm,
        compression: spec.compression,
        requiredRon: Math.round(spec.requiredRon),
        accel0100: spec.accel0100,
        maxSpeedKmh: spec.maxSpeedKmh,
        gearboxShort: gb.short,
        gearsCount: gb.gears.length,
        fd: cfg.fd,
        massKg: ENGINE_CONSTANTS.curbMassKg + cfg.payload,
        pistonSpeedMs: spec.pistonSpeedAtRedline,
        rodRatio: spec.rodRatio,
        fuelRon: FUEL_RON[cfg.fuel],
        payloadKg: cfg.payload,
        cd: cfg.cd,
        frontalArea: cfg.frontalArea,
        tireName: sim.cfg.tire.name,
        tireRadius: wheelR,
      },
      issues,
      setup: JSON.parse(JSON.stringify(cfg)),
    };

    setCompareList((prev) => [newSnap, ...prev].slice(0, 8));
    sim.log(`Сборка «${newSnap.label}» сохранена в сравнение.`, 'ok');
    syncSnapNow();
  };

  const simSpec = simRef.current!.spec;

  return (
    <div className="izh-desk pb-3 lg:pb-0" onPointerDown={unlockAudio}>
      {/* Top 1973 Magazine Masthead */}
      <header className="izh-masthead sticky top-0 z-30 shrink-0">
        <div className="mx-auto flex max-w-[1660px] flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:px-5">
          <div className="flex items-center gap-3">
            <span className="izh-logo text-sm sm:text-base">ЗА РУЛЁМ</span>
            <div>
              <h1 className="izh-masthead-title">
                Виртуальный гараж ИЖ-2125 «Комби»
                <span className="izh-stamp">№ 11 · 1973</span>
              </h1>
              <p className="izh-masthead-sub">
                Физический стенд УЗАМ-412 · КПП · 3D и диностенд DIN 70020
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = !muted;
                setMuted(next);
                audioRef.current?.unlock();
                audioRef.current?.setMuted(next);
              }}
              className="izh-btn whitespace-nowrap px-2 py-1 text-[10px]"
              aria-pressed={muted}
            >
              {muted ? 'Звук: ВЫКЛ' : 'Звук: ВКЛ'}
            </button>
            <div className="hidden w-20 shrink-0 sm:flex sm:items-center">
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(volume * 100)}
                onChange={(e) => {
                  const v = Number(e.target.value) / 100;
                  setVolume(v);
                  audioRef.current?.setVolume(v);
                }}
                aria-label="Громкость звука мотора"
                className="izh-range"
              />
            </div>
            <button
              type="button"
              onClick={() => setControlsOpen(true)}
              className="izh-btn whitespace-nowrap px-2 py-1 text-[10px]"
            >
              Клавиши
            </button>
            <button
              type="button"
              onClick={() => setTourOpen(true)}
              className="izh-btn whitespace-nowrap px-2 py-1 text-[10px]"
            >
              Гид
            </button>
          </div>
        </div>

        {/* Navigation Tab Bar */}
        <nav
          aria-label="Разделы журнала-симулятора"
          className="mx-auto flex max-w-[1660px] flex-wrap gap-1 border-t border-[#2b2b2b]/25 px-3 py-1 sm:px-5"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`tab-${t.id}`}
              data-active={tab === t.id}
              onClick={() => setTab(t.id)}
              className="izh-btn px-2.5 py-0.5 text-[10.5px]"
            >
              {t.label}
              {t.id === 'compare' && compareList.length > 0 ? ` (${compareList.length})` : ''}
            </button>
          ))}
        </nav>
      </header>

      {/* Main 1973 Double-Page Magazine Spread */}
      <main className="izh-spread-shell">
        <div className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden">
          {tab === 'garage' && (
          <GarageView
            cfg={cfg}
            gearbox={activeGearbox}
            redline={simSpec.redline}
            compression={simSpec.compression}
            snap={snap}
            snapRef={snapRef}
            liveRef={liveRef}
            env={env}
            onEnvChange={setEnv}
            bodyColorId={bodyColorId}
            onBodyColorChange={setBodyColorId}
            facelift={facelift}
            lights={lights}
            onLightsChange={setLights}
            partStyles={partStyles}
            road={road}
            onRoadChange={(r) => {
              setRoad(r);
              simRef.current?.setRoadSurface(r);
              syncSnapNow();
            }}
            slopeDeg={slopeDeg}
            onSlopeChange={(deg) => {
              setSlopeDeg(deg);
              simRef.current?.setSlopeDeg(deg);
            }}
            accelBest={simRef.current!.accelBestTime}
            accelArmed={simRef.current!.accelArmed}
            keyScheme={keyScheme}
            onSetKey={(pos: IgnitionKeyPos) => {
              unlockAudio();
              simRef.current?.setKey(pos);
              syncSnapNow();
            }}
            onSetCrank={(active: boolean) => {
              unlockAudio();
              simRef.current?.setCranking(active);
              syncSnapNow();
            }}
            onFastWarmUp={() => {
              unlockAudio();
              simRef.current?.fastWarmUp();
              syncSnapNow();
            }}
            onColdStart={(tempC: number) => {
              unlockAudio();
              simRef.current?.coldStart(tempC, tempC);
              syncSnapNow();
            }}
            onSetChoke={(v: number) => {
              simRef.current?.setChoke(v);
              syncSnapNow();
            }}
            onArmAccel={() => {
              simRef.current?.armAccelTest();
              syncSnapNow();
            }}
            onRepair={() => {
              simRef.current?.repair();
              syncSnapNow();
            }}
            onSetGear={(g: number) => {
              unlockAudio();
              if (g === 0) simRef.current?.setNeutral();
              else simRef.current?.setGear(g);
              syncSnapNow();
            }}
            onPedalTarget={(pedal, val) => {
              unlockAudio();
              const sim = simRef.current;
              if (!sim) return;
              if (pedal === 'gas') sim.throttleTarget = val;
              else if (pedal === 'brake') sim.brakeTarget = val;
              else sim.clutchPedalTarget = val;
            }}
            onOpenJournal={() => setTab('journal')}
          />
        )}

        {tab === 'engine' && (
          <EnginePosterView
            engine={cfg.engine}
            gearboxId={cfg.gearboxId}
            spec={simSpec}
            snap={snap}
            snapRef={snapRef}
            liveRef={liveRef}
          />
        )}

        {tab === 'tune' && (
          <TuningWorkshopView
            cfg={cfg}
            snap={snap}
            snapRef={snapRef}
            liveRef={liveRef}
            env={env}
            bodyColorId={bodyColorId}
            onBodyColorChange={setBodyColorId}
            facelift={facelift}
            onFaceliftChange={handleApplyFacelift}
            lights={lights}
            partStyles={partStyles}
            onPartStylesChange={setPartStyles}
            ambientC={ambientC}
            onAmbientChange={(c) => {
              setAmbientC(c);
              simRef.current?.setAmbient(c);
            }}
            altitudeM={altitudeM}
            onAltitudeChange={(m) => {
              setAltitudeM(m);
              simRef.current?.setAltitude(m);
            }}
            onUpdateConfig={(updater) => {
              setCfg((prev) => updater(prev));
            }}
            onApplyShowroom={handleApplyShowroom}
            onSaveToCompare={handleSaveToCompare}
            onResetDefault={() => {
              setCfg(DEFAULT_VEHICLE_CONFIG);
              simRef.current?.log('Конфигурация сброшена на заводскую 1973 г.', 'info');
              syncSnapNow();
            }}
            compareList={compareList}
          />
        )}

        {tab === 'dyno' && (
          <DynoStandView
            cfg={cfg}
            snap={snap}
            ambientC={ambientC}
            altitudeM={altitudeM}
            bodyColorId={bodyColorId}
            facelift={facelift}
            lights={lights}
            partStyles={partStyles}
            onFastWarmUp={() => {
              unlockAudio();
              simRef.current?.fastWarmUp();
              syncSnapNow();
            }}
          />
        )}

        {tab === 'electric' && <ElectroDiagramView />}

        {tab === 'journal' && (
          <JournalView
            snap={snap}
            onClear={() => {
              simRef.current?.clearJournal();
              syncSnapNow();
            }}
            onRepair={() => {
              simRef.current?.repair();
              syncSnapNow();
            }}
          />
        )}

        {tab === 'compare' && (
          <CompareView
            cfg={cfg}
            ambientC={ambientC}
            altitudeM={altitudeM}
            compareList={compareList}
            onSaveCurrent={handleSaveToCompare}
            onToggleHidden={(id) =>
              setCompareList((prev) =>
                prev.map((item) => (item.id === id ? { ...item, hidden: !item.hidden } : item))
              )
            }
            onRename={(id, label) =>
              setCompareList((prev) =>
                prev.map((item) => (item.id === id ? { ...item, label } : item))
              )
            }
            onSetColor={(id, color) =>
              setCompareList((prev) =>
                prev.map((item) => (item.id === id ? { ...item, color } : item))
              )
            }
            onDelete={(id) => setCompareList((prev) => prev.filter((item) => item.id !== id))}
            onLoadSnapshot={(item) => {
              const sanitized = sanitizeConfig(item.setup);
              setCfg((prev) => ({
                ...prev,
                ...sanitized,
                engine: normalizeEngineConfig({
                  ...prev.engine,
                  ...(sanitized.engine ?? {}),
                }),
              }));
              setTab('garage');
              simRef.current?.log(`Загружена сборка из сравнения: ${item.label}`, 'info');
              syncSnapNow();
            }}
          />
        )}
        </div>

        <footer className="izh-colophon flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-1.5">
          <span>ИЖМАШ · УЗАМ-412 · ИЖ-2125 «КОМБИ» (1973–1982)</span>
          <span>
            {(simSpec.displacementL * 1000).toFixed(0)} см³ · {Math.round(simSpec.peakPowerHp)} л.с. ·{' '}
            {Math.round(simSpec.peakTorqueNm)} Н·м · Vmax {simSpec.maxSpeedKmh} км/ч
          </span>
        </footer>
      </main>

      <TourModal
        open={tourOpen}
        onClose={handleCloseTour}
        onNavigateTab={(nextTab) => setTab(nextTab as TabId)}
      />

      <ControlsModal
        open={controlsOpen}
        onClose={() => setControlsOpen(false)}
        keyScheme={keyScheme}
        onKeySchemeChange={setKeyScheme}
        autoClutch={cfg.autoClutch}
        onAutoClutchChange={(v) => setCfg((prev) => ({ ...prev, autoClutch: v }))}
        pedalFeel={cfg.pedalFeel}
        onPedalFeelChange={(f) => {
          setCfg((prev) => ({ ...prev, pedalFeel: f }));
          if (simRef.current) simRef.current.pedalFeel = f;
        }}
      />
    </div>
  );
}
