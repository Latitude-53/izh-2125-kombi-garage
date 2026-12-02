import { PartStyleConfig } from '../sim/types';

export interface FrontFasciaLayout {
  isStock1973: boolean;
  isClassicGrille: boolean;
  isBlackOrMeshGrille: boolean;
  isAzlkGrille: boolean;
  isRound82: boolean;
  isBlackFer: boolean;
  isRallyAzlk: boolean;
  isFerOptic: boolean;
  isDarkGrille: boolean;
  useBlackSpectacles: boolean;
  showNativeGrille: boolean;
  showNativeSpectacles: boolean;
  showCenterGrilleBar: boolean;
  showIzhBadge: boolean;
  showAzlkBadge: boolean;
  showBlindBackFull: boolean;
  showBlindBackCenter: boolean;
  showCornerLamps: boolean;
  showBumperSignals: boolean;
  showAzlkBumper: boolean;
  showBumperOverriders: boolean;
  cornerAmberTop: boolean;
  zGrilleHalf: number;
  zHeadOuter: number;
  opticCenterZ: number;
  opticHalfWidth: number;
  transitionStartZ: number;
  transitionEndZ: number;
  haloZ: number;
  parkHaloPos: { x: number; y: number; zAbs: number };
}

export const FRONT_BAY_HALF_WIDTH = 0.728;
export const AZLK_GRILLE_BASE_HALF_WIDTH = 0.440;

export function computeFrontFasciaLayout(ps: Pick<PartStyleConfig, 'grille' | 'head'>): FrontFasciaLayout {
  const isClassicGrille = ps.grille === 'izh-ref' || ps.grille === 'early';
  const isBlackOrMeshGrille = ps.grille === 'black' || ps.grille === 'mesh';
  const isAzlkGrille = ps.grille === 'azlk' || ps.grille === 'horz';
  const isDarkGrille = isBlackOrMeshGrille || isAzlkGrille;

  const isRound82 = ps.head === 'round-82' || ps.head === 'twin';
  const isBlackFer = ps.head === 'black-fer';
  const isRallyAzlk = ps.head === 'azlk-rally';
  const isFerOptic = !isRound82 && !isRallyAzlk;

  // 1973 reference geometry remains untouched when classic grille is paired with FER optics (chrome or smoke/crystal)
  const isStock1973 = isClassicGrille && (ps.head === 'izh-ref' || ps.head === 'smoke' || ps.head === 'crystal');

  // Native 1973 Chassis[3]/Chassis[13/14] spectacle fit is used whenever a classic grille is paired with FER optics
  const showNativeSpectacles = isClassicGrille && isFerOptic;

  const useBlackSpectacles = isRound82 || isBlackFer || isRallyAzlk || isDarkGrille;

  const zGrilleHalf = isClassicGrille
    ? 0.382
    : isBlackOrMeshGrille
      ? 0.326
      : isFerOptic
        ? 0.386
        : AZLK_GRILLE_BASE_HALF_WIDTH;

  const showCornerLamps = !isRallyAzlk;
  const showBumperSignals = isRallyAzlk;
  const showAzlkBumper = isAzlkGrille || isRallyAzlk;
  const showBumperOverriders = !showAzlkBumper;
  const zHeadOuter = showCornerLamps ? 0.620 : 0.720;

  let opticCenterZ = 0.504;
  let opticHalfWidth = 0.116;
  if (isRallyAzlk) {
    opticCenterZ = 0.580;
    opticHalfWidth = 0.140;
  } else if (isRound82) {
    opticCenterZ = 0.528;
    opticHalfWidth = 0.094;
  }

  const transitionStartZ = zGrilleHalf - 0.003;
  const transitionEndZ = opticCenterZ - opticHalfWidth + 0.004;

  const showBlindBackFull = !isStock1973 && !showNativeSpectacles;
  const showBlindBackCenter = isStock1973 || showNativeSpectacles;

  return {
    isStock1973,
    isClassicGrille,
    isBlackOrMeshGrille,
    isAzlkGrille,
    isRound82,
    isBlackFer,
    isRallyAzlk,
    isFerOptic,
    isDarkGrille,
    useBlackSpectacles,
    showNativeGrille: isClassicGrille,
    showNativeSpectacles,
    showCenterGrilleBar: isClassicGrille,
    showIzhBadge: isClassicGrille || isBlackOrMeshGrille,
    showAzlkBadge: isAzlkGrille,
    showBlindBackFull,
    showBlindBackCenter,
    showCornerLamps,
    showBumperSignals,
    showAzlkBumper,
    showBumperOverriders,
    cornerAmberTop: isRound82,
    zGrilleHalf,
    zHeadOuter,
    opticCenterZ,
    opticHalfWidth,
    transitionStartZ,
    transitionEndZ,
    haloZ: opticCenterZ,
    parkHaloPos: isRallyAzlk
      ? { x: -2.106, y: 0.439, zAbs: 0.533 }
      : { x: -2.022, y: isRound82 ? 0.566 : 0.675, zAbs: 0.675 },
  };
}
