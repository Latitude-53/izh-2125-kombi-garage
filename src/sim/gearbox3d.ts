import { GEARBOX_OPTIONS } from './catalog';

export type EngineHotspotSection = 'block' | 'cam' | 'intake' | 'fuel' | 'gearbox';

export type Gearbox3DKind = '4mt' | '5mt' | 'at';

export interface Gearbox3DProfile {
  kind: Gearbox3DKind;
  label: string;
  casingLength: number;
  tailLength: number;
  bellRadius: number;
  activeRatio: number;
  outputSpinMult: number;
}

export function getGearbox3DProfile(
  gearboxId: string | undefined,
  activeGear: number
): Gearbox3DProfile {
  const opt = GEARBOX_OPTIONS.find((g) => g.id === gearboxId) ?? GEARBOX_OPTIONS[0];
  const kind: Gearbox3DKind =
    opt.type === 'at'
      ? 'at'
      : opt.gears.length >= 5
        ? '5mt'
        : '4mt';

  const casingLength = kind === '4mt' ? 0.19 : kind === '5mt' ? 0.24 : 0.25;
  const tailLength = kind === '4mt' ? 0.11 : kind === '5mt' ? 0.145 : 0.13;
  const bellRadius = kind === 'at' ? 0.134 : 0.122;

  let activeRatio = 0;
  let outputSpinMult = 0;
  if (activeGear === -1) {
    activeRatio = -3.8;
    outputSpinMult = 1 / -3.8;
  } else if (activeGear >= 1) {
    const idx = Math.min(Math.max(0, Math.round(activeGear) - 1), opt.gears.length - 1);
    activeRatio = opt.gears[idx] ?? 1;
    outputSpinMult = activeRatio > 0 ? 1 / activeRatio : 0;
  }

  return {
    kind,
    label: opt.short,
    casingLength,
    tailLength,
    bellRadius,
    activeRatio,
    outputSpinMult,
  };
}

export interface StrokeColorResult {
  colorHex: number;
  opacity: number;
}

export function getStrokeVisualColor(cylThetaDeg: number, isActive: boolean): StrokeColorResult {
  if (!isActive) return { colorHex: 0xff7b1c, opacity: 0 };
  const deg = ((cylThetaDeg % 720) + 720) % 720;
  if (deg < 115) {
    const burn = Math.max(0, 1 - deg / 115);
    return { colorHex: 0xff7b1c, opacity: burn * 0.78 };
  }
  if (deg >= 180 && deg < 355) {
    const t = (deg - 180) / 175;
    return { colorHex: 0xd9480f, opacity: Math.sin(t * Math.PI) * 0.24 };
  }
  if (deg >= 360 && deg < 540) {
    const t = (deg - 360) / 180;
    return { colorHex: 0x38bdf8, opacity: Math.sin(t * Math.PI) * 0.28 };
  }
  if (deg >= 540 && deg < 705) {
    const t = (deg - 540) / 165;
    return { colorHex: 0xfde68a, opacity: t * 0.22 };
  }
  return { colorHex: 0xff7b1c, opacity: 0 };
}
