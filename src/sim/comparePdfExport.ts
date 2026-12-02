import {
  EXHAUST_OPTIONS,
  FUEL_LABELS,
  HEAD_OPTIONS,
  fuelFromRon,
} from './catalog';
import {
  buildComparisonAnalysis,
  formatInductionLabel,
  pickDistinctComparisonTargets,
  pickSmartComparisonTarget,
  type DerivedCompareAnalysis,
} from './compareAnalysis';
import type { CompareExportContext } from './compareExport';
import { buildNiceTicks } from './chartMath';
import { rpmFromSpeed, speedFromRpm } from './drivetrainMath';
import { checkCompatibility, createEngineModel } from './engineModel';
import { buildPdfFromJpegs, dataUrlToBytes, type PdfImagePage } from './pdfBuilder';

const PDF_W = 1654; // A4 @ 200 DPI
const PDF_H = 2339;
const FONT_MONO = '"PT Mono", ui-monospace, Menlo, Consolas, monospace';
const FONT_SERIF = 'Georgia, "Times New Roman", serif';

function createPageCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = PDF_W;
  canvas.height = PDF_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return [canvas, ctx];
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width <= maxW) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function shortenGearboxLabel(id: string, fallback: string): string {
  switch (id) {
    case 'izh2125_4':
      return 'Иж 4-ст';
    case 'vaz2107_5':
      return 'ВАЗ 5-ст';
    case 'vaz2106_r1_5':
      return 'R1 5-ст';
    case 'sierra_type9_5':
      return 'Sierra 5-ст';
    case 'aisin_a42dl':
      return 'Aisin 4-АКПП';
    default:
      return fallback.slice(0, 12);
  }
}

function drawPageFrameAndMasthead(
  ctx: CanvasRenderingContext2D,
  subtitle: string,
  pageNum: number,
  totalPages: number,
  ctxData: CompareExportContext
): number {
  ctx.fillStyle = '#f7f2e7';
  ctx.fillRect(0, 0, PDF_W, PDF_H);

  // Editorial double border
  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, PDF_W - 72, PDF_H - 72);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(46, 46, PDF_W - 92, PDF_H - 92);

  // Red ZA RULEM badge
  ctx.fillStyle = '#c1272d';
  ctx.fillRect(72, 70, 220, 56);
  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 2;
  ctx.strokeRect(72, 70, 220, 56);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 28px ${FONT_SERIF}`;
  ctx.textAlign = 'center';
  ctx.fillText('ЗА РУЛЁМ', 182, 108);

  // Title & Metadata
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2b2b2b';
  ctx.font = `bold 32px ${FONT_SERIF}`;
  ctx.fillText('ИЖ-2125 «КОМБИ» · ЛАБОРАТОРИЯ СРАВНЕНИЯ', 314, 99);

  const dateStr = (ctxData.timestampIso ?? new Date().toISOString()).slice(0, 16).replace('T', ' ');
  ctx.fillStyle = '#5b4a30';
  ctx.font = `16.5px ${FONT_MONO}`;
  ctx.fillText(
    `${subtitle} · ${dateStr} · Условия: ${ctxData.ambientC > 0 ? `+${ctxData.ambientC}` : ctxData.ambientC}°C, ${ctxData.altitudeM} м`,
    314,
    126
  );

  // Page stamp
  ctx.textAlign = 'right';
  ctx.fillStyle = '#c1272d';
  ctx.strokeStyle = '#c1272d';
  ctx.lineWidth = 2;
  ctx.strokeRect(PDF_W - 224, 70, 152, 56);
  ctx.font = `bold 18px ${FONT_MONO}`;
  ctx.fillText(`СТР. ${pageNum} / ${totalPages}`, PDF_W - 148, 105);

  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(72, 144);
  ctx.lineTo(PDF_W - 72, 144);
  ctx.stroke();

  // Legend row
  let lx = 72;
  let ly = 176;
  ctx.textAlign = 'left';
  ctx.font = `bold 15.5px ${FONT_MONO}`;
  for (const b of ctxData.builds) {
    const label = b.id === ctxData.baseline.id ? `${b.label} [ЭТАЛОН]` : b.label;
    const itemW = ctx.measureText(label).width + 44;
    if (lx + itemW > PDF_W - 72) {
      lx = 72;
      ly += 28;
    }
    ctx.fillStyle = b.color;
    ctx.fillRect(lx, ly - 15, 17, 17);
    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(lx, ly - 15, 17, 17);
    ctx.fillStyle = '#2b2b2b';
    ctx.fillText(label, lx + 25, ly);
    lx += itemW;
  }

  // Footer rule & colophon
  ctx.strokeStyle = 'rgba(43,43,43,0.3)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(72, PDF_H - 90);
  ctx.lineTo(PDF_W - 72, PDF_H - 90);
  ctx.stroke();

  ctx.fillStyle = '#6b6353';
  ctx.font = `14px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText('ВИРТУАЛЬНЫЙ ГАРАЖ ИЖ-2125 · ФИЗИЧЕСКИЙ СТЕНД УЗАМ-412 · ДИНОСТЕНД DIN 70020', 72, PDF_H - 64);
  ctx.textAlign = 'right';
  ctx.fillText(`Эталон расчёта Δ: ${ctxData.baseline.label}`, PDF_W - 72, PDF_H - 64);

  return ly + 22;
}

function drawSectionHeading(
  ctx: CanvasRenderingContext2D,
  title: string,
  rightNote: string,
  y: number
): number {
  const x0 = 72;
  const w = PDF_W - 144;
  ctx.fillStyle = '#2b2b2b';
  ctx.fillRect(x0, y, 8, 22);
  ctx.font = `bold 17px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(title, x0 + 18, y + 17);

  if (rightNote) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#6b6353';
    ctx.font = `14px ${FONT_MONO}`;
    ctx.fillText(rightNote, x0 + w, y + 17);
  }
  return y + 32;
}

function drawComparisonTable(
  ctx: CanvasRenderingContext2D,
  builds: DerivedCompareAnalysis[],
  baseline: DerivedCompareAnalysis,
  startY: number
): number {
  const x0 = 72;
  const totalW = PDF_W - 144; // 1510
  const rowH = 50;
  const headerH = 42;

  const cols = [
    { title: 'Сборка', w: 285 },
    { title: 'ДВС / СЖ', w: 132 },
    { title: 'BHP / WHP', w: 164 },
    { title: 'Момент', w: 130 },
    { title: '0–60', w: 94 },
    { title: '0–100', w: 122 },
    { title: '@100', w: 134 },
    { title: 'Vmax', w: 106 },
    { title: '90 / Гор.', w: 115 },
    { title: 'КПП · ГП', w: 228 }, // 285+132+164+130+94+122+134+106+115+228 = 1510
  ];

  const bestPower = Math.max(0, ...builds.map((d) => d.powerHp));
  const bestWhp = Math.max(0, ...builds.map((d) => d.peakWhp));
  const bestTorque = Math.max(0, ...builds.map((d) => d.torqueNm));
  const bestMaxSpeed = Math.max(0, ...builds.map((d) => d.maxSpeedKmh));
  const bestCruise = builds.length ? Math.min(...builds.map((d) => d.cruiseRpm100)) : 0;
  const vals060 = builds.map((d) => d.t060).filter((v): v is number => v !== null);
  const best060 = vals060.length ? Math.min(...vals060) : null;
  const vals0100 = builds.map((d) => d.t0100).filter((v): v is number => v !== null);
  const best0100 = vals0100.length ? Math.min(...vals0100) : null;

  // Header
  ctx.fillStyle = '#ede5d4';
  ctx.fillRect(x0, startY, totalW, headerH);
  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 2;
  ctx.strokeRect(x0, startY, totalW, headerH);

  let cx = x0;
  ctx.fillStyle = '#2b2b2b';
  ctx.font = `bold 14.5px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  for (const c of cols) {
    ctx.fillText(c.title, cx + 8, startY + 27);
    cx += c.w;
  }

  let ry = startY + headerH;
  builds.forEach((b, idx) => {
    const isBase = b.id === baseline.id;
    ctx.fillStyle = isBase ? '#f2ebdc' : idx % 2 === 0 ? '#fbf8f1' : '#fffdf8';
    ctx.fillRect(x0, ry, totalW, rowH);
    ctx.strokeStyle = 'rgba(43,43,43,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, ry, totalW, rowH);

    // Swatch + Name
    ctx.fillStyle = b.color;
    ctx.fillRect(x0 + 8, ry + 16, 15, 15);
    ctx.strokeStyle = '#2b2b2b';
    ctx.strokeRect(x0 + 8, ry + 16, 15, 15);

    ctx.fillStyle = '#2b2b2b';
    ctx.font = `bold 14.5px ${FONT_MONO}`;
    const labelTxt = `${b.label.slice(0, 20)}${isBase ? ' [ЭТЛ]' : ''}`;
    ctx.fillText(labelTxt, x0 + 30, ry + 30);

    const drawMetricWithDelta = (
      cellX: number,
      mainText: string,
      mainColor: string,
      mainBold: boolean,
      diff: number | null,
      dec = 0,
      invertGood = false
    ) => {
      ctx.font = `${mainBold ? 'bold ' : ''}14px ${FONT_MONO}`;
      ctx.fillStyle = mainColor;
      ctx.fillText(mainText, cellX + 8, ry + 30);
      if (!isBase && diff !== null && Number.isFinite(diff)) {
        const thresh = dec === 0 ? 0.5 : 0.05;
        if (Math.abs(diff) >= thresh) {
          const wMain = ctx.measureText(mainText).width;
          const isGood = invertGood ? diff < 0 : diff > 0;
          const sign = diff > 0 ? '+' : '';
          const dStr = ` (${sign}${dec === 0 ? Math.round(diff) : diff.toFixed(dec)})`;
          ctx.font = `bold 12.5px ${FONT_MONO}`;
          ctx.fillStyle = isGood ? '#266b38' : '#c1272d';
          ctx.fillText(dStr, cellX + 8 + wMain, ry + 30);
        }
      }
    };

    let colIdx = 1;
    let cellX = x0 + cols[0].w;

    // ДВС / СЖ
    drawMetricWithDelta(
      cellX,
      `${b.dispCc} · ${b.compression.toFixed(2)}`,
      '#2b2b2b',
      false,
      null
    );
    cellX += cols[colIdx++].w;

    // BHP / WHP
    const bhpText = `${b.powerHp}/${b.peakWhp}`;
    drawMetricWithDelta(
      cellX,
      bhpText,
      b.powerHp === bestPower || b.peakWhp === bestWhp ? '#1d5c8f' : '#2b2b2b',
      b.powerHp === bestPower || b.peakWhp === bestWhp,
      b.peakWhp - baseline.peakWhp
    );
    cellX += cols[colIdx++].w;

    // Момент
    drawMetricWithDelta(
      cellX,
      `${b.torqueNm}`,
      b.torqueNm === bestTorque ? '#1d5c8f' : '#2b2b2b',
      b.torqueNm === bestTorque,
      b.torqueNm - baseline.torqueNm
    );
    cellX += cols[colIdx++].w;

    // 0-60
    drawMetricWithDelta(
      cellX,
      b.t060 !== null ? `${b.t060.toFixed(1)}с` : '—',
      best060 !== null && b.t060 === best060 ? '#266b38' : '#2b2b2b',
      best060 !== null && b.t060 === best060,
      null
    );
    cellX += cols[colIdx++].w;

    // 0-100
    drawMetricWithDelta(
      cellX,
      b.t0100 !== null ? `${b.t0100.toFixed(1)}с` : '—',
      best0100 !== null && b.t0100 === best0100 ? '#266b38' : '#2b2b2b',
      best0100 !== null && b.t0100 === best0100,
      b.t0100 !== null && baseline.t0100 !== null ? b.t0100 - baseline.t0100 : null,
      1,
      true
    );
    cellX += cols[colIdx++].w;

    // @100
    drawMetricWithDelta(
      cellX,
      `${b.cruiseRpm100}`,
      b.cruiseRpm100 === bestCruise ? '#266b38' : '#2b2b2b',
      b.cruiseRpm100 === bestCruise,
      b.cruiseRpm100 - baseline.cruiseRpm100,
      0,
      true
    );
    cellX += cols[colIdx++].w;

    // Vmax
    drawMetricWithDelta(
      cellX,
      `${b.maxSpeedKmh}`,
      b.maxSpeedKmh === bestMaxSpeed ? '#266b38' : '#2b2b2b',
      b.maxSpeedKmh === bestMaxSpeed,
      b.maxSpeedKmh - baseline.maxSpeedKmh
    );
    cellX += cols[colIdx++].w;

    // 90 / Гор.
    drawMetricWithDelta(
      cellX,
      `${b.fuel.highway90L100.toFixed(1)}/${b.fuel.cityL100.toFixed(1)}`,
      '#2b2b2b',
      false,
      null
    );
    cellX += cols[colIdx++].w;

    // КПП · ГП (short crisp label, zero right clipping)
    const gbShort = shortenGearboxLabel(b.gearbox.id, b.gearbox.short);
    drawMetricWithDelta(
      cellX,
      `${gbShort} · ${b.fd.toFixed(2)}`,
      '#2b2b2b',
      false,
      null
    );

    ry += rowH;
  });

  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 2;
  ctx.strokeRect(x0, startY, totalW, ry - startY);
  return ry + 20;
}

function drawLeadersStrip(
  ctx: CanvasRenderingContext2D,
  builds: DerivedCompareAnalysis[],
  baseline: DerivedCompareAnalysis,
  y: number
): number {
  const x0 = 72;
  const totalW = PDF_W - 144;
  const gap = 16;
  const boxW = (totalW - gap * 3) / 4;
  const boxH = 88;

  const byPower = [...builds].sort((a, b) => b.peakWhp - a.peakWhp || b.powerHp - a.powerHp)[0];
  const byAccel = [...builds]
    .filter((b) => b.t0100 !== null)
    .sort((a, b) => (a.t0100 ?? 99) - (b.t0100 ?? 99))[0] ?? builds[0];
  const byCruise = [...builds].sort((a, b) => a.cruiseRpm100 - b.cruiseRpm100)[0];

  const cards = [
    {
      kicker: 'МАКС. ОТДАЧА (BHP / WHP)',
      value: `${byPower.powerHp} / ${byPower.peakWhp} л.с.`,
      sub: `${byPower.label.slice(0, 18)} · ${byPower.torqueNm} Н·м`,
      accent: '#c1272d',
    },
    {
      kicker: 'ЛУЧШАЯ ДИНАМИКА И Vmax',
      value: `${byAccel.t0100 !== null ? `${byAccel.t0100.toFixed(1)} с` : '—'} · ${byAccel.maxSpeedKmh} км/ч`,
      sub: `${byAccel.label.slice(0, 18)} · 0–60: ${byAccel.t060 ?? '—'} с`,
      accent: '#266b38',
    },
    {
      kicker: 'ТРАССОВЫЙ КРЕЙСЕР @100',
      value: `${byCruise.cruiseRpm100} об/м`,
      sub: `${byCruise.label.slice(0, 18)} · ${byCruise.fuel.highway90L100.toFixed(1)} л/100`,
      accent: '#1d5c8f',
    },
    {
      kicker: 'ЭТАЛОН СРАВНЕНИЯ (БАЗА Δ)',
      value: `${baseline.powerHp} л.с. · ${baseline.t0100 ?? '—'} с`,
      sub: `${baseline.label.slice(0, 20)} · @100: ${baseline.cruiseRpm100}`,
      accent: '#2b2b2b',
    },
  ];

  cards.forEach((c, idx) => {
    const bx = x0 + idx * (boxW + gap);
    ctx.fillStyle = '#fbf8f1';
    ctx.fillRect(bx, y, boxW, boxH);
    ctx.strokeStyle = 'rgba(43,43,43,0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, y, boxW, boxH);

    ctx.fillStyle = c.accent;
    ctx.fillRect(bx, y, boxW, 5);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#6b6353';
    ctx.font = `bold 12px ${FONT_MONO}`;
    ctx.fillText(c.kicker, bx + 14, y + 25);

    ctx.fillStyle = '#2b2b2b';
    ctx.font = `bold 19px ${FONT_MONO}`;
    ctx.fillText(c.value, bx + 14, y + 53);

    ctx.fillStyle = '#5b4a30';
    ctx.font = `13px ${FONT_MONO}`;
    ctx.fillText(c.sub, bx + 14, y + 75);
  });

  return y + boxH + 22;
}

function drawFactorGrid(
  ctx: CanvasRenderingContext2D,
  baseline: DerivedCompareAnalysis,
  target: DerivedCompareAnalysis,
  startY: number,
  opts?: { titlePrefix?: string; compact?: boolean }
): number {
  const report = buildComparisonAnalysis(baseline, target);
  const x0 = 72;
  const totalW = PDF_W - 144;
  const gap = 16;
  const boxW = (totalW - gap) / 2;
  const boxH = opts?.compact ? 116 : 138;
  const rowGap = opts?.compact ? 10 : 14;
  const titlePrefix = opts?.titlePrefix ?? 'АНАЛИЗ ВЛИЯНИЯ';

  // Header strip for pair
  ctx.fillStyle = '#ede5d4';
  ctx.fillRect(x0, startY, totalW, 30);
  ctx.strokeStyle = 'rgba(43,43,43,0.35)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x0, startY, totalW, 30);

  ctx.fillStyle = baseline.color;
  ctx.fillRect(x0 + 10, startY + 8, 14, 14);
  ctx.fillStyle = '#2b2b2b';
  ctx.font = `bold 15.5px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(`${titlePrefix}:  ${baseline.label}   →   ${target.label}`, x0 + 32, startY + 21);

  const y = startY + 38;
  report.factors.forEach((f, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const bx = x0 + col * (boxW + gap);
    const by = y + row * (boxH + rowGap);

    ctx.fillStyle = '#fbf8f1';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = 'rgba(43,43,43,0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, by, boxW, boxH);

    // Accent left stripe
    ctx.fillStyle = f.tone === 'pos' ? '#266b38' : f.tone === 'warn' ? '#b45309' : '#1d5c8f';
    ctx.fillRect(bx, by, 7, boxH);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#6b6353';
    ctx.font = `bold 13px ${FONT_MONO}`;
    ctx.fillText(f.category.toUpperCase(), bx + 18, by + 22);

    ctx.fillStyle = f.tone === 'pos' ? '#14532d' : f.tone === 'warn' ? '#9a3412' : '#2b2b2b';
    ctx.font = `bold 14.5px ${FONT_MONO}`;
    ctx.fillText(f.headline.slice(0, 58), bx + 18, by + 46);

    ctx.fillStyle = '#3b352c';
    ctx.font = `13.5px ${FONT_MONO}`;
    const maxLines = opts?.compact ? 2 : 3;
    const wrapped = wrapLines(ctx, f.detail, boxW - 32).slice(0, maxLines);
    wrapped.forEach((line, li) => {
      ctx.fillText(line, bx + 18, by + 72 + li * 19);
    });
  });

  return y + 2 * boxH + rowGap + 10;
}

function drawPdfChartBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  subtitle: string
) {
  ctx.fillStyle = '#fbf8f1';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#2b2b2b';
  ctx.font = `bold 17px ${FONT_MONO}`;
  ctx.fillText(title, x + 16, y + 28);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#6b6353';
  ctx.font = `14px ${FONT_MONO}`;
  ctx.fillText(subtitle, x + w - 16, y + 28);

  return {
    px: x + 66,
    py: y + 48,
    pw: w - 92,
    ph: h - 92,
  };
}

function curvesMatchVsh(a: DerivedCompareAnalysis, b: DerivedCompareAnalysis): boolean {
  if (a.vsh.length !== b.vsh.length) return false;
  for (let i = 0; i < a.vsh.length; i += 1) {
    if (
      Math.abs(a.vsh[i].torque - b.vsh[i].torque) > 0.4 ||
      Math.abs(a.vsh[i].powerHp - b.vsh[i].powerHp) > 0.4
    ) {
      return false;
    }
  }
  return true;
}

function renderEngineMetricChart(
  ctx: CanvasRenderingContext2D,
  builds: DerivedCompareAnalysis[],
  x: number,
  y: number,
  w: number,
  h: number,
  mode: 'torque' | 'whp_bhp' | 'whp'
) {
  const title =
    mode === 'torque'
      ? 'КРУТЯЩИЙ МОМЕНТ ДВС (Н·М)'
      : mode === 'whp_bhp'
        ? 'МОЩНОСТЬ: МАХОВИК (BHP) И КОЛЁСА (WHP)'
        : 'КОЛЁСНАЯ МОЩНОСТЬ НА БАРАБАНАХ (WHP)';
  const subtitle = mode === 'whp_bhp' ? 'пунктир: BHP · сплошная: WHP' : 'по цвету сборки';
  const plot = drawPdfChartBox(ctx, x, y, w, h, title, subtitle);

  const maxRpm = Math.max(6500, ...builds.map((b) => b.redline + 400));
  let maxData = mode === 'torque' ? 120 : 80;
  for (const b of builds) {
    for (let i = 0; i < b.vsh.length; i += 1) {
      const val =
        mode === 'torque'
          ? b.vsh[i].torque
          : mode === 'whp_bhp'
            ? b.vsh[i].powerHp
            : b.whpCurve[i]?.whp ?? b.vsh[i].powerHp * 0.86;
      if (val > maxData) maxData = val;
    }
  }
  const yAxis = buildNiceTicks(maxData, 4, mode === 'torque' ? 100 : 80);
  const mapX = (r: number) => plot.px + ((r - 1000) / (maxRpm - 1000)) * plot.pw;
  const mapY = (v: number) => plot.py + plot.ph - (v / yAxis.max) * plot.ph;

  ctx.fillStyle = '#fffdf8';
  ctx.fillRect(plot.px, plot.py, plot.pw, plot.ph);

  ctx.lineWidth = 1;
  for (let r = 1000; r <= maxRpm; r += 1000) {
    const gx = mapX(r);
    ctx.strokeStyle = 'rgba(43,43,43,0.14)';
    ctx.beginPath();
    ctx.moveTo(gx, plot.py);
    ctx.lineTo(gx, plot.py + plot.ph);
    ctx.stroke();
    ctx.fillStyle = '#536073';
    ctx.font = `14px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(r), gx, plot.py + plot.ph + 22);
  }
  yAxis.ticks.forEach((v) => {
    const gy = mapY(v);
    ctx.strokeStyle = 'rgba(43,43,43,0.12)';
    ctx.beginPath();
    ctx.moveTo(plot.px, gy);
    ctx.lineTo(plot.px + plot.pw, gy);
    ctx.stroke();
    ctx.fillStyle = '#536073';
    ctx.font = `14px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(v)), plot.px - 8, gy + 5);
  });

  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(plot.px, plot.py, plot.pw, plot.ph);

  const peaks: { pkX: number; pkY: number; val: number; color: string }[] = [];

  builds.forEach((b, bIdx) => {
    if (b.vsh.length < 2) return;
    // If curve overlaps an earlier build identically, draw top stroke dashed so both colors stay visible
    const overlapsEarlier =
      mode === 'torque'
        ? builds.slice(0, bIdx).some((prev) => curvesMatchVsh(prev, b))
        : builds.slice(0, bIdx).some((prev) => curvesMatchVsh(prev, b) && prev.isAt === b.isAt);

    if (mode === 'whp_bhp' && !overlapsEarlier) {
      ctx.save();
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 2.0;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      b.vsh.forEach((p, idx) => {
        const px = mapX(p.rpm);
        const py = mapY(p.powerHp);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 3.5;
    ctx.lineJoin = 'round';
    if (overlapsEarlier) ctx.setLineDash([12, 8]);
    ctx.beginPath();
    let bestVal = -Infinity;
    let bestRpm = 1000;
    b.vsh.forEach((p, idx) => {
      const val =
        mode === 'torque'
          ? p.torque
          : b.whpCurve[idx]?.whp ?? p.powerHp * 0.86;
      if (val > bestVal) {
        bestVal = val;
        bestRpm = p.rpm;
      }
      const px = mapX(p.rpm);
      const py = mapY(val);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    const pkX = mapX(bestRpm);
    const pkY = mapY(bestVal);
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.arc(pkX, pkY, overlapsEarlier ? 4.5 : 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    peaks.push({ pkX, pkY, val: bestVal, color: b.color });
  });

  // Deduplicate identical (pkX, pkY, roundedVal) peaks so labels never stack on the same pixels
  const uniquePeaks: { pkX: number; pkY: number; val: number; colors: string[] }[] = [];
  for (const pk of peaks) {
    const rounded = Math.round(pk.val);
    const existing = uniquePeaks.find(
      (u) =>
        Math.abs(u.pkX - pk.pkX) < 10 &&
        Math.abs(u.pkY - pk.pkY) < 10 &&
        Math.round(u.val) === rounded
    );
    if (existing) {
      if (!existing.colors.includes(pk.color)) existing.colors.push(pk.color);
    } else {
      uniquePeaks.push({ pkX: pk.pkX, pkY: pk.pkY, val: pk.val, colors: [pk.color] });
    }
  }

  uniquePeaks.sort((a, b) => b.val - a.val);
  const placed: { x: number; y: number }[] = [];
  ctx.font = `bold 15px ${FONT_MONO}`;
  for (const pk of uniquePeaks) {
    const right = pk.pkX <= plot.px + plot.pw * 0.72;
    ctx.textAlign = right ? 'left' : 'right';
    const lx = pk.pkX + (right ? 10 : -10);
    let ly = Math.max(plot.py + 20, pk.pkY - 10);
    for (const prev of placed) {
      if (Math.abs(prev.x - lx) < 46 && Math.abs(prev.y - ly) < 20) {
        ly = Math.min(plot.py + plot.ph - 10, prev.y + 22);
      }
    }
    placed.push({ x: lx, y: ly });
    ctx.fillStyle = pk.colors[0];
    ctx.fillText(`${Math.round(pk.val)}`, lx, ly);
  }
}

function renderAccelChart(
  ctx: CanvasRenderingContext2D,
  builds: DerivedCompareAnalysis[],
  x: number,
  y: number,
  w: number,
  h: number
) {
  const plot = drawPdfChartBox(ctx, x, y, w, h, 'ДИНАМИКА РАЗГОНА 0–140 КМ/Ч', 'отсечки 60 и 100 км/ч');
  const maxTData = Math.max(18, ...builds.map((b) => b.accel.points[b.accel.points.length - 1]?.t ?? 20));
  const tMax = Math.ceil(maxTData / 5) * 5;
  const yMax = 150;
  const mapX = (t: number) => plot.px + (t / tMax) * plot.pw;
  const mapY = (kmh: number) => plot.py + plot.ph - (kmh / yMax) * plot.ph;

  ctx.fillStyle = '#fffdf8';
  ctx.fillRect(plot.px, plot.py, plot.pw, plot.ph);

  for (let t = 0; t <= tMax; t += 5) {
    const gx = mapX(t);
    ctx.strokeStyle = 'rgba(43,43,43,0.14)';
    ctx.beginPath();
    ctx.moveTo(gx, plot.py);
    ctx.lineTo(gx, plot.py + plot.ph);
    ctx.stroke();
    ctx.fillStyle = '#536073';
    ctx.font = `14px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${t}с`, gx, plot.py + plot.ph + 22);
  }

  for (const kmh of [0, 30, 60, 100, 120, 140]) {
    const gy = mapY(kmh);
    const isRef = kmh === 60 || kmh === 100;
    ctx.save();
    ctx.strokeStyle = isRef ? 'rgba(193,39,45,0.45)' : 'rgba(43,43,43,0.12)';
    if (isRef) ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(plot.px, gy);
    ctx.lineTo(plot.px + plot.pw, gy);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#536073';
    ctx.font = `14px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(kmh), plot.px - 8, gy + 5);
  }

  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(plot.px, plot.py, plot.pw, plot.ph);

  builds.forEach((b, bIdx) => {
    if (b.accel.points.length < 2) return;
    const overlapsEarlier = builds
      .slice(0, bIdx)
      .some((prev) => prev.t0100 !== null && b.t0100 !== null && Math.abs(prev.t0100 - b.t0100) < 0.05 && Math.abs(prev.maxSpeedKmh - b.maxSpeedKmh) <= 1);
    ctx.save();
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 3.5;
    ctx.lineJoin = 'round';
    if (overlapsEarlier) ctx.setLineDash([12, 8]);
    ctx.beginPath();
    b.accel.points.forEach((p, idx) => {
      const px = mapX(p.t);
      const py = mapY(Math.min(yMax, p.kmh));
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    if (b.t0100 !== null) {
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(mapX(b.t0100), mapY(100), 5.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  });
}

function renderCruiseChart(
  ctx: CanvasRenderingContext2D,
  builds: DerivedCompareAnalysis[],
  x: number,
  y: number,
  w: number,
  h: number
) {
  const plot = drawPdfChartBox(ctx, x, y, w, h, 'КРЕЙСЕРСКИЕ ОБОРОТЫ НА ВЫСШЕЙ', 'линия 100 км/ч');
  const vMin = 40;
  const vMax = 180;
  const rpmMax = Math.max(6000, ...builds.map((b) => b.redline));
  const mapX = (v: number) => plot.px + ((v - vMin) / (vMax - vMin)) * plot.pw;
  const mapY = (r: number) => plot.py + plot.ph - ((r - 1000) / (rpmMax - 1000)) * plot.ph;

  ctx.fillStyle = '#fffdf8';
  ctx.fillRect(plot.px, plot.py, plot.pw, plot.ph);

  for (let v = 40; v <= 180; v += 20) {
    const gx = mapX(v);
    ctx.save();
    ctx.strokeStyle = v === 100 ? 'rgba(193,39,45,0.55)' : 'rgba(43,43,43,0.12)';
    if (v === 100) ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(gx, plot.py);
    ctx.lineTo(gx, plot.py + plot.ph);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#536073';
    ctx.font = `14px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(v), gx, plot.py + plot.ph + 22);
  }
  for (let r = 1000; r <= rpmMax; r += 1000) {
    const gy = mapY(r);
    ctx.strokeStyle = 'rgba(43,43,43,0.12)';
    ctx.beginPath();
    ctx.moveTo(plot.px, gy);
    ctx.lineTo(plot.px + plot.pw, gy);
    ctx.stroke();
    ctx.fillStyle = '#536073';
    ctx.font = `14px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(r), plot.px - 6, gy + 5);
  }

  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(plot.px, plot.py, plot.pw, plot.ph);

  const cruiseDots: { yPx: number; rpm: number; color: string }[] = [];

  builds.forEach((b, bIdx) => {
    const topGear = b.gears[b.gears.length - 1] ?? 1;
    const rStart = rpmFromSpeed(vMin, topGear, b.fd, b.wheelRadius);
    const rEndRaw = rpmFromSpeed(vMax, topGear, b.fd, b.wheelRadius);
    const vEnd = rEndRaw > b.redline ? speedFromRpm(b.redline, topGear, b.fd, b.wheelRadius) : vMax;
    const rEnd = Math.min(b.redline, rEndRaw);

    const overlapsEarlier = builds
      .slice(0, bIdx)
      .some((prev) => Math.abs(prev.cruiseRpm100 - b.cruiseRpm100) < 8);

    ctx.save();
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 3.5;
    if (overlapsEarlier) ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.moveTo(mapX(vMin), mapY(Math.max(1000, rStart)));
    ctx.lineTo(mapX(vEnd), mapY(rEnd));
    ctx.stroke();

    const r100 = rpmFromSpeed(100, topGear, b.fd, b.wheelRadius);
    const yPx = mapY(r100);
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.arc(mapX(100), yPx, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    cruiseDots.push({ yPx, rpm: Math.round(r100), color: b.color });
  });

  // Deduplicate identical cruise RPM labels at 100 km/h
  const placedY: number[] = [];
  cruiseDots.sort((a, b) => a.rpm - b.rpm);
  for (const d of cruiseDots) {
    if (placedY.some((py) => Math.abs(py - d.yPx) < 16)) continue;
    placedY.push(d.yPx);
    ctx.fillStyle = d.color;
    ctx.font = `bold 14.5px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(String(d.rpm), mapX(100) + 12, d.yPx + 5);
  }
}

export function renderComparePdfPages(ctxData: CompareExportContext): PdfImagePage[] {
  const { builds, baseline, target, detail, ambientC, altitudeM } = ctxData;
  const pages: PdfImagePage[] = [];

  if (detail === 'short') {
    const [canvas, ctx] = createPageCanvas();
    let y = drawPageFrameAndMasthead(ctx, 'СВОДНЫЙ ОТЧЁТ (1 СТР.)', 1, 1, ctxData);
    y = drawComparisonTable(ctx, builds, baseline, y);
    y = drawLeadersStrip(ctx, builds, baseline, y);

    const chartW = (PDF_W - 144 - 24) / 2;
    const chartH = 590;
    renderEngineMetricChart(ctx, builds, 72, y, chartW, chartH, 'whp_bhp');
    renderAccelChart(ctx, builds, 72 + chartW + 24, y, chartW, chartH);
    y += chartH + 24;

    const smartTarget =
      target.id !== baseline.id && !buildComparisonAnalysis(baseline, target).sameConfig
        ? target
        : pickSmartComparisonTarget(builds, baseline, target.id);
    if (builds.length >= 2 && smartTarget.id !== baseline.id) {
      drawFactorGrid(ctx, baseline, smartTarget, y, { compact: false });
    }

    pages.push({
      jpegBytes: dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.94)),
      widthPx: PDF_W,
      heightPx: PDF_H,
    });
    return pages;
  }

  // FULL MODE: 3 Balanced A4 Pages
  // PAGE 1: Matrix Table + KPI Leaders Strip + Structured Hardware Passports
  {
    const [canvas, ctx] = createPageCanvas();
    let y = drawPageFrameAndMasthead(ctx, 'ПОЛНОЕ ТЕХНИЧЕСКОЕ ДОСЬЕ · ТАБЛИЦА И СПЕЦИФИКАЦИИ', 1, 3, ctxData);
    y = drawComparisonTable(ctx, builds, baseline, y);
    y = drawLeadersStrip(ctx, builds, baseline, y);
    y = drawSectionHeading(
      ctx,
      'ПОДРОБНЫЕ ТЕХНИЧЕСКИЕ ПАСПОРТА СБОРОК',
      `сборок: ${builds.length}`,
      y
    );

    const totalW = PDF_W - 144;
    const colsCount = builds.length >= 3 ? 2 : 1;
    const gapX = 18;
    const gapY = 16;
    const cardW = colsCount === 2 ? (totalW - gapX) / 2 : totalW;
    const availH = PDF_H - 112 - y;
    const rowsCount = Math.ceil(builds.length / colsCount);
    const cardH = Math.min(
      520,
      Math.max(250, Math.floor((availH - (rowsCount - 1) * gapY) / Math.max(1, rowsCount)))
    );

    builds.forEach((b, idx) => {
      const c = idx % colsCount;
      const r = Math.floor(idx / colsCount);
      const bx = 72 + c * (cardW + gapX);
      const by = y + r * (cardH + gapY);
      if (by + cardH > PDF_H - 96) return;

      // Card body
      ctx.fillStyle = '#fbf8f1';
      ctx.fillRect(bx, by, cardW, cardH);
      ctx.strokeStyle = '#2b2b2b';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(bx, by, cardW, cardH);

      // Header band
      ctx.fillStyle = '#ede5d4';
      ctx.fillRect(bx, by, cardW, 42);
      ctx.strokeStyle = 'rgba(43,43,43,0.35)';
      ctx.beginPath();
      ctx.moveTo(bx, by + 42);
      ctx.lineTo(bx + cardW, by + 42);
      ctx.stroke();

      // Color bar on left edge
      ctx.fillStyle = b.color;
      ctx.fillRect(bx, by, 8, cardH);

      const model = createEngineModel(b.config.engine, { ambientC, altitudeM });
      const spec = model.spec();
      const headName = HEAD_OPTIONS.find((h) => h.id === b.config.engine.headId)?.short ?? b.config.engine.headId;
      const indLabel = formatInductionLabel(b.config.engine);
      const exhName = EXHAUST_OPTIONS.find((x) => x.id === b.config.engine.exhaust)?.short ?? b.config.engine.exhaust;
      const hwFlags: string[] = [];
      if (b.config.engine.tuning.lightPistons) hwFlags.push('кованые поршни');
      if (b.config.engine.tuning.lightFlywheel) hwFlags.push('лёгк. маховик');
      const hwStr = hwFlags.length > 0 ? `, ${hwFlags.join(', ')}` : '';
      const reqFuelLabel = FUEL_LABELS[fuelFromRon(spec.requiredRon)];
      const issues = checkCompatibility(b.config.engine, spec, b.config.fuel, {
        exhaustLimitRpm: model.exhaustLimitRpm,
        gearboxId: b.gearbox.id,
        gearboxType: b.gearbox.type,
      });

      ctx.textAlign = 'left';
      ctx.fillStyle = '#2b2b2b';
      ctx.font = `bold 16px ${FONT_MONO}`;
      ctx.fillText(
        `${b.label}${b.id === baseline.id ? ' [ЭТАЛОН]' : ''}`,
        bx + 18,
        by + 27
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = b.color;
      ctx.font = `bold 15px ${FONT_MONO}`;
      ctx.fillText(
        `${b.powerHp} л.с. (${b.peakWhp} WHP) · ${b.torqueNm} Н·м`,
        bx + cardW - 14,
        by + 27
      );

      // Quick 4-stat sub-strip inside passport
      const statY = by + 50;
      const statH = 44;
      const statW = (cardW - 32 - 18) / 4;
      const miniStats = [
        ['ОБЪЁМ / СЖ', `${b.dispCc} / ${b.compression.toFixed(2)}:1`],
        ['0–100 / Vmax', `${b.t0100 ?? '—'} с / ${b.maxSpeedKmh}`],
        ['КРЕЙСЕР @100', `${b.cruiseRpm100} об/м`],
        ['РАСХОД 90/Г', `${b.fuel.highway90L100.toFixed(1)} / ${b.fuel.cityL100.toFixed(1)}`],
      ];
      miniStats.forEach(([mk, mv], mi) => {
        const mx = bx + 18 + mi * (statW + 6);
        ctx.fillStyle = '#f4efe6';
        ctx.fillRect(mx, statY, statW, statH);
        ctx.strokeStyle = 'rgba(43,43,43,0.2)';
        ctx.lineWidth = 1;
        ctx.strokeRect(mx, statY, statW, statH);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#6b6353';
        ctx.font = `10.5px ${FONT_MONO}`;
        ctx.fillText(mk, mx + 6, statY + 15);
        ctx.fillStyle = '#2b2b2b';
        ctx.font = `bold 13px ${FONT_MONO}`;
        ctx.fillText(mv, mx + 6, statY + 35);
      });

      const specEntries: [string, string][] = [
        [
          'КШМ',
          `Ø${b.config.engine.bore.toFixed(1)}×${b.config.engine.stroke.toFixed(1)} мм (${b.dispCc} см³), R/S ${spec.rodRatio.toFixed(2)}, СЖ ${b.compression.toFixed(2)}:1, Vp=${spec.pistonSpeedAtRedline.toFixed(1)} м/с${hwStr}`,
        ],
        [
          'ГБЦ / ГРМ',
          `${headName}, вал ${b.config.engine.camDuration}° / подъём ${b.config.engine.camLift.toFixed(1)} мм (${b.config.engine.camPhaseShift >= 0 ? '+' : ''}${b.config.engine.camPhaseShift}°), отсечка ${b.redline} об/мин`,
        ],
        [
          'Питание',
          `${indLabel}, выпуск ${exhName} Ø${b.config.engine.exhaustMm} мм, бензин ${b.fuelLabel} (нужен ${reqFuelLabel})`,
        ],
        [
          'Трансмиссия',
          `${b.gearbox.name} [${b.gears.map((g) => g.toFixed(2)).join(' / ')}], ГП ${b.fd.toFixed(2)}, шина R=${b.wheelRadius.toFixed(3)} м`,
        ],
        [
          'Шасси',
          `масса ${b.massKg} кг, Cx ${b.cd.toFixed(2)}, клиренс ${b.dropDiag.clearanceMm} мм (крест. ${b.dropDiag.ujointDeg}°), ГТЦ ${Math.round(b.brakeDiag.pedalTravelMm)} мм (${b.brakeDiag.failed ? 'ПРОВАЛ!' : 'OK'})`,
        ],
      ];
      if (issues.length > 0) {
        specEntries.push(['Замечания', issues.map((i) => i.text).join('; ')]);
      } else {
        specEntries.push(['Совместимость', 'все узлы согласованы в допустимых пределах.']);
      }

      const dense = cardH < 360;
      const fontSz = colsCount === 2 ? (dense ? 12.5 : 13.5) : 14.5;
      const lineStep = dense ? 18 : 21;
      let ly = statY + statH + 24;
      ctx.textAlign = 'left';

      for (const [k, v] of specEntries) {
        if (ly > by + cardH - 12) break;
        const labelPrefix = `${k}: `;
        ctx.font = `bold ${fontSz}px ${FONT_MONO}`;
        const labelW = ctx.measureText(labelPrefix).width;
        ctx.fillStyle = k === 'Замечания' && issues.length > 0 ? '#9e1b20' : '#2b2b2b';
        ctx.fillText(labelPrefix, bx + 18, ly);

        ctx.font = `${fontSz}px ${FONT_MONO}`;
        ctx.fillStyle = '#3b352c';
        const wrapped = wrapLines(ctx, v, cardW - 34 - labelW);
        if (wrapped.length > 0) {
          ctx.fillText(wrapped[0], bx + 18 + labelW, ly);
          ly += lineStep;
          for (let wi = 1; wi < wrapped.length; wi += 1) {
            if (ly > by + cardH - 12) break;
            ctx.fillText(wrapped[wi], bx + 18 + 14, ly);
            ly += lineStep;
          }
        } else {
          ly += lineStep;
        }
        ly += dense ? 3 : 6;
      }
    });

    pages.push({
      jpegBytes: dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.94)),
      widthPx: PDF_W,
      heightPx: PDF_H,
    });
  }

  // PAGE 2: Complete 2x2 High-Res Chart Suite filling A4 cleanly
  {
    const [canvas, ctx] = createPageCanvas();
    let y = drawPageFrameAndMasthead(ctx, 'ПОЛНЫЙ КОМПЛЕКТ ГРАФИКОВ ВСХ, РАЗГОНА И КРЕЙСЕРА', 2, 3, ctxData);
    const chartW = (PDF_W - 144 - 24) / 2;
    const availChartH = PDF_H - 110 - y;
    const chartH = Math.floor((availChartH - 26) / 2);

    renderEngineMetricChart(ctx, builds, 72, y, chartW, chartH, 'torque');
    renderEngineMetricChart(ctx, builds, 72 + chartW + 24, y, chartW, chartH, 'whp_bhp');
    y += chartH + 26;
    renderAccelChart(ctx, builds, 72, y, chartW, chartH);
    renderCruiseChart(ctx, builds, 72 + chartW + 24, y, chartW, chartH);

    pages.push({
      jpegBytes: dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.94)),
      widthPx: PDF_W,
      heightPx: PDF_H,
    });
  }

  // PAGE 3: Smart Distinct Factor Analyses + Gear Breakdown + RPM Table
  {
    const [canvas, ctx] = createPageCanvas();
    let y = drawPageFrameAndMasthead(ctx, 'АНАЛИЗ ВЛИЯНИЯ, ПЕРЕДАЧИ И ТАБЛИЦА ВСХ ПО ОБОРОТАМ', 3, 3, ctxData);

    const { targets: analysisTargets, identicalLabels } = pickDistinctComparisonTargets(
      builds,
      baseline,
      target,
      2
    );

    if (analysisTargets.length > 0) {
      y = drawSectionHeading(
        ctx,
        'ДЕТАЛЬНЫЙ РАЗБОР ВЛИЯНИЯ ДОРАБОТОК (ОТ ЭТАЛОНА)',
        identicalLabels.length > 0
          ? `идентичны эталону по железу: ${identicalLabels.join(', ')}`
          : `${analysisTargets.length} ${analysisTargets.length === 1 ? 'сравнение' : 'сравнения'}`,
        y
      );
      const compact = analysisTargets.length >= 2;
      for (const cmpTarget of analysisTargets) {
        y = drawFactorGrid(ctx, baseline, cmpTarget, y, {
          titlePrefix: 'РАЗБОР ПАРЫ',
          compact,
        });
      }
      y += 6;
    }

    // Gear Redline Speed Table
    y = drawSectionHeading(ctx, 'СКОРОСТИ ПО ПЕРЕДАЧАМ НА ОТСЕЧКЕ (КМ/Ч)', 'сравнение рядов КПП и ГП', y);

    const totalW = PDF_W - 144;
    const rowH = 38;
    ctx.fillStyle = '#ede5d4';
    ctx.fillRect(72, y, totalW, rowH);
    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(72, y, totalW, rowH);

    const gCols = ['Сборка', '1-я', '2-я', '3-я', '4-я', '5-я', 'Крейсер @100'];
    const gW = [380, 150, 150, 150, 150, 150, totalW - 380 - 750];
    ctx.font = `bold 14.5px ${FONT_MONO}`;
    let gx = 72;
    gCols.forEach((t, i) => {
      ctx.fillStyle = '#2b2b2b';
      ctx.textAlign = 'left';
      ctx.fillText(t, gx + 10, y + 24);
      gx += gW[i];
    });
    y += rowH;

    const minCruiseRpm = Math.min(...builds.map((b) => b.cruiseRpm100));
    builds.forEach((b, idx) => {
      ctx.fillStyle = idx % 2 === 0 ? '#fbf8f1' : '#fffdf8';
      ctx.fillRect(72, y, totalW, rowH);
      ctx.strokeStyle = 'rgba(43,43,43,0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(72, y, totalW, rowH);
      ctx.fillStyle = b.color;
      ctx.fillRect(82, y + 12, 14, 14);
      ctx.fillStyle = '#2b2b2b';
      ctx.font = `bold 14px ${FONT_MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(b.label.slice(0, 26), 104, y + 24);

      ctx.font = `14px ${FONT_MONO}`;
      let cx = 72 + gW[0];
      for (let g = 0; g < 5; g += 1) {
        const sp = b.gears[g] != null
          ? `${Math.round(speedFromRpm(b.redline, b.gears[g], b.fd, b.wheelRadius))} км/ч`
          : '—';
        ctx.fillStyle = b.gears[g] != null ? '#2b2b2b' : '#9b917c';
        ctx.fillText(sp, cx + 10, y + 24);
        cx += gW[g + 1];
      }
      ctx.font = `${b.cruiseRpm100 === minCruiseRpm ? 'bold ' : ''}14px ${FONT_MONO}`;
      ctx.fillStyle = b.cruiseRpm100 === minCruiseRpm ? '#266b38' : '#2b2b2b';
      ctx.fillText(`${b.cruiseRpm100} об/м`, cx + 10, y + 24);
      y += rowH;
    });

    y += 22;
    // RPM-by-RPM WOT Table
    const maxRpm = Math.max(6000, ...builds.map((b) => b.redline));
    const rpmCols = builds.slice(0, 5);
    y = drawSectionHeading(
      ctx,
      'ТАБЛИЦА ВСХ ПО ОБОРОТАМ (МОМЕНТ Н·М / МАХОВИК Л.С. / КОЛЁСА WHP)',
      builds.length > 5 ? `показаны первые 5 из ${builds.length}` : 'шаг 500 об/мин',
      y
    );

    const rpmW0 = 130;
    const rpmColW = (totalW - rpmW0) / Math.max(1, rpmCols.length);

    ctx.fillStyle = '#ede5d4';
    ctx.fillRect(72, y, totalW, rowH);
    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(72, y, totalW, rowH);
    ctx.fillStyle = '#2b2b2b';
    ctx.font = `bold 14px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('об/мин', 82, y + 24);
    rpmCols.forEach((b, i) => {
      ctx.fillStyle = b.color;
      ctx.fillRect(72 + rpmW0 + i * rpmColW + 6, y + 12, 12, 12);
      ctx.fillStyle = '#2b2b2b';
      ctx.fillText(b.label.split(' (')[0].slice(0, 18), 72 + rpmW0 + i * rpmColW + 24, y + 24);
    });
    y += rowH;

    const rpmRowsCount = Math.floor((maxRpm - 1500) / 500) + 1;
    const availRpmH = PDF_H - 108 - y;
    const rpmRowH = Math.min(40, Math.max(28, Math.floor(availRpmH / Math.max(1, rpmRowsCount))));

    for (let r = 1500; r <= maxRpm; r += 500) {
      if (y + rpmRowH > PDF_H - 96) break;
      ctx.fillStyle = ((r / 500) % 2 === 0) ? '#fbf8f1' : '#fffdf8';
      ctx.fillRect(72, y, totalW, rpmRowH);
      ctx.strokeStyle = 'rgba(43,43,43,0.2)';
      ctx.lineWidth = 1;
      ctx.strokeRect(72, y, totalW, rpmRowH);
      ctx.fillStyle = '#2b2b2b';
      ctx.font = `bold 13.5px ${FONT_MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(`${r}`, 82, y + Math.round(rpmRowH * 0.65));
      ctx.font = `13.5px ${FONT_MONO}`;
      rpmCols.forEach((b, i) => {
        const ptIdx = b.vsh.findIndex((p) => Math.abs(p.rpm - r) <= 50);
        const text =
          ptIdx >= 0
            ? `${Math.round(b.vsh[ptIdx].torque)} Н·м / ${Math.round(b.vsh[ptIdx].powerHp)} / ${Math.round(b.whpCurve[ptIdx]?.whp ?? b.vsh[ptIdx].powerHp * 0.86)}`
            : '—';
        ctx.fillStyle = ptIdx >= 0 ? '#2b2b2b' : '#9b917c';
        ctx.fillText(text, 72 + rpmW0 + i * rpmColW + 10, y + Math.round(rpmRowH * 0.65));
      });
      y += rpmRowH;
    }

    pages.push({
      jpegBytes: dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.94)),
      widthPx: PDF_W,
      heightPx: PDF_H,
    });
  }

  return pages;
}

export function exportComparePdf(ctxData: CompareExportContext): void {
  const pages = renderComparePdfPages(ctxData);
  const pdfBytes = buildPdfFromJpegs(pages);
  const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `izh2125-compare-${ctxData.detail}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function exportCompareTextFile(
  textContent: string,
  detail: CompareExportContext['detail']
): void {
  const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `izh2125-compare-${detail}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
