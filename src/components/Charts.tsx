import React, { useEffect, useRef, useState } from 'react';
import { buildNiceTicks } from '../sim/chartMath';
import type { DerivedCompareAnalysis } from '../sim/compareAnalysis';
import { rpmFromSpeed, speedFromRpm } from '../sim/drivetrainMath';
import type { CompareSnapshot, DynoPoint, DynoSheet, WotPoint } from '../sim/types';

const FONT_MONO = '"PT Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

function useCanvasSize(canvasRef: React.RefObject<HTMLCanvasElement | null>) {
  const [size, setSize] = useState({ w: 460, h: 190 });

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    let raf = 0;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(240, Math.round(rect.width));
      const h = Math.max(130, Math.round(rect.height));
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };

    measure();
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [canvasRef]);

  return size;
}

function drawTooltipBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  lines: { text: string; color?: string; bold?: boolean }[],
  plotLeft: number,
  plotRight: number
) {
  ctx.save();
  ctx.font = `10px ${FONT_MONO}`;
  const padX = 8;
  const padY = 5;
  const lineH = 13;
  const maxW = lines.reduce((m, l) => Math.max(m, ctx.measureText(l.text).width), 0);
  const boxW = maxW + padX * 2;
  const boxH = lines.length * lineH + padY * 2 - 2;

  let bx = x + 10;
  if (bx + boxW > plotRight - 4) bx = x - boxW - 10;
  bx = Math.max(plotLeft + 4, bx);
  const by = Math.max(6, y);

  ctx.fillStyle = 'rgba(255, 253, 248, 0.96)';
  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 1.2;
  ctx.fillRect(bx, by, boxW, boxH);
  ctx.strokeRect(bx, by, boxW, boxH);

  ctx.textAlign = 'left';
  lines.forEach((l, i) => {
    ctx.fillStyle = l.color ?? '#2b2b2b';
    ctx.font = `${l.bold ? 'bold ' : ''}10px ${FONT_MONO}`;
    ctx.fillText(l.text, bx + padX, by + padY + 9 + i * lineH);
  });
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 1. VSH (Torque & Power) Clean Precision Chart                              */
/* -------------------------------------------------------------------------- */

interface VshChartProps {
  points: WotPoint[];
  redline: number;
  liveRpm?: number;
  liveTorque?: number;
  showTorque: boolean;
  showPower: boolean;
  onToggleTorque?: () => void;
  onTogglePower?: () => void;
  compareList?: CompareSnapshot[];
  heightClass?: string;
  hideHeader?: boolean;
}

export const VshChartCanvas: React.FC<VshChartProps> = ({
  points,
  redline,
  liveRpm = 0,
  liveTorque = 0,
  showTorque,
  showPower,
  onToggleTorque,
  onTogglePower,
  compareList = [],
  heightClass = 'h-[190px]',
  hideHeader = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const size = useCanvasSize(canvasRef);
  const [hoverRpm, setHoverRpm] = useState<number | null>(null);

  const visibleCmp = compareList.filter((c) => !c.hidden);
  let maxTqData = 120;
  let maxHpData = 80;
  let maxRpm = Math.max(6500, redline + 400);

  for (const p of points) {
    if (p.torque > maxTqData) maxTqData = p.torque;
    if (p.powerHp > maxHpData) maxHpData = p.powerHp;
  }
  for (const c of visibleCmp) {
    if (c.redline + 400 > maxRpm) maxRpm = c.redline + 400;
    for (const p of c.vsh) {
      if (p.torque > maxTqData) maxTqData = p.torque;
      if (p.powerHp > maxHpData) maxHpData = p.powerHp;
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = size;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const padL = 42;
    const padR = 42;
    const padT = 25;
    const padB = 26;
    const gw = w - padL - padR;
    const gh = h - padT - padB;

    const tqAxis = buildNiceTicks(maxTqData, 4, 100);
    const hpAxis = buildNiceTicks(maxHpData, 4, 80);

    const px = (r: number) => padL + ((r - 1000) / Math.max(1000, maxRpm - 1000)) * gw;
    const pyTq = (tq: number) => padT + gh - (tq / tqAxis.max) * gh;
    const pyHp = (hp: number) => padT + gh - (hp / hpAxis.max) * gh;

    // Clean background & aligned coordinate grid
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(padL, padT, gw, gh);

    ctx.lineWidth = 1;
    // Vertical RPM grid every 500 minor / 1000 major
    for (let r = 1000; r <= maxRpm; r += 500) {
      const x = Math.round(px(r)) + 0.5;
      const major = r % 1000 === 0;
      ctx.strokeStyle = major ? 'rgba(43,43,43,0.13)' : 'rgba(43,43,43,0.055)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + gh);
      ctx.stroke();
    }

    // Horizontal grid aligned cleanly to Power ticks (4-5 clean intervals)
    hpAxis.ticks.forEach((val, idx) => {
      if (idx === 0 || idx === hpAxis.ticks.length - 1) return;
      const y = Math.round(pyHp(val)) + 0.5;
      ctx.strokeStyle = 'rgba(43,43,43,0.11)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + gw, y);
      ctx.stroke();
    });

    // Plot border frame
    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(padL, padT, gw, gh);

    // Axis titles (kept cleanly above top tick numbers)
    ctx.font = `bold 9px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1d5c8f';
    ctx.fillText('М, Н·м', 4, 11);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#c1272d';
    ctx.fillText('N, л.с.', w - 4, 11);
    ctx.fillStyle = '#6b6353';
    ctx.fillText('×1000 об/мин', padL + gw, h - 5);

    // Axis ticks & labels
    ctx.font = `9.5px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#536073';
    for (let r = 1000; r <= maxRpm; r += 1000) {
      const x = px(r);
      ctx.beginPath();
      ctx.moveTo(x, padT + gh);
      ctx.lineTo(x, padT + gh + 4);
      ctx.stroke();
      ctx.fillText(String(r / 1000), x, padT + gh + 15);
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = '#1d5c8f';
    for (const val of tqAxis.ticks) {
      const y = pyTq(val);
      if (y >= padT - 2 && y <= padT + gh + 2) {
        ctx.fillText(String(Math.round(val)), padL - 5, y + 3);
      }
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#c1272d';
    for (const val of hpAxis.ticks) {
      const y = pyHp(val);
      if (y >= padT - 2 && y <= padT + gh + 2) {
        ctx.fillText(String(Math.round(val)), padL + gw + 5, y + 3);
      }
    }

    // Redline marker
    const xRed = px(redline);
    ctx.save();
    ctx.strokeStyle = 'rgba(193,39,45,0.55)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xRed, padT);
    ctx.lineTo(xRed, padT + gh);
    ctx.stroke();
    ctx.fillStyle = '#c1272d';
    ctx.font = `bold 8.5px ${FONT_MONO}`;
    ctx.textAlign = xRed > padL + gw - 54 ? 'right' : 'left';
    ctx.fillText(`Отсечка ${redline}`, xRed + (xRed > padL + gw - 54 ? -4 : 4), padT + 10);
    ctx.restore();

    const drawCurve = (
      pts: WotPoint[],
      getVal: (p: WotPoint) => number,
      mapY: (v: number) => number,
      color: string,
      width: number,
      dash: number[] = [],
      fillAlpha = 0
    ) => {
      if (pts.length < 2) return;
      ctx.save();
      if (fillAlpha > 0) {
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const x = px(p.rpm);
          const y = mapY(getVal(p));
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.lineTo(px(pts[pts.length - 1].rpm), padT + gh);
        ctx.lineTo(px(pts[0].rpm), padT + gh);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.globalAlpha = fillAlpha;
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash(dash);
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const x = px(p.rpm);
        const y = mapY(getVal(p));
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    };

    // Compare snapshots first
    for (const cmp of visibleCmp) {
      if (showTorque) drawCurve(cmp.vsh, (p) => p.torque, pyTq, cmp.color, 1.5, [5, 3]);
      if (showPower) drawCurve(cmp.vsh, (p) => p.powerHp, pyHp, cmp.color, 1.5, [2, 2]);
    }

    // Active curves
    if (showTorque) drawCurve(points, (p) => p.torque, pyTq, '#1d5c8f', 2.4, [], 0.045);
    if (showPower) drawCurve(points, (p) => p.powerHp, pyHp, '#c1272d', 2.4, [], 0.055);

    // Peak markers (only when not hovering to keep chart super clean)
    if (hoverRpm === null && points.length >= 2) {
      if (showTorque) {
        const peakT = points.reduce((b, p) => (p.torque > b.torque ? p : b), points[0]);
        const tx = px(peakT.rpm);
        const ty = pyTq(peakT.torque);
        ctx.fillStyle = '#1d5c8f';
        ctx.beginPath();
        ctx.arc(tx, ty, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `bold 9px ${FONT_MONO}`;
        ctx.textAlign = tx > padL + gw * 0.65 ? 'right' : 'left';
        ctx.fillText(`${Math.round(peakT.torque)} Н·м`, tx + (tx > padL + gw * 0.65 ? -6 : 6), Math.max(padT + 11, ty - 6));
      }
      if (showPower) {
        const peakP = points.reduce((b, p) => (p.powerHp > b.powerHp ? p : b), points[0]);
        const pxPos = px(peakP.rpm);
        const pyPos = pyHp(peakP.powerHp);
        ctx.fillStyle = '#c1272d';
        ctx.beginPath();
        ctx.arc(pxPos, pyPos, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `bold 9px ${FONT_MONO}`;
        ctx.textAlign = pxPos > padL + gw * 0.65 ? 'right' : 'left';
        ctx.fillText(
          `${Math.round(peakP.powerHp)} л.с.`,
          pxPos + (pxPos > padL + gw * 0.65 ? -6 : 6),
          Math.max(padT + 22, pyPos + 13)
        );
      }
    }

    // Live operating marker
    if (liveRpm >= 1000 && liveRpm <= maxRpm && showTorque) {
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#2b2b2b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px(liveRpm), pyTq(Math.max(0, liveTorque)), 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Hover crosshair readout with crisp tooltip box
    if (hoverRpm !== null && points.length >= 2) {
      const closest = points.reduce((best, p) =>
        Math.abs(p.rpm - hoverRpm) < Math.abs(best.rpm - hoverRpm) ? p : best
      );
      const hx = px(closest.rpm);
      ctx.save();
      ctx.strokeStyle = 'rgba(43,43,43,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + gh);
      ctx.stroke();

      if (showTorque) {
        ctx.fillStyle = '#1d5c8f';
        ctx.beginPath();
        ctx.arc(hx, pyTq(closest.torque), 4, 0, Math.PI * 2);
        ctx.fill();
      }
      if (showPower) {
        ctx.fillStyle = '#c1272d';
        ctx.beginPath();
        ctx.arc(hx, pyHp(closest.powerHp), 4, 0, Math.PI * 2);
        ctx.fill();
      }

      drawTooltipBox(
        ctx,
        hx,
        padT + 6,
        [
          { text: `${closest.rpm} об/мин`, bold: true },
          ...(showTorque ? [{ text: `Момент: ${closest.torque.toFixed(0)} Н·м`, color: '#1d5c8f' }] : []),
          ...(showPower ? [{ text: `Мощн.:  ${closest.powerHp.toFixed(1)} л.с.`, color: '#c1272d' }] : []),
        ],
        padL,
        padL + gw
      );
      ctx.restore();
    }

    ctx.restore();
  }, [points, redline, liveRpm, liveTorque, showTorque, showPower, visibleCmp, hoverRpm, size, maxTqData, maxHpData, maxRpm]);

  return (
    <div className={`tech-paper flex min-h-0 flex-col p-2 ${hideHeader ? 'h-full' : ''}`}>
      {!hideHeader && (
        <div className="mb-1 flex shrink-0 flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
          <span className="font-bold text-[#2b2b2b]">ВСХ ДВИГАТЕЛЯ (М, Н·м и N, л.с.)</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleTorque}
              className={`border px-1.5 py-0.5 font-bold ${
                showTorque
                  ? 'border-[#1d5c8f] bg-[#1d5c8f] text-white'
                  : 'border-[#2b2b2b]/40 bg-[#fbf8f1] text-[#6b6353]'
              }`}
            >
              М, Н·м
            </button>
            <button
              type="button"
              onClick={onTogglePower}
              className={`border px-1.5 py-0.5 font-bold ${
                showPower
                  ? 'border-[#c1272d] bg-[#c1272d] text-white'
                  : 'border-[#2b2b2b]/40 bg-[#fbf8f1] text-[#6b6353]'
              }`}
            >
              N, л.с.
            </button>
          </div>
        </div>
      )}
      <canvas
        ref={canvasRef}
        className={`block w-full cursor-crosshair ${heightClass}`}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.min(1, Math.max(0, (e.clientX - rect.left - 42) / Math.max(40, rect.width - 84)));
          setHoverRpm(1000 + frac * (maxRpm - 1000));
        }}
        onMouseLeave={() => setHoverRpm(null)}
      />
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Gear Speed Layout Chart with Powerband & Crosshair                      */
/* -------------------------------------------------------------------------- */

interface GearSpeedChartProps {
  gears: number[];
  fd: number;
  wheelRadius: number;
  redline: number;
  peakTorqueRpm?: number;
  peakPowerRpm?: number;
  liveRpm?: number;
  liveSpeedKmh?: number;
  compareList?: CompareSnapshot[];
  heightClass?: string;
  hideHeader?: boolean;
}

export const GearSpeedChartCanvas: React.FC<GearSpeedChartProps> = ({
  gears,
  fd,
  wheelRadius,
  redline,
  peakTorqueRpm = 3700,
  peakPowerRpm = 5600,
  liveRpm = 0,
  liveSpeedKmh = 0,
  compareList = [],
  heightClass = 'h-[190px]',
  hideHeader = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const size = useCanvasSize(canvasRef);
  const [hoverRpm, setHoverRpm] = useState<number | null>(null);
  const maxRpm = Math.max(6500, redline + 400);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = size;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const padL = 40;
    const padR = 46;
    const padT = 24;
    const padB = 26;
    const gw = w - padL - padR;
    const gh = h - padT - padB;

    const topGear = gears[gears.length - 1] ?? 1;
    const maxSpeedRaw = speedFromRpm(redline, topGear, fd, wheelRadius);
    const vAxis = buildNiceTicks(maxSpeedRaw, 4, 140);

    const px = (r: number) => padL + ((r - 1000) / (maxRpm - 1000)) * gw;
    const py = (kmh: number) => padT + gh - (kmh / vAxis.max) * gh;

    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(padL, padT, gw, gh);

    // Subtle optimal powerband tint (peakTorqueRpm .. peakPowerRpm)
    if (peakPowerRpm > peakTorqueRpm) {
      const bx1 = px(Math.max(1000, peakTorqueRpm));
      const bx2 = px(Math.min(maxRpm, peakPowerRpm));
      ctx.fillStyle = 'rgba(180, 83, 9, 0.065)';
      ctx.fillRect(bx1, padT, Math.max(0, bx2 - bx1), gh);
    }

    // Clean aligned coordinate grid
    ctx.lineWidth = 1;
    for (let r = 1000; r <= maxRpm; r += 500) {
      const x = Math.round(px(r)) + 0.5;
      ctx.strokeStyle = r % 1000 === 0 ? 'rgba(43,43,43,0.13)' : 'rgba(43,43,43,0.055)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + gh);
      ctx.stroke();
    }
    vAxis.ticks.forEach((v, idx) => {
      if (idx === 0 || idx === vAxis.ticks.length - 1) return;
      const y = Math.round(py(v)) + 0.5;
      ctx.strokeStyle = 'rgba(43,43,43,0.11)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + gw, y);
      ctx.stroke();
    });

    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(padL, padT, gw, gh);

    // Axis captions
    ctx.font = `bold 9px ${FONT_MONO}`;
    ctx.fillStyle = '#6b6353';
    ctx.textAlign = 'left';
    ctx.fillText('км/ч', 4, 11);
    ctx.textAlign = 'right';
    ctx.fillText('×1000 об/мин', padL + gw, h - 5);

    ctx.fillStyle = '#536073';
    ctx.font = `9.5px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    for (const v of vAxis.ticks) {
      ctx.fillText(String(Math.round(v)), padL - 5, py(v) + 3);
    }
    ctx.textAlign = 'center';
    for (let r = 1000; r <= maxRpm; r += 1000) {
      const x = px(r);
      ctx.beginPath();
      ctx.moveTo(x, padT + gh);
      ctx.lineTo(x, padT + gh + 4);
      ctx.stroke();
      ctx.fillText(String(r / 1000), x, padT + gh + 15);
    }

    // Compare snapshots dashed
    for (const cmp of compareList.filter((c) => !c.hidden)) {
      ctx.save();
      ctx.strokeStyle = cmp.color;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      cmp.gearing.gears.forEach((g) => {
        ctx.beginPath();
        ctx.moveTo(px(1000), py(speedFromRpm(1000, g, cmp.gearing.fd, cmp.gearing.wheelRadius)));
        ctx.lineTo(px(cmp.redline), py(speedFromRpm(cmp.redline, g, cmp.gearing.fd, cmp.gearing.wheelRadius)));
        ctx.stroke();
      });
      ctx.restore();
    }

    const gearColors = ['#1d5c8f', '#266b38', '#b45309', '#c1272d', '#6d28d9'];
    gears.forEach((ratio, idx) => {
      const col = gearColors[idx % gearColors.length];
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      const v0 = speedFromRpm(1000, ratio, fd, wheelRadius);
      const v1 = speedFromRpm(redline, ratio, fd, wheelRadius);
      ctx.beginPath();
      ctx.moveTo(px(1000), py(v0));
      ctx.lineTo(px(redline), py(v1));
      ctx.stroke();

      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px(redline), py(v1), 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = `bold 9.5px ${FONT_MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(`${idx + 1} (${Math.round(v1)})`, px(redline) + 5, Math.max(padT + 10, py(v1) + 3));
    });

    if (liveRpm >= 1000 && liveRpm <= maxRpm && liveSpeedKmh > 1) {
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#2b2b2b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px(liveRpm), py(Math.min(vAxis.max, liveSpeedKmh)), 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (hoverRpm !== null) {
      const snappedRpm = Math.round(hoverRpm / 100) * 100;
      const hx = px(snappedRpm);
      ctx.save();
      ctx.strokeStyle = 'rgba(43,43,43,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + gh);
      ctx.stroke();

      const lines = [
        { text: `${snappedRpm} об/мин`, bold: true },
        ...gears.map((ratio, idx) => ({
          text: `${idx + 1}-я: ${speedFromRpm(snappedRpm, ratio, fd, wheelRadius).toFixed(0)} км/ч`,
          color: gearColors[idx % gearColors.length],
        })),
      ];
      drawTooltipBox(ctx, hx, padT + 6, lines, padL, padL + gw);
      ctx.restore();
    }

    ctx.restore();
  }, [gears, fd, wheelRadius, redline, peakTorqueRpm, peakPowerRpm, liveRpm, liveSpeedKmh, compareList, hoverRpm, size, maxRpm]);

  return (
    <div className={`tech-paper flex min-h-0 flex-col p-2 ${hideHeader ? 'h-full' : ''}`}>
      {!hideHeader && (
        <div className="mb-1 flex shrink-0 items-center justify-between font-mono text-[10px]">
          <span className="font-bold text-[#2b2b2b]">РАСКЛАДКА ПЕРЕДАЧ (км/ч от об/мин)</span>
          <span className="text-[#6b6353]">ГП {fd.toFixed(2)} · зона тяги подсвечена</span>
        </div>
      )}
      <canvas
        ref={canvasRef}
        className={`block w-full cursor-crosshair ${heightClass}`}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.min(1, Math.max(0, (e.clientX - rect.left - 40) / Math.max(40, rect.width - 86)));
          setHoverRpm(1000 + frac * (maxRpm - 1000));
        }}
        onMouseLeave={() => setHoverRpm(null)}
      />
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Clean Dual-Axis Dyno Stand Trace & Protocol Chart                       */
/* -------------------------------------------------------------------------- */

interface DynoChartProps {
  activeSheet: DynoSheet | null;
  overlaySheet?: DynoSheet | null;
  liveTrace: { rpm: number; whp: number; bhp: number }[];
  baselinePoints: WotPoint[];
  redline: number;
  running: boolean;
  liveRpm: number;
  heightClass?: string;
}

export const DynoChartCanvas: React.FC<DynoChartProps> = ({
  activeSheet,
  overlaySheet = null,
  liveTrace,
  baselinePoints,
  redline,
  running,
  liveRpm,
  heightClass = 'h-full min-h-[190px]',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const size = useCanvasSize(canvasRef);
  const [hoverRpm, setHoverRpm] = useState<number | null>(null);

  const maxRpm = Math.max(6500, (activeSheet?.redline ?? redline) + 350);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = size;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const padL = 42;
    const padR = 42;
    const padT = 25;
    const padB = 26;
    const gw = w - padL - padR;
    const gh = h - padT - padB;

    const maxHpSource = Math.max(
      activeSheet?.peakBhp ?? 0,
      overlaySheet?.peakBhp ?? 0,
      ...liveTrace.map((p) => p.bhp),
      ...baselinePoints.map((p) => p.powerHp),
      80
    );
    const maxTqSource = Math.max(
      activeSheet?.peakTqNm ?? 0,
      overlaySheet?.peakTqNm ?? 0,
      ...baselinePoints.map((p) => p.torque),
      120
    );

    const hpAxis = buildNiceTicks(maxHpSource, 4, 80);
    const tqAxis = buildNiceTicks(maxTqSource, 4, 110);

    const px = (r: number) => padL + ((r - 1000) / Math.max(1000, maxRpm - 1000)) * gw;
    const pyHp = (hp: number) => padT + gh - (hp / hpAxis.max) * gh;
    const pyTq = (tq: number) => padT + gh - (tq / tqAxis.max) * gh;

    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(padL, padT, gw, gh);

    // Aligned coordinate gridlines
    ctx.lineWidth = 1;
    for (let r = 1000; r <= maxRpm; r += 500) {
      const x = Math.round(px(r)) + 0.5;
      ctx.strokeStyle = r % 1000 === 0 ? 'rgba(43,43,43,0.13)' : 'rgba(43,43,43,0.055)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + gh);
      ctx.stroke();
    }
    hpAxis.ticks.forEach((v, idx) => {
      if (idx === 0 || idx === hpAxis.ticks.length - 1) return;
      const y = Math.round(pyHp(v)) + 0.5;
      ctx.strokeStyle = 'rgba(43,43,43,0.11)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + gw, y);
      ctx.stroke();
    });

    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(padL, padT, gw, gh);

    // Axis titles & ticks
    ctx.font = `bold 9px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#c1272d';
    ctx.fillText('N, л.с.', 4, 11);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1d5c8f';
    ctx.fillText('М, Н·м', w - 4, 11);
    ctx.fillStyle = '#6b6353';
    ctx.fillText('×1000 об/мин', padL + gw, h - 5);

    ctx.font = `9.5px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#c1272d';
    for (const val of hpAxis.ticks) {
      ctx.fillText(String(Math.round(val)), padL - 5, pyHp(val) + 3);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1d5c8f';
    for (const val of tqAxis.ticks) {
      ctx.fillText(String(Math.round(val)), padL + gw + 5, pyTq(val) + 3);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#536073';
    for (let r = 1000; r <= maxRpm; r += 1000) {
      const x = px(r);
      ctx.beginPath();
      ctx.moveTo(x, padT + gh);
      ctx.lineTo(x, padT + gh + 4);
      ctx.stroke();
      ctx.fillText(String(r / 1000), x, padT + gh + 15);
    }

    // Redline marker
    const xRed = px(activeSheet?.redline ?? redline);
    ctx.save();
    ctx.strokeStyle = 'rgba(193,39,45,0.45)';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xRed, padT);
    ctx.lineTo(xRed, padT + gh);
    ctx.stroke();
    ctx.restore();

    const plotCurve = <T,>(
      pts: T[],
      getX: (p: T) => number,
      getY: (p: T) => number,
      color: string,
      width: number,
      dash: number[] = [],
      alpha = 1,
      fillAlpha = 0
    ) => {
      if (pts.length < 2) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (fillAlpha > 0) {
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const x = getX(p);
          const y = getY(p);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.lineTo(getX(pts[pts.length - 1]), padT + gh);
        ctx.lineTo(getX(pts[0]), padT + gh);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.globalAlpha = fillAlpha;
        ctx.fill();
        ctx.globalAlpha = alpha;
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash(dash);
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const x = getX(p);
        const y = getY(p);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    };

    // Faint theoretical baseline reference before or behind actual dyno measurement
    if (!activeSheet && baselinePoints.length >= 2) {
      plotCurve(baselinePoints, (p) => px(p.rpm), (p) => pyHp(p.powerHp), '#c1272d', 1.4, [4, 4], 0.28);
      plotCurve(baselinePoints, (p) => px(p.rpm), (p) => pyTq(p.torque), '#1d5c8f', 1.4, [4, 4], 0.28);
      ctx.save();
      ctx.fillStyle = '#6b6353';
      ctx.font = `9px ${FONT_MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText('Пунктир: расчётный ориентир ДВС до замера на барабанах', padL + 8, padT + 14);
      ctx.restore();
    }

    // Optional archived overlay run for before/after comparison
    if (overlaySheet && overlaySheet.points.length >= 2) {
      plotCurve(overlaySheet.points, (p) => px(p.rpm), (p) => pyHp(p.bhp), '#6b6353', 1.6, [6, 4], 0.7);
      plotCurve(overlaySheet.points, (p) => px(p.rpm), (p) => pyTq(p.tqNm), '#64748b', 1.5, [3, 3], 0.65);
    }

    if (activeSheet && activeSheet.points.length >= 2) {
      plotCurve(activeSheet.points, (p) => px(p.rpm), (p) => pyTq(p.tqNm), '#1d5c8f', 2.2, [], 1, 0.04);
      plotCurve(activeSheet.points, (p) => px(p.rpm), (p) => pyHp(p.bhp), '#c1272d', 2.6, [], 1, 0.06);
      plotCurve(activeSheet.points, (p) => px(p.rpm), (p) => pyHp(p.whp), '#b45309', 2.0, [5, 3], 0.95);

      if (hoverRpm === null) {
        // Peak markers on completed run
        const peakB = activeSheet.points.reduce((a, b) => (b.bhp > a.bhp ? b : a), activeSheet.points[0]);
        const peakT = activeSheet.points.reduce((a, b) => (b.tqNm > a.tqNm ? b : a), activeSheet.points[0]);
        ctx.font = `bold 9px ${FONT_MONO}`;
        ctx.fillStyle = '#c1272d';
        ctx.beginPath();
        ctx.arc(px(peakB.rpm), pyHp(peakB.bhp), 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = px(peakB.rpm) > padL + gw * 0.68 ? 'right' : 'left';
        ctx.fillText(
          `${peakB.bhp.toFixed(1)} л.с.`,
          px(peakB.rpm) + (px(peakB.rpm) > padL + gw * 0.68 ? -6 : 6),
          Math.max(padT + 11, pyHp(peakB.bhp) - 6)
        );

        ctx.fillStyle = '#1d5c8f';
        ctx.beginPath();
        ctx.arc(px(peakT.rpm), pyTq(peakT.tqNm), 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = px(peakT.rpm) > padL + gw * 0.68 ? 'right' : 'left';
        ctx.fillText(
          `${Math.round(peakT.tqNm)} Н·м`,
          px(peakT.rpm) + (px(peakT.rpm) > padL + gw * 0.68 ? -6 : 6),
          Math.max(padT + 22, pyTq(peakT.tqNm) - 6)
        );
      }
    } else if (liveTrace.length >= 2) {
      plotCurve(liveTrace, (p) => px(p.rpm), (p) => pyHp(p.bhp), '#c1272d', 2.5, [], 1, 0.06);
      plotCurve(liveTrace, (p) => px(p.rpm), (p) => pyHp(p.whp), '#b45309', 1.9, [5, 3], 0.9);
      const last = liveTrace[liveTrace.length - 1];
      ctx.fillStyle = '#c1272d';
      ctx.beginPath();
      ctx.arc(px(last.rpm), pyHp(last.bhp), 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (running && liveRpm >= 1000 && liveRpm <= maxRpm) {
      const lx = px(liveRpm);
      ctx.save();
      ctx.strokeStyle = 'rgba(180,83,9,0.5)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(lx, padT);
      ctx.lineTo(lx, padT + gh);
      ctx.stroke();
      ctx.restore();
    }

    if (hoverRpm !== null && activeSheet && activeSheet.points.length >= 2) {
      const closest: DynoPoint = activeSheet.points.reduce((best, p) =>
        Math.abs(p.rpm - hoverRpm) < Math.abs(best.rpm - hoverRpm) ? p : best
      );
      const hx = px(closest.rpm);
      ctx.save();
      ctx.strokeStyle = 'rgba(43,43,43,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + gh);
      ctx.stroke();

      ctx.fillStyle = '#c1272d';
      ctx.beginPath();
      ctx.arc(hx, pyHp(closest.bhp), 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.arc(hx, pyHp(closest.whp), 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1d5c8f';
      ctx.beginPath();
      ctx.arc(hx, pyTq(closest.tqNm), 3.8, 0, Math.PI * 2);
      ctx.fill();

      drawTooltipBox(
        ctx,
        hx,
        padT + 6,
        [
          { text: `${closest.rpm} об/мин`, bold: true },
          { text: `DIN:    ${closest.bhp.toFixed(1)} л.с.`, color: '#c1272d' },
          { text: `Колёса: ${closest.whp.toFixed(1)} л.с.`, color: '#b45309' },
          { text: `Момент: ${closest.tqNm.toFixed(0)} Н·м`, color: '#1d5c8f' },
        ],
        padL,
        padL + gw
      );
      ctx.restore();
    }

    ctx.restore();
  }, [activeSheet, overlaySheet, liveTrace, baselinePoints, redline, running, liveRpm, hoverRpm, size, maxRpm]);

  return (
    <canvas
      ref={canvasRef}
      className={`block w-full cursor-crosshair ${heightClass}`}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const frac = Math.min(1, Math.max(0, (e.clientX - rect.left - 42) / Math.max(40, rect.width - 84)));
        setHoverRpm(1000 + frac * (maxRpm - 1000));
      }}
      onMouseLeave={() => setHoverRpm(null)}
    />
  );
};

/* -------------------------------------------------------------------------- */
/* 4. Compare Lab: Unified Color-Matched Power / Torque / WHP Chart           */
/* -------------------------------------------------------------------------- */

export type ComparePowerMetric = 'torque' | 'bhp' | 'whp';

interface ComparePowerChartProps {
  series: DerivedCompareAnalysis[];
  targetId?: number | null;
  metric: ComparePowerMetric;
  onMetricChange: (m: ComparePowerMetric) => void;
  heightClass?: string;
}

export const ComparePowerChartCanvas: React.FC<ComparePowerChartProps> = ({
  series,
  targetId = null,
  metric,
  onMetricChange,
  heightClass = 'h-[204px]',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const size = useCanvasSize(canvasRef);
  const [hoverRpm, setHoverRpm] = useState<number | null>(null);

  const maxRpm = Math.max(6500, ...series.map((s) => s.redline + 400));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = size;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const padL = 42;
    const padR = 24;
    const padT = 24;
    const padB = 26;
    const gw = w - padL - padR;
    const gh = h - padT - padB;

    const getVal = (s: DerivedCompareAnalysis, idx: number): number => {
      if (metric === 'torque') return s.vsh[idx]?.torque ?? 0;
      if (metric === 'whp') return s.whpCurve[idx]?.whp ?? 0;
      return s.vsh[idx]?.powerHp ?? 0;
    };

    let maxData = metric === 'torque' ? 120 : 80;
    for (const s of series) {
      for (let i = 0; i < s.vsh.length; i += 1) {
        const v = getVal(s, i);
        if (v > maxData) maxData = v;
      }
    }
    const yAxis = buildNiceTicks(maxData, 4, metric === 'torque' ? 100 : 80);

    const px = (r: number) => padL + ((r - 1000) / Math.max(1000, maxRpm - 1000)) * gw;
    const py = (v: number) => padT + gh - (v / yAxis.max) * gh;

    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(padL, padT, gw, gh);

    ctx.lineWidth = 1;
    for (let r = 1000; r <= maxRpm; r += 500) {
      const x = Math.round(px(r)) + 0.5;
      ctx.strokeStyle = r % 1000 === 0 ? 'rgba(43,43,43,0.13)' : 'rgba(43,43,43,0.055)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + gh);
      ctx.stroke();
    }
    yAxis.ticks.forEach((v, idx) => {
      if (idx === 0 || idx === yAxis.ticks.length - 1) return;
      const y = Math.round(py(v)) + 0.5;
      ctx.strokeStyle = 'rgba(43,43,43,0.11)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + gw, y);
      ctx.stroke();
    });

    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(padL, padT, gw, gh);

    const unitLabel = metric === 'torque' ? 'Н·м' : metric === 'whp' ? 'WHP' : 'л.с.';
    ctx.font = `bold 9px ${FONT_MONO}`;
    ctx.fillStyle = '#2b2b2b';
    ctx.textAlign = 'left';
    ctx.fillText(unitLabel, 6, 11);
    ctx.fillStyle = '#6b6353';
    ctx.textAlign = 'right';
    ctx.fillText('×1000 об/мин', padL + gw, h - 5);

    ctx.font = `9.5px ${FONT_MONO}`;
    ctx.fillStyle = '#536073';
    ctx.textAlign = 'right';
    for (const v of yAxis.ticks) {
      ctx.fillText(String(Math.round(v)), padL - 5, py(v) + 3);
    }
    ctx.textAlign = 'center';
    for (let r = 1000; r <= maxRpm; r += 1000) {
      const x = px(r);
      ctx.beginPath();
      ctx.moveTo(x, padT + gh);
      ctx.lineTo(x, padT + gh + 4);
      ctx.stroke();
      ctx.fillText(String(r / 1000), x, padT + gh + 15);
    }

    const peaksToDraw: { pkX: number; pkY: number; val: number; color: string }[] = [];

    series.forEach((s) => {
      if (s.vsh.length < 2) return;
      const isTarget = s.id === targetId;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = isTarget ? 2.8 : 2.1;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (s.id < 0) ctx.setLineDash([5, 3]); // live garage overlay if shown
      ctx.beginPath();
      s.vsh.forEach((p, idx) => {
        const x = px(p.rpm);
        const y = py(getVal(s, idx));
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Peak marker
      let bestIdx = 0;
      let bestV = -Infinity;
      for (let i = 0; i < s.vsh.length; i += 1) {
        const v = getVal(s, i);
        if (v > bestV) {
          bestV = v;
          bestIdx = i;
        }
      }
      const pkX = px(s.vsh[bestIdx].rpm);
      const pkY = py(bestV);
      ctx.setLineDash([]);
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(pkX, pkY, isTarget ? 4 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      peaksToDraw.push({ pkX, pkY, val: bestV, color: s.color });
    });

    if (hoverRpm === null && peaksToDraw.length > 0) {
      peaksToDraw.sort((a, b) => b.val - a.val);
      const placedLabels: { x: number; y: number }[] = [];
      ctx.save();
      ctx.font = `bold 8.5px ${FONT_MONO}`;
      for (const pk of peaksToDraw) {
        const rightSide = pk.pkX <= padL + gw * 0.72;
        ctx.textAlign = rightSide ? 'left' : 'right';
        let lx = pk.pkX + (rightSide ? 5 : -5);
        let ly = Math.max(padT + 10, pk.pkY - 5);
        for (const prev of placedLabels) {
          if (Math.abs(prev.x - lx) < 28 && Math.abs(prev.y - ly) < 12) {
            ly = Math.min(padT + gh - 4, pk.pkY + 12);
          }
        }
        placedLabels.push({ x: lx, y: ly });
        ctx.fillStyle = pk.color;
        ctx.fillText(`${Math.round(pk.val)}`, lx, ly);
      }
      ctx.restore();
    }

    if (hoverRpm !== null && series.length > 0) {
      const snappedRpm = Math.round(hoverRpm / 100) * 100;
      const hx = px(snappedRpm);
      ctx.save();
      ctx.strokeStyle = 'rgba(43,43,43,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + gh);
      ctx.stroke();

      const rows: { label: string; val: number; color: string }[] = [];
      for (const s of series) {
        if (s.vsh.length === 0) continue;
        let closestIdx = 0;
        let minDiff = Infinity;
        s.vsh.forEach((p, idx) => {
          const d = Math.abs(p.rpm - snappedRpm);
          if (d < minDiff) {
            minDiff = d;
            closestIdx = idx;
          }
        });
        if (minDiff <= 250) {
          const val = getVal(s, closestIdx);
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(px(s.vsh[closestIdx].rpm), py(val), 3.6, 0, Math.PI * 2);
          ctx.fill();
          rows.push({
            label: s.label.split(' (')[0].slice(0, 14),
            val,
            color: s.color,
          });
        }
      }
      rows.sort((a, b) => b.val - a.val);

      if (rows.length > 0) {
        drawTooltipBox(
          ctx,
          hx,
          padT + 6,
          [
            { text: `${snappedRpm} об/мин`, bold: true },
            ...rows.map((r) => ({
              text: `${r.label}: ${r.val.toFixed(metric === 'whp' ? 1 : 0)} ${unitLabel}`,
              color: r.color,
            })),
          ],
          padL,
          padL + gw
        );
      }
      ctx.restore();
    }

    ctx.restore();
  }, [series, targetId, metric, hoverRpm, size, maxRpm]);

  return (
    <div className="tech-paper flex min-h-0 flex-col p-2">
      <div className="mb-1 flex shrink-0 flex-wrap items-center justify-between gap-1.5 font-mono text-[10px]">
        <span className="font-bold text-[#2b2b2b]">
          МОТОР: КРИВАЯ ПО ЦВЕТУ СБОРКИ
        </span>
        <div className="flex items-center gap-1">
          {(
            [
              ['torque', 'Момент (Н·м)'],
              ['bhp', 'Мощность (л.с.)'],
              ['whp', 'Колёсная (WHP)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`cmp-metric-${id}`}
              data-active={metric === id}
              onClick={() => onMetricChange(id)}
              className="izh-btn px-1.5 py-0.5 text-[9.5px]"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <canvas
        ref={canvasRef}
        className={`block w-full cursor-crosshair ${heightClass}`}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.min(1, Math.max(0, (e.clientX - rect.left - 42) / Math.max(40, rect.width - 66)));
          setHoverRpm(1000 + frac * (maxRpm - 1000));
        }}
        onMouseLeave={() => setHoverRpm(null)}
      />
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 5. Compare Lab: 3-Mode Drivetrain Chart (0-140 / Cruise RPM / 250kmh Gears)*/
/* -------------------------------------------------------------------------- */

export type CompareDriveMode = 'accel' | 'cruise' | 'gears';

interface CompareDriveChartProps {
  series: DerivedCompareAnalysis[];
  targetId?: number | null;
  mode: CompareDriveMode;
  onModeChange: (m: CompareDriveMode) => void;
  heightClass?: string;
}

export const CompareDriveChartCanvas: React.FC<CompareDriveChartProps> = ({
  series,
  targetId = null,
  mode,
  onModeChange,
  heightClass = 'h-[204px]',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const size = useCanvasSize(canvasRef);
  const [hoverXFrac, setHoverXFrac] = useState<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = size;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const padL = 42;
    const padR = mode === 'gears' ? 42 : 24;
    const padT = 24;
    const padB = 26;
    const gw = w - padL - padR;
    const gh = h - padT - padB;

    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(padL, padT, gw, gh);

    if (mode === 'accel') {
      const maxTData = Math.max(
        18,
        ...series.map((s) => s.accel.points[s.accel.points.length - 1]?.t ?? 20)
      );
      const tMax = Math.ceil(maxTData / 5) * 5;
      const yMax = 150;
      const px = (t: number) => padL + (t / tMax) * gw;
      const py = (kmh: number) => padT + gh - (kmh / yMax) * gh;

      // Grid
      ctx.lineWidth = 1;
      for (let t = 0; t <= tMax; t += 5) {
        const x = Math.round(px(t)) + 0.5;
        ctx.strokeStyle = 'rgba(43,43,43,0.12)';
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + gh);
        ctx.stroke();
      }
      for (const kmh of [30, 60, 100, 120, 140]) {
        const y = Math.round(py(kmh)) + 0.5;
        const isRef = kmh === 60 || kmh === 100;
        ctx.save();
        ctx.strokeStyle = isRef ? 'rgba(193,39,45,0.35)' : 'rgba(43,43,43,0.1)';
        if (isRef) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + gw, y);
        ctx.stroke();
        ctx.restore();
      }

      ctx.strokeStyle = '#2b2b2b';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(padL, padT, gw, gh);

      ctx.font = `bold 9px ${FONT_MONO}`;
      ctx.fillStyle = '#6b6353';
      ctx.textAlign = 'left';
      ctx.fillText('км/ч', 6, 11);
      ctx.textAlign = 'right';
      ctx.fillText('время разгона, с', padL + gw, h - 5);

      ctx.font = `9.5px ${FONT_MONO}`;
      ctx.fillStyle = '#536073';
      ctx.textAlign = 'right';
      for (const kmh of [0, 60, 100, 140]) {
        ctx.fillText(String(kmh), padL - 5, py(kmh) + 3);
      }
      ctx.textAlign = 'center';
      for (let t = 0; t <= tMax; t += 5) {
        ctx.fillText(`${t}с`, px(t), padT + gh + 15);
      }

      series.forEach((s) => {
        const pts = s.accel.points;
        if (pts.length < 2) return;
        const isTarget = s.id === targetId;
        ctx.save();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = isTarget ? 2.8 : 2.1;
        ctx.lineJoin = 'round';
        if (s.id < 0) ctx.setLineDash([5, 3]);
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const x = px(p.t);
          const y = py(Math.min(yMax, p.kmh));
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();

        // 0-100 marker dot
        if (s.t0100 !== null) {
          ctx.setLineDash([]);
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(px(s.t0100), py(100), 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      });

      if (hoverXFrac !== null && series.length > 0) {
        const hoverT = hoverXFrac * tMax;
        const hx = px(hoverT);
        ctx.save();
        ctx.strokeStyle = 'rgba(43,43,43,0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, padT + gh);
        ctx.stroke();

        const rows: { label: string; kmh: number; color: string }[] = [];
        for (const s of series) {
          const pts = s.accel.points;
          if (pts.length < 2) continue;
          const idx = pts.findIndex((p) => p.t >= hoverT);
          let kmh = pts[pts.length - 1].kmh;
          if (idx === 0) kmh = pts[0].kmh;
          else if (idx > 0) {
            const a = pts[idx - 1];
            const b = pts[idx];
            const f = (hoverT - a.t) / Math.max(0.01, b.t - a.t);
            kmh = a.kmh + (b.kmh - a.kmh) * f;
          }
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(hx, py(Math.min(yMax, kmh)), 3.5, 0, Math.PI * 2);
          ctx.fill();
          rows.push({ label: s.label.split(' (')[0].slice(0, 14), kmh, color: s.color });
        }
        rows.sort((a, b) => b.kmh - a.kmh);
        drawTooltipBox(
          ctx,
          hx,
          padT + 6,
          [
            { text: `t = ${hoverT.toFixed(1)} с`, bold: true },
            ...rows.map((r) => ({ text: `${r.label}: ${r.kmh.toFixed(0)} км/ч`, color: r.color })),
          ],
          padL,
          padL + gw
        );
        ctx.restore();
      }
    } else if (mode === 'cruise') {
      const vMin = 40;
      const vMax = 180;
      const rpmMax = Math.max(6000, ...series.map((s) => s.redline));
      const px = (v: number) => padL + ((v - vMin) / (vMax - vMin)) * gw;
      const py = (r: number) => padT + gh - ((r - 1000) / (rpmMax - 1000)) * gh;

      ctx.lineWidth = 1;
      for (let v = 60; v <= 160; v += 20) {
        const x = Math.round(px(v)) + 0.5;
        ctx.save();
        ctx.strokeStyle = v === 100 ? 'rgba(193,39,45,0.55)' : 'rgba(43,43,43,0.11)';
        if (v === 100) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + gh);
        ctx.stroke();
        ctx.restore();
      }
      for (let r = 2000; r <= rpmMax; r += 1000) {
        const y = Math.round(py(r)) + 0.5;
        ctx.strokeStyle = 'rgba(43,43,43,0.11)';
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + gw, y);
        ctx.stroke();
      }

      ctx.strokeStyle = '#2b2b2b';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(padL, padT, gw, gh);

      ctx.font = `bold 9px ${FONT_MONO}`;
      ctx.fillStyle = '#6b6353';
      ctx.textAlign = 'left';
      ctx.fillText('об/м', 4, 11);
      ctx.fillStyle = '#c1272d';
      ctx.fillText('100 км/ч', px(100) + 4, padT + 11);
      ctx.fillStyle = '#6b6353';
      ctx.textAlign = 'right';
      ctx.fillText('скорость на высшей, км/ч', padL + gw, h - 5);

      ctx.font = `9.5px ${FONT_MONO}`;
      ctx.fillStyle = '#536073';
      ctx.textAlign = 'right';
      for (let r = 1000; r <= rpmMax; r += 1000) {
        ctx.fillText(String(r), padL - 4, py(r) + 3);
      }
      ctx.textAlign = 'center';
      for (let v = 40; v <= 180; v += 20) {
        ctx.fillText(String(v), px(v), padT + gh + 15);
      }

      series.forEach((s) => {
        const topGear = s.gears[s.gears.length - 1] ?? 1;
        const isTarget = s.id === targetId;
        const rStart = rpmFromSpeed(vMin, topGear, s.fd, s.wheelRadius);
        const rEndRaw = rpmFromSpeed(vMax, topGear, s.fd, s.wheelRadius);
        const vEndClamped =
          rEndRaw > s.redline
            ? speedFromRpm(s.redline, topGear, s.fd, s.wheelRadius)
            : vMax;
        const rEnd = Math.min(s.redline, rEndRaw);

        ctx.save();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = isTarget ? 2.8 : 2.1;
        if (s.id < 0) ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(px(vMin), py(Math.max(1000, rStart)));
        ctx.lineTo(px(vEndClamped), py(rEnd));
        ctx.stroke();

        // Cruise dot at 100 km/h
        const r100 = rpmFromSpeed(100, topGear, s.fd, s.wheelRadius);
        ctx.setLineDash([]);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(px(100), py(r100), 3.8, 0, Math.PI * 2);
        ctx.fill();
        if (hoverXFrac === null) {
          ctx.font = `bold 8.5px ${FONT_MONO}`;
          ctx.textAlign = 'left';
          ctx.fillText(`${Math.round(r100)}`, px(100) + 6, py(r100) + 3);
        }
        ctx.restore();
      });

      if (hoverXFrac !== null && series.length > 0) {
        const speedKmh = Math.round(vMin + hoverXFrac * (vMax - vMin));
        const hx = px(speedKmh);
        ctx.save();
        ctx.strokeStyle = 'rgba(43,43,43,0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, padT + gh);
        ctx.stroke();

        const rows = series.map((s) => {
          const topG = s.gears[s.gears.length - 1] ?? 1;
          const r = rpmFromSpeed(speedKmh, topG, s.fd, s.wheelRadius);
          return { label: s.label.split(' (')[0].slice(0, 14), r, color: s.color };
        });
        rows.sort((a, b) => a.r - b.r);

        drawTooltipBox(
          ctx,
          hx,
          padT + 6,
          [
            { text: `${speedKmh} км/ч (высшая)`, bold: true },
            ...rows.map((row) => ({
              text: `${row.label}: ${Math.round(row.r)} об/м`,
              color: row.color,
            })),
          ],
          padL,
          padL + gw
        );
        ctx.restore();
      }
    } else {
      // 'gears' mode: raised 250 km/h Y-axis ceiling + clean 1st & top gear when >=2 builds
      const maxRpm = Math.max(6500, ...series.map((s) => s.redline + 300));
      const topRedlineSpeed = Math.max(
        220,
        ...series.map((s) =>
          speedFromRpm(s.redline, s.gears[s.gears.length - 1] ?? 1, s.fd, s.wheelRadius)
        )
      );
      const yMax = Math.max(250, Math.ceil(topRedlineSpeed / 50) * 50);
      const px = (r: number) => padL + ((r - 1000) / (maxRpm - 1000)) * gw;
      const py = (kmh: number) => padT + gh - (kmh / yMax) * gh;

      ctx.lineWidth = 1;
      for (let r = 1000; r <= maxRpm; r += 1000) {
        const x = Math.round(px(r)) + 0.5;
        ctx.strokeStyle = 'rgba(43,43,43,0.12)';
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + gh);
        ctx.stroke();
      }
      for (let v = 50; v < yMax; v += 50) {
        const y = Math.round(py(v)) + 0.5;
        ctx.strokeStyle = 'rgba(43,43,43,0.1)';
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + gw, y);
        ctx.stroke();
      }

      ctx.strokeStyle = '#2b2b2b';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(padL, padT, gw, gh);

      ctx.font = `bold 9px ${FONT_MONO}`;
      ctx.fillStyle = '#6b6353';
      ctx.textAlign = 'left';
      ctx.fillText('км/ч', 6, 11);
      ctx.textAlign = 'right';
      ctx.fillText(
        series.length >= 2 ? 'пунктир: 1-я · сплошная: высшая' : 'все передачи · ×1000 об/мин',
        padL + gw,
        h - 5
      );

      ctx.font = `9.5px ${FONT_MONO}`;
      ctx.fillStyle = '#536073';
      ctx.textAlign = 'right';
      for (let v = 0; v <= yMax; v += 50) {
        ctx.fillText(String(v), padL - 5, py(v) + 3);
      }
      ctx.textAlign = 'center';
      for (let r = 1000; r <= maxRpm; r += 1000) {
        ctx.fillText(String(r / 1000), px(r), padT + gh + 15);
      }

      if (series.length === 1) {
        const s = series[0];
        const gearCols = ['#1d5c8f', '#266b38', '#b45309', '#c1272d', '#6d28d9'];
        s.gears.forEach((ratio, idx) => {
          const col = gearCols[idx % gearCols.length];
          const v0 = speedFromRpm(1000, ratio, s.fd, s.wheelRadius);
          const v1 = speedFromRpm(s.redline, ratio, s.fd, s.wheelRadius);
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(px(1000), py(v0));
          ctx.lineTo(px(s.redline), py(v1));
          ctx.stroke();
          ctx.fillStyle = col;
          ctx.font = `bold 9px ${FONT_MONO}`;
          ctx.textAlign = 'left';
          ctx.fillText(`${idx + 1} (${Math.round(v1)})`, px(s.redline) + 4, Math.max(padT + 10, py(v1) + 3));
        });
      } else {
        series.forEach((s, idx) => {
          const g1 = s.gears[0] ?? 3.5;
          const gTop = s.gears[s.gears.length - 1] ?? 1;
          const isTarget = s.id === targetId;

          // 1st gear thin dashed
          ctx.save();
          ctx.strokeStyle = s.color;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(px(1000), py(speedFromRpm(1000, g1, s.fd, s.wheelRadius)));
          ctx.lineTo(px(s.redline), py(speedFromRpm(s.redline, g1, s.fd, s.wheelRadius)));
          ctx.stroke();

          // Top gear bold solid
          const vTop1 = speedFromRpm(1000, gTop, s.fd, s.wheelRadius);
          const vTopRed = speedFromRpm(s.redline, gTop, s.fd, s.wheelRadius);
          ctx.setLineDash([]);
          ctx.lineWidth = isTarget ? 2.8 : 2.1;
          ctx.beginPath();
          ctx.moveTo(px(1000), py(vTop1));
          ctx.lineTo(px(s.redline), py(vTopRed));
          ctx.stroke();

          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(px(s.redline), py(vTopRed), 3.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = `bold 8.5px ${FONT_MONO}`;
          ctx.textAlign = 'left';
          ctx.fillText(
            `${s.gears.length} (${Math.round(vTopRed)})`,
            px(s.redline) + 4,
            Math.max(padT + 10 + idx * 10, Math.min(padT + gh - 4, py(vTopRed) + 3))
          );
          ctx.restore();
        });
      }

      if (hoverXFrac !== null && series.length > 0) {
        const rpm = Math.round((1000 + hoverXFrac * (maxRpm - 1000)) / 100) * 100;
        const hx = px(rpm);
        ctx.save();
        ctx.strokeStyle = 'rgba(43,43,43,0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, padT + gh);
        ctx.stroke();

        const tooltipLines =
          series.length === 1
            ? [
                { text: `${rpm} об/мин`, bold: true },
                ...series[0].gears.map((g, i) => ({
                  text: `${i + 1}-я: ${speedFromRpm(rpm, g, series[0].fd, series[0].wheelRadius).toFixed(0)} км/ч`,
                  color: ['#1d5c8f', '#266b38', '#b45309', '#c1272d', '#6d28d9'][i % 5],
                })),
              ]
            : [
                { text: `${rpm} об/мин (высшая / 1-я)`, bold: true },
                ...series.map((s) => {
                  const vTop = speedFromRpm(rpm, s.gears[s.gears.length - 1] ?? 1, s.fd, s.wheelRadius);
                  const v1 = speedFromRpm(rpm, s.gears[0] ?? 3.5, s.fd, s.wheelRadius);
                  return {
                    text: `${s.label.split(' (')[0].slice(0, 12)}: ${vTop.toFixed(0)} / ${v1.toFixed(0)} км/ч`,
                    color: s.color,
                  };
                }),
              ];
        drawTooltipBox(ctx, hx, padT + 6, tooltipLines, padL, padL + gw);
        ctx.restore();
      }
    }

    ctx.restore();
  }, [series, targetId, mode, hoverXFrac, size]);

  return (
    <div className="tech-paper flex min-h-0 flex-col p-2">
      <div className="mb-1 flex shrink-0 flex-wrap items-center justify-between gap-1.5 font-mono text-[10px]">
        <span className="font-bold text-[#2b2b2b]">
          ДИНАМИКА И ТРАНСМИССИЯ
        </span>
        <div className="flex items-center gap-1">
          {(
            [
              ['accel', 'Разгон 0–140'],
              ['cruise', 'Крейсер (об/мин)'],
              ['gears', 'Раскладка передач'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`cmp-drive-${id}`}
              data-active={mode === id}
              onClick={() => onModeChange(id)}
              className="izh-btn px-1.5 py-0.5 text-[9.5px]"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <canvas
        ref={canvasRef}
        className={`block w-full cursor-crosshair ${heightClass}`}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const padR = mode === 'gears' ? 42 : 24;
          const frac = Math.min(1, Math.max(0, (e.clientX - rect.left - 42) / Math.max(40, rect.width - 42 - padR)));
          setHoverXFrac(frac);
        }}
        onMouseLeave={() => setHoverXFrac(null)}
      />
    </div>
  );
};
