import React, { useEffect, useRef } from 'react';
import { ENGINE_CONSTANTS } from '../sim/catalog';
import { calcCamPhaseTiming, clamp, pistonTravelMm } from '../sim/engineModel';
import type { EngineConfig, SimSnapshot } from '../sim/types';

import type { LiveCarTelemetry } from '../scene/IzhGarageScene';

export type CutawayStyle = 'engraving' | 'crt';

interface EngineCutawayCanvasProps {
  engine: EngineConfig;
  compression: number;
  snapRef: React.MutableRefObject<SimSnapshot>;
  liveRef?: React.MutableRefObject<LiveCarTelemetry>;
  styleMode: CutawayStyle;
  manualCrankDeg?: number | null;
  heightClass?: string;
}

const STROKE_NAMES = ['Впуск', 'Сжатие', 'Рабочий ход', 'Выпуск'] as const;
const UZAM_TILT_RAD = -0.34; // ~19.5° authentic UZAM-412 slant angle

function drawDiagonalHatch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  step: number,
  strokeStyle: string
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  for (let d = -h; d < w + h; d += step) {
    ctx.moveTo(x + d, y);
    ctx.lineTo(x + d - h, y + h);
  }
  ctx.stroke();
  ctx.restore();
}

function drawHelicalSpring(
  ctx: CanvasRenderingContext2D,
  x: number,
  topY: number,
  botY: number,
  halfW: number,
  coils: number,
  color: string
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x - halfW, topY);
  const steps = coils * 2;
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const sx = i % 2 === 1 ? x + halfW : x - halfW;
    ctx.lineTo(sx, topY + (botY - topY) * t);
  }
  ctx.stroke();
  ctx.restore();
}

export const EngineCutawayCanvas: React.FC<EngineCutawayCanvasProps> = ({
  engine,
  compression,
  snapRef,
  liveRef,
  styleMode,
  manualCrankDeg = null,
  heightClass = 'h-[260px] sm:h-[290px]',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({ engine, compression, styleMode, manualCrankDeg });
  propsRef.current = { engine, compression, styleMode, manualCrankDeg };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;
    let thetaDeg = 0;
    let prevT = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevT) / 1000));
      prevT = now;

      const { engine: eng, compression: cr, styleMode: mode, manualCrankDeg: manualDeg } = propsRef.current;
      const snap = snapRef.current;
      const live = liveRef?.current;
      const isActive = Boolean(live ? live.running || live.cranking : snap.running || snap.cranking);
      const liveRpm = live?.rpm ?? snap.rpm;
      const liveChoke = live?.choke ?? snap.choke;

      if (manualDeg !== null) {
        thetaDeg = ((manualDeg % 720) + 720) % 720;
      } else {
        const rpmVis = isActive ? clamp(liveRpm, 0, 8000) : 0;
        const visDegPerSec = rpmVis > 0 ? 250 * Math.pow(rpmVis / 600, 0.72) : 0;
        thetaDeg = (thetaDeg + visDegPerSec * dt) % 720;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
      }

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);
        const w = rect.width || 480;
        const h = rect.height || 280;

        const isCrt = mode === 'crt';
        const fg = isCrt ? '#7ee098' : '#24221f';
        const dim = isCrt ? 'rgba(126,224,152,0.52)' : '#6b6353';
        const hatch = isCrt ? 'rgba(126,224,152,0.22)' : 'rgba(43,43,43,0.22)';
        const accent = isCrt ? '#a7f3d0' : '#c1272d';
        const cool = isCrt ? '#6ee7b7' : '#1d5c8f';
        const amber = isCrt ? '#fde68a' : '#d97706';

        ctx.clearRect(0, 0, w, h);
        if (!isCrt) {
          ctx.fillStyle = '#fffdf8';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(43, 43, 43, 0.038)';
          ctx.lineWidth = 1;
          for (let gx = 48; gx < w; gx += 48) {
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, h);
            ctx.stroke();
          }
          for (let gy = 48; gy < h; gy += 48) {
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(w, gy);
            ctx.stroke();
          }
        }

        const bore = clamp(eng.bore, 64, 100);
        const stroke = clamp(eng.stroke, 56, 110);

        const lx = Math.max(w * 0.61, 250);
        const availW = Math.max(180, lx - 24);
        const scale = clamp(
          Math.min((h * 0.72) / 310, (availW * 0.5) / 185),
          0.42,
          1.35
        );

        const crankX = Math.max(102, availW * 0.44);
        const crankY = h * 0.745;
        const crankR = (stroke / 2) * scale;
        const rodL = ENGINE_CONSTANTS.rodLengthMm * scale;
        const cylW = bore * scale;

        const rad = (thetaDeg * Math.PI) / 180;
        const travelMm = pistonTravelMm(rad, stroke, ENGINE_CONSTANTS.rodLengthMm);

        // Local coordinates relative to crank center (0, 0) along tilted axis (-Y = up toward head)
        const tdcLocalY = -(crankR + rodL);
        const pistonTopLocalY = tdcLocalY + travelMm * scale;
        const pinLocalY = pistonTopLocalY + 17 * scale;
        const chamberH = clamp((cylW * 0.36) / Math.max(cr - 1, 1.5), 8, 18);
        const deckLocalY = tdcLocalY - 3 * scale;
        const headRoofLocalY = deckLocalY - chamberH;

        const crankPinLocalX = crankR * Math.sin(rad);
        const crankPinLocalY = -crankR * Math.cos(rad);

        const phaseIdx = thetaDeg < 180 ? 2 : thetaDeg < 360 ? 3 : thetaDeg < 540 ? 0 : 1;
        const phaseName = STROKE_NAMES[phaseIdx];

        const cam = calcCamPhaseTiming(eng.camDuration ?? 260, eng.camLift ?? 9.5, eng.camPhaseShift ?? 0);
        const normAngle = (a: number) => ((a % 720) + 720) % 720;
        const liftPulse = (centerDeg: number, dur: number) => {
          const wrapped = ((((thetaDeg - centerDeg) % 720) + 1080) % 720) - 360;
          const d = Math.abs(wrapped);
          if (d > dur / 2) return 0;
          return Math.cos((d / (dur / 2)) * (Math.PI / 2)) * (eng.camLift ?? 9.5) * 0.75 * scale;
        };
        const intakeLift = liftPulse(360 + cam.intakeCenter, eng.camDuration ?? 260);
        const exhaustLift = liftPulse(360 - cam.exhaustCenter, eng.camDuration ?? 260);

        const jacketW = 11 * scale;
        const outerWallW = 8 * scale;
        const sleeveBotY = -crankR * 0.42;

        // World transforms of lower crankcase corners so block joins level oil pan without gap
        const toWorld = (lxLocal: number, lyLocal: number): [number, number] => [
          crankX + lxLocal * Math.cos(UZAM_TILT_RAD) - lyLocal * Math.sin(UZAM_TILT_RAD),
          crankY + lxLocal * Math.sin(UZAM_TILT_RAD) + lyLocal * Math.cos(UZAM_TILT_RAD),
        ];

        const [skirtLeftX, skirtLeftY] = toWorld(-cylW / 2 - jacketW - outerWallW, sleeveBotY);
        const [skirtRightX, skirtRightY] = toWorld(cylW / 2 + jacketW + outerWallW, sleeveBotY);

        // ---------------------------------------------------------------
        // 1. UNROTATED LEVEL LOWER SUMP, CRANKCASE SKIRTS, OIL STRAINER, FILTER & DIPSTICK
        // ---------------------------------------------------------------
        const sumpTopY = Math.max(skirtLeftY, skirtRightY) + 18 * scale;
        const sumpLeft = Math.min(skirtLeftX - 8 * scale, crankX - cylW * 0.9);
        const sumpRight = Math.max(skirtRightX + 16 * scale, crankX + cylW * 1.12);
        const sumpBotY = Math.min(h - 14, crankY + crankR + 30 * scale);

        // Oil level fill inside sump
        ctx.fillStyle = isCrt ? 'rgba(126, 224, 152, 0.11)' : 'rgba(217, 119, 6, 0.13)';
        ctx.beginPath();
        ctx.moveTo(sumpLeft + 3, sumpTopY + (sumpBotY - sumpTopY) * 0.36);
        ctx.lineTo(sumpRight - 3, sumpTopY + (sumpBotY - sumpTopY) * 0.36);
        ctx.lineTo(sumpRight - 10, sumpBotY - 3);
        ctx.lineTo(sumpLeft + 10, sumpBotY - 3);
        ctx.closePath();
        ctx.fill();

        // Bridge slanted crankcase skirts cleanly down into horizontal oil pan flange
        ctx.strokeStyle = fg;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(skirtLeftX, skirtLeftY);
        ctx.lineTo(sumpLeft, sumpTopY);
        ctx.lineTo(sumpLeft, sumpBotY - 8);
        ctx.quadraticCurveTo(sumpLeft, sumpBotY, sumpLeft + 10, sumpBotY);
        ctx.lineTo(sumpRight - 10, sumpBotY);
        ctx.quadraticCurveTo(sumpRight, sumpBotY, sumpRight, sumpBotY - 8);
        ctx.lineTo(sumpRight, sumpTopY);
        ctx.lineTo(skirtRightX, skirtRightY);
        ctx.stroke();

        // Flange mounting ledge
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(sumpLeft - 5, sumpTopY);
        ctx.lineTo(sumpLeft + 6, sumpTopY);
        ctx.moveTo(sumpRight - 6, sumpTopY);
        ctx.lineTo(sumpRight + 5, sumpTopY);
        ctx.stroke();

        // Cast aluminum cooling fins along sump belly & walls (#14)
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.2;
        for (let fx = sumpLeft + 14; fx <= sumpRight - 14; fx += 7) {
          ctx.beginPath();
          ctx.moveTo(fx, sumpBotY);
          ctx.lineTo(fx, sumpBotY + 5);
          ctx.stroke();
        }
        for (let fy = sumpTopY + 6; fy <= sumpBotY - 10; fy += 6.5) {
          ctx.beginPath();
          ctx.moveTo(sumpLeft - 5.5, fy);
          ctx.lineTo(sumpLeft, fy);
          ctx.moveTo(sumpRight, fy);
          ctx.lineTo(sumpRight + 5.5, fy);
          ctx.stroke();
        }

        // Oil pickup strainer bell & suction tube (#13)
        const pickupX = crankX + cylW * 0.16;
        const pickupY = sumpBotY - 10;
        ctx.strokeStyle = amber;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(pickupX, pickupY);
        ctx.lineTo(pickupX + 10 * scale, crankY + 6 * scale);
        ctx.stroke();
        ctx.fillStyle = isCrt ? 'rgba(253,230,138,0.18)' : 'rgba(217,119,6,0.22)';
        ctx.strokeStyle = amber;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(pickupX - 15 * scale, pickupY + 4.5);
        ctx.lineTo(pickupX + 15 * scale, pickupY + 4.5);
        ctx.lineTo(pickupX + 8 * scale, pickupY - 3);
        ctx.lineTo(pickupX - 8 * scale, pickupY - 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Angled oil dipstick ("щуп", #10) outside crankcase right wall
        ctx.strokeStyle = cool;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sumpRight - 16 * scale, sumpBotY - 8);
        ctx.lineTo(sumpRight + 24 * scale, crankY - 68 * scale);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(sumpRight + 26 * scale, crankY - 72 * scale, 4, 0, Math.PI * 2);
        ctx.stroke();

        // Cutaway Oil Filter canister mounted low on right crankcase boss (#12)
        ctx.save();
        ctx.translate(sumpRight + 10, sumpTopY + 10 * scale);
        ctx.rotate(0.42);
        ctx.strokeStyle = dim;
        ctx.fillStyle = isCrt ? 'rgba(126,224,152,0.12)' : 'rgba(107,99,83,0.12)';
        ctx.fillRect(-9 * scale, -13 * scale, 20 * scale, 26 * scale);
        ctx.strokeRect(-9 * scale, -13 * scale, 20 * scale, 26 * scale);
        ctx.restore();

        // ---------------------------------------------------------------
        // 2. ROTATED 20° UZAM-412 CYLINDER BLOCK, HEMISPHERICAL HEAD, VALVES, OHC CAM & PISTON
        // ---------------------------------------------------------------
        ctx.save();
        ctx.translate(crankX, crankY);
        ctx.rotate(UZAM_TILT_RAD);

        // Gas charge fill inside cylinder & hemi chamber
        let gasColor = 'transparent';
        if (phaseIdx === 0) {
          gasColor = isCrt ? 'rgba(110, 231, 183, 0.18)' : 'rgba(59, 130, 246, 0.19)';
        } else if (phaseIdx === 1) {
          const compT = (thetaDeg - 540) / 180;
          gasColor = isCrt
            ? `rgba(126, 224, 152, ${0.12 + 0.18 * compT})`
            : `rgba(217, 119, 6, ${0.14 + 0.24 * compT})`;
        } else if (phaseIdx === 2) {
          const burn = Math.max(0, 1 - thetaDeg / 140);
          gasColor = isCrt
            ? `rgba(167, 243, 208, ${0.15 + 0.34 * burn})`
            : `rgba(225, 45, 45, ${0.14 + 0.44 * burn})`;
        } else {
          gasColor = isCrt ? 'rgba(126, 224, 152, 0.09)' : 'rgba(107, 99, 83, 0.16)';
        }
        ctx.fillStyle = gasColor;
        ctx.beginPath();
        ctx.moveTo(-cylW / 2 + 2, pistonTopLocalY);
        ctx.lineTo(-cylW / 2 + 2, deckLocalY);
        ctx.quadraticCurveTo(0, headRoofLocalY - 12 * scale, cylW / 2 - 2, deckLocalY);
        ctx.lineTo(cylW / 2 - 2, pistonTopLocalY);
        ctx.closePath();
        ctx.fill();

        const sleeveTopY = deckLocalY;
        drawDiagonalHatch(
          ctx,
          -cylW / 2 - jacketW - outerWallW,
          sleeveTopY,
          outerWallW,
          sleeveBotY - sleeveTopY,
          6,
          hatch
        );
        drawDiagonalHatch(
          ctx,
          cylW / 2 + jacketW,
          sleeveTopY,
          outerWallW,
          sleeveBotY - sleeveTopY,
          6,
          hatch
        );

        // Wet sleeve liner walls + coolant jacket tint
        ctx.fillStyle = isCrt ? 'rgba(110,231,183,0.08)' : 'rgba(29,92,143,0.12)';
        ctx.fillRect(-cylW / 2 - jacketW, sleeveTopY + 4, jacketW - 2, sleeveBotY - sleeveTopY - 10);
        ctx.fillRect(cylW / 2 + 2, sleeveTopY + 4, jacketW - 2, sleeveBotY - sleeveTopY - 10);

        ctx.strokeStyle = fg;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-cylW / 2, sleeveTopY);
        ctx.lineTo(-cylW / 2, sleeveBotY);
        ctx.moveTo(cylW / 2, sleeveTopY);
        ctx.lineTo(cylW / 2, sleeveBotY);
        ctx.moveTo(-cylW / 2 - 3, sleeveTopY);
        ctx.lineTo(-cylW / 2 - 3, sleeveBotY);
        ctx.moveTo(cylW / 2 + 3, sleeveTopY);
        ctx.lineTo(cylW / 2 + 3, sleeveBotY);
        ctx.moveTo(-cylW / 2 - jacketW - outerWallW, sleeveTopY);
        ctx.lineTo(-cylW / 2 - jacketW - outerWallW, sleeveBotY);
        ctx.moveTo(cylW / 2 + jacketW + outerWallW, sleeveTopY);
        ctx.lineTo(cylW / 2 + jacketW + outerWallW, sleeveBotY);
        ctx.stroke();

        // Cylinder Head casting outline + Valve Cover crown arch (#1, #2, #3)
        const headTopLocalY = headRoofLocalY - 46 * scale;
        const vcCrownY = headTopLocalY - 34 * scale;

        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-cylW / 2 - jacketW - outerWallW, deckLocalY);
        ctx.lineTo(-cylW / 2, deckLocalY);
        ctx.quadraticCurveTo(0, headRoofLocalY - 12 * scale, cylW / 2, deckLocalY);
        ctx.lineTo(cylW / 2 + jacketW + outerWallW, deckLocalY);
        ctx.stroke();

        // Exhaust port & bolted manifold flange exiting LEFT (-X local, #17)
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-cylW / 2 - jacketW - outerWallW - 22 * scale, deckLocalY - 12 * scale);
        ctx.lineTo(-cylW * 0.25, headRoofLocalY + 2);
        ctx.moveTo(-cylW / 2 - jacketW - outerWallW - 22 * scale, deckLocalY + 4 * scale);
        ctx.lineTo(-cylW * 0.25, deckLocalY - 2);
        ctx.moveTo(-cylW / 2 - jacketW - outerWallW - 22 * scale, deckLocalY - 16 * scale);
        ctx.lineTo(-cylW / 2 - jacketW - outerWallW - 22 * scale, deckLocalY + 8 * scale);
        ctx.stroke();

        // Intake runner exiting RIGHT (+X local) cleanly to carburetor
        ctx.beginPath();
        ctx.moveTo(cylW * 0.22, headRoofLocalY);
        ctx.lineTo(cylW / 2 + jacketW + outerWallW + 24 * scale, deckLocalY - 14 * scale);
        ctx.moveTo(cylW * 0.26, deckLocalY - 2);
        ctx.lineTo(cylW / 2 + jacketW + outerWallW + 24 * scale, deckLocalY + 1 * scale);
        ctx.stroke();

        // Rounded arched Valve Cover shell + oil filler neck (#3)
        const vcW = cylW + jacketW * 2 + outerWallW * 1.4;
        ctx.beginPath();
        ctx.moveTo(-vcW / 2, headTopLocalY);
        ctx.lineTo(-vcW / 2, headTopLocalY - 12 * scale);
        ctx.quadraticCurveTo(-vcW * 0.42, vcCrownY, 0, vcCrownY - 3 * scale);
        ctx.quadraticCurveTo(vcW * 0.42, vcCrownY, vcW / 2, headTopLocalY - 12 * scale);
        ctx.lineTo(vcW / 2, headTopLocalY);
        ctx.stroke();

        // Oil filler cap neck at crown of valve cover (#3/#4)
        ctx.strokeRect(-13 * scale, vcCrownY - 14 * scale, 26 * scale, 10 * scale);
        ctx.fillStyle = fg;
        ctx.fillRect(-15 * scale, vcCrownY - 17 * scale, 30 * scale, 3.5 * scale);

        // Overhead Camshaft (center OHC circle + rotating lobe)
        const camY = headTopLocalY - 11 * scale;
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, camY, 7.5 * scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.save();
        ctx.translate(0, camY);
        ctx.rotate(rad * 0.5);
        ctx.fillStyle = isCrt ? 'rgba(126,224,152,0.28)' : 'rgba(43,43,43,0.18)';
        ctx.beginPath();
        ctx.arc(0, 0, 6 * scale, 0, Math.PI, false);
        ctx.quadraticCurveTo(0, -12 * scale, -6 * scale, 0);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // V-angled Valves (-24° Exhaust left, +22° Intake right), Helical Springs & Rocker Arms
        const drawUzamValve = (
          vx: number,
          vy: number,
          tilt: number,
          liftPx: number,
          rockerSide: -1 | 1,
          label: string,
          color: string
        ) => {
          ctx.save();
          ctx.translate(vx, vy);
          ctx.rotate(tilt);

          const springTopY = -28 * scale + liftPx * 0.72;
          const springBotY = -8 * scale;
          drawHelicalSpring(ctx, 0, springTopY, springBotY, 5 * scale, 4, color);

          ctx.strokeStyle = color;
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.moveTo(0, -31 * scale + liftPx);
          ctx.lineTo(0, 4 * scale + liftPx);
          ctx.stroke();

          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.moveTo(-8 * scale, 4 * scale + liftPx);
          ctx.lineTo(8 * scale, 4 * scale + liftPx);
          ctx.stroke();

          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(-6 * scale, springTopY);
          ctx.lineTo(6 * scale, springTopY);
          ctx.stroke();
          ctx.restore();

          // Pivoting rocker arm connecting OHC cam area to valve stem tip
          ctx.save();
          ctx.strokeStyle = fg;
          ctx.lineWidth = 2.2;
          const pivotX = rockerSide * 14 * scale;
          const pivotY = camY - 11 * scale;
          ctx.beginPath();
          ctx.moveTo(rockerSide * 4 * scale, camY - 7 * scale - liftPx * 0.35);
          ctx.lineTo(pivotX, pivotY);
          ctx.lineTo(vx + Math.sin(tilt) * (30 * scale - liftPx), vy - Math.cos(tilt) * (30 * scale - liftPx));
          ctx.stroke();
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.arc(pivotX, pivotY, 2.8 * scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          ctx.fillStyle = color;
          ctx.font = 'bold 8.5px monospace';
          ctx.fillText(label, rockerSide < 0 ? vx - 42 * scale : vx + 14 * scale, vcCrownY - 4 * scale);
        };

        drawUzamValve(-cylW * 0.22, headRoofLocalY + 2 * scale, -0.4, exhaustLift, -1, 'ВЫПУСК', accent);
        drawUzamValve(cylW * 0.22, headRoofLocalY + 2 * scale, 0.36, intakeLift, 1, 'ВПУСК', cool);

        // Angled Spark Plug entering cleanly on lower-left below exhaust port (ZERO valve collision!)
        ctx.save();
        ctx.translate(-cylW * 0.48, deckLocalY + 4 * scale);
        ctx.rotate(-1.22);
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, -24 * scale);
        ctx.lineTo(0, 7 * scale);
        ctx.stroke();
        ctx.fillStyle = isCrt ? '#153020' : '#f4efe6';
        ctx.fillRect(-3.2 * scale, -23 * scale, 6.4 * scale, 11 * scale);
        ctx.strokeRect(-3.2 * scale, -23 * scale, 6.4 * scale, 11 * scale);
        const sparkFlash =
          (snap.running || snap.cranking) && (normAngle(thetaDeg) < 28 || normAngle(thetaDeg) > 704);
        if (sparkFlash || (manualDeg !== null && normAngle(thetaDeg) <= 18)) {
          ctx.fillStyle = isCrt ? '#ffffff' : '#f59e0b';
          ctx.beginPath();
          ctx.arc(0, 9 * scale, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Crankcase teardrop counterweight & journal
        ctx.strokeStyle = dim;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, crankR + 12 * scale, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = isCrt ? 'rgba(126,224,152,0.16)' : 'rgba(43,43,43,0.14)';
        ctx.beginPath();
        ctx.arc(0, 0, crankR * 0.92, rad + Math.PI / 2 - 0.72, rad + Math.PI / 2 + 0.72);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fill();

        // Crank web & I-beam connecting rod
        ctx.strokeStyle = fg;
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(crankPinLocalX, crankPinLocalY);
        ctx.stroke();

        ctx.strokeStyle = isCrt ? '#9ef0b5' : '#4b5563';
        ctx.lineWidth = 4.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(crankPinLocalX, crankPinLocalY);
        ctx.lineTo(0, pinLocalY);
        ctx.stroke();

        // Domed/Dished Piston + 3 Rings + Hollow Pin Boss
        const pistonH = Math.max(21, 32 * scale);
        ctx.fillStyle = isCrt ? '#153020' : '#d6cfc0';
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.8;
        ctx.fillRect(-cylW / 2 + 2.5, pistonTopLocalY, cylW - 5, pistonH);
        ctx.strokeRect(-cylW / 2 + 2.5, pistonTopLocalY, cylW - 5, pistonH);

        for (let r = 0; r < 3; r += 1) {
          const ry = pistonTopLocalY + 5 + r * 4.2;
          ctx.beginPath();
          ctx.moveTo(-cylW / 2 + 2, ry);
          ctx.lineTo(cylW / 2 - 2, ry);
          ctx.stroke();
        }

        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(0, pinLocalY, 3.8, 0, Math.PI * 2);
        ctx.arc(crankPinLocalX, crankPinLocalY, 4.4, 0, Math.PI * 2);
        ctx.arc(0, 0, 4.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore(); // End rotated UZAM block frame

        // ---------------------------------------------------------------
        // 3. UPRIGHT K-126N TWIN-BARREL CARBURETOR ON HORIZONTAL INTAKE MANIFOLD (#7, #8)
        // ---------------------------------------------------------------
        const portX =
          crankX +
          (cylW / 2 + jacketW + outerWallW + 22 * scale) * Math.cos(UZAM_TILT_RAD) -
          (deckLocalY - 7 * scale) * Math.sin(UZAM_TILT_RAD);
        const portY =
          crankY +
          (cylW / 2 + jacketW + outerWallW + 22 * scale) * Math.sin(UZAM_TILT_RAD) +
          (deckLocalY - 7 * scale) * Math.cos(UZAM_TILT_RAD);

        const carbX = Math.min(lx - 42, portX + 34 * scale);
        const carbBaseY = portY - 4 * scale;

        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.6;
        // Horizontal intake manifold elbow & mounting flange
        ctx.beginPath();
        ctx.moveTo(portX - 4, portY - 8 * scale);
        ctx.lineTo(carbX + 14 * scale, carbBaseY - 7 * scale);
        ctx.moveTo(portX - 4, portY + 6 * scale);
        ctx.lineTo(carbX + 14 * scale, carbBaseY + 7 * scale);
        ctx.stroke();

        // Stepped K-126N carburetor body silhouette + sight window + air horn
        const cbW = 30 * scale;
        const cbH = 38 * scale;
        ctx.fillStyle = isCrt ? 'rgba(126,224,152,0.09)' : 'rgba(217,119,6,0.12)';
        // Base flange
        ctx.strokeRect(carbX - cbW * 0.62, carbBaseY - 12 * scale, cbW * 1.24, 5 * scale);
        // Main Venturi & float chamber body
        ctx.fillRect(carbX - cbW / 2, carbBaseY - cbH - 12 * scale, cbW, cbH);
        ctx.strokeRect(carbX - cbW / 2, carbBaseY - cbH - 12 * scale, cbW, cbH);
        // Upper air cleaner flange lip
        ctx.strokeRect(carbX - cbW * 0.58, carbBaseY - cbH - 18 * scale, cbW * 1.16, 6 * scale);
        // Sight glass circle on float bowl
        ctx.beginPath();
        ctx.arc(carbX, carbBaseY - cbH * 0.5 - 12 * scale, 5.5 * scale, 0, Math.PI * 2);
        ctx.stroke();

        // Live moving Choke Butterfly ("подсос") inside top carb throat
        const chokeA = liveChoke * (Math.PI / 2.2);
        ctx.save();
        ctx.translate(carbX, carbBaseY - cbH - 15 * scale);
        ctx.rotate(chokeA);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-10 * scale, 0);
        ctx.lineTo(10 * scale, 0);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = dim;
        ctx.font = 'bold 8.5px monospace';
        ctx.fillText('К-126Н', carbX - 16, carbBaseY - cbH - 25 * scale);

        // ---------------------------------------------------------------
        // 4. FRAMED TELEMETRY PANEL ON RIGHT
        // ---------------------------------------------------------------
        const panelW = w - lx - 12;
        if (panelW > 95) {
          ctx.strokeStyle = dim;
          ctx.lineWidth = 1;
          ctx.strokeRect(lx - 8, 12, panelW, h - 24);

          ctx.fillStyle = accent;
          ctx.font = 'bold 11px monospace';
          ctx.fillText(`ТАКТ: ${phaseName.toUpperCase()}`, lx, 30);

          ctx.fillStyle = fg;
          ctx.font = '10px monospace';
          ctx.fillText(`Угол КВ:  ${Math.round(thetaDeg)}°`, lx, 52);
          ctx.fillText(`Ход:      ${travelMm.toFixed(1)} мм`, lx, 70);
          ctx.fillText(`Ø × S:    ${eng.bore}×${eng.stroke}`, lx, 88);
          ctx.fillText(`СЖ ε:     ${cr.toFixed(2)}:1`, lx, 106);
          ctx.fillText(`Распредв.: ${eng.camDuration}°/${eng.camLift.toFixed(1)}`, lx, 124);
          ctx.fillText(`Перекр.:  ${Math.round(cam.overlapDeg)}°`, lx, 142);
          ctx.fillText(`Подсос:   ${Math.round(liveChoke * 100)}%`, lx, 160);
          ctx.fillText('Наклон:   20° УЗАМ', lx, 178);

          const pistonToHeadMm = Math.max(0.8, (pistonTopLocalY - deckLocalY) / scale + (12 / Math.max(cr - 1, 2)));
          ctx.fillStyle = pistonToHeadMm < 2.5 ? accent : fg;
          ctx.font = 'bold 10px monospace';
          ctx.fillText(`Зазор ВМТ: ${pistonToHeadMm.toFixed(1)} мм`, lx, 200);

          const intakeMm = (intakeLift / Math.max(0.01, 0.75 * scale)).toFixed(1);
          const exhaustMm = (exhaustLift / Math.max(0.01, 0.75 * scale)).toFixed(1);
          ctx.fillStyle = cool;
          ctx.font = '10px monospace';
          ctx.fillText(`Кл. впуск: ${intakeMm} мм`, lx, 222);
          ctx.fillStyle = accent;
          ctx.fillText(`Кл. вып.:  ${exhaustMm} мм`, lx, 240);

          // Compact cycle timeline strip at bottom of telemetry box
          if (h > 270) {
            const barX = lx;
            const barY = h - 38;
            const barW = Math.max(60, panelW - 18);
            ctx.strokeStyle = dim;
            ctx.lineWidth = 1;
            ctx.strokeRect(barX, barY, barW, 8);
            const cycleFrac = clamp(thetaDeg / 720, 0, 1);
            ctx.fillStyle = accent;
            ctx.fillRect(barX + 1, barY + 1, Math.max(2, (barW - 2) * cycleFrac), 6);
            ctx.fillStyle = dim;
            ctx.font = '9px monospace';
            ctx.fillText('0°       360°       720°', barX, barY - 4);
          }
        }

        ctx.restore();
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [snapRef, liveRef]);

  return (
    <div
      className={
        styleMode === 'crt'
          ? 'crt-screen flex h-full min-h-0 flex-col overflow-hidden'
          : 'flex h-full min-h-0 flex-col overflow-hidden border-2 border-[#2b2b2b] bg-[#fffdf8]'
      }
    >
      <canvas ref={canvasRef} className={`block min-h-0 w-full flex-1 ${heightClass}`} data-testid="engine-cutaway-canvas" />
    </div>
  );
};
