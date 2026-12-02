import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_VEHICLE_CONFIG, SHOWROOM_PRESETS } from './catalog';
import { buildDerivedAnalysisFromConfig } from './compareAnalysis';
import { buildCompareTextReport } from './compareExport';
import { createEngineModel } from './engineModel';
import { buildPdfFromJpegs } from './pdfBuilder';
import type { VehicleConfig } from './types';

function makeDerived(showroomId: 'early1973' | 'stock1982' | 'gfunk' | 'rally20', label: string, id: number) {
  const preset = SHOWROOM_PRESETS.find((p) => p.id === showroomId)!;
  const cfg: VehicleConfig = {
    ...DEFAULT_VEHICLE_CONFIG,
    ...preset.cfg,
    engine: {
      ...DEFAULT_VEHICLE_CONFIG.engine,
      ...(preset.cfg.engine ?? {}),
    },
    showroomId: preset.id,
  };
  const model = createEngineModel(cfg.engine, { ambientC: 20, altitudeM: 120 });
  return buildDerivedAnalysisFromConfig(cfg, {
    id,
    label,
    color: id === 1 ? '#1d5c8f' : '#266b38',
    ambientC: 20,
    altitudeM: 120,
    model,
  });
}

test('buildPdfFromJpegs rejects zero pages', () => {
  assert.throws(() => buildPdfFromJpegs([]), /zero pages/i);
});

test('buildPdfFromJpegs creates valid PDF 1.4 binary with exact xref offsets', () => {
  const fakeJpeg1 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
  const fakeJpeg2 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x01, 0xff, 0xd9]);

  const pdfBytes = buildPdfFromJpegs([
    { jpegBytes: fakeJpeg1, widthPx: 1654, heightPx: 2339 },
    { jpegBytes: fakeJpeg2, widthPx: 1654, heightPx: 2339 },
  ]);

  const text = Buffer.from(pdfBytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n'), 'Must start with %PDF-1.4 header');
  assert.ok(text.endsWith('%%EOF\n'), 'Must terminate with %%EOF');
  assert.ok(text.includes('/Count 2'), 'Must declare 2 pages in Pages dictionary');
  assert.ok(text.includes('/Filter /DCTDecode'), 'Must embed JPEG with /DCTDecode');
  assert.ok(text.includes('/MediaBox [0 0 595.28 841.89]'), 'Must use A4 MediaBox points');

  // Verify every object offset in the xref table points cleanly to "<id> 0 obj\n"
  const xrefMatch = text.match(/xref\n0 (\d+)\n([\s\S]*?)trailer\n/);
  assert.ok(xrefMatch, 'Must contain xref table');
  const totalEntries = Number(xrefMatch[1]);
  assert.equal(totalEntries, 2 + 2 * 3 + 1); // 0 + Catalog + Pages + 2 * (Page+Img+Content) = 9
  const lines = xrefMatch[2].trim().split('\n');
  assert.equal(lines.length, totalEntries);
  assert.equal(lines[0].trim(), '0000000000 65535 f');

  for (let id = 1; id < totalEntries; id += 1) {
    const [offsetStr, gen, flag] = lines[id].trim().split(/\s+/);
    assert.equal(gen, '00000');
    assert.equal(flag, 'n');
    const offset = Number(offsetStr);
    const slice = Buffer.from(pdfBytes.slice(offset, offset + 16)).toString('latin1');
    assert.ok(
      slice.startsWith(`${id} 0 obj\n`),
      `Object ${id} offset ${offset} did not point to "${id} 0 obj\\n", got "${slice}"`
    );
  }
});

test('buildCompareTextReport short mode produces concise summary without deep tables', () => {
  const stock = makeDerived('stock1982', 'Сток 1982', 1);
  const gfunk = makeDerived('gfunk', 'G-Funk 1.7', 2);

  const shortTxt = buildCompareTextReport({
    builds: [stock, gfunk],
    baseline: stock,
    target: gfunk,
    detail: 'short',
    ambientC: 20,
    altitudeM: 120,
    timestampIso: '2026-12-01T12:00:00.000Z',
  });

  assert.ok(shortTxt.includes('СВОДКА СРАВНЕНИЯ СБОРОК'));
  assert.ok(shortTxt.includes('1. СВОДНАЯ МАТРИЦА ПОКАЗАТЕЛЕЙ'));
  assert.ok(shortTxt.includes('2. АНАЛИЗ ВЛИЯНИЯ ДОРАБОТОК'));
  assert.ok(shortTxt.includes('* Сток 1982'));
  assert.ok(shortTxt.includes('Δ к эталону:'));
  assert.ok(!shortTxt.includes('3. ПОДРОБНЫЕ ТЕХНИЧЕСКИЕ ПАСПОРТА СБОРОК'));
  assert.ok(!shortTxt.includes('5. ТАБЛИЦА ВСХ ПО ОБОРОТАМ'));
});

test('buildCompareTextReport full mode includes all 5 engineering sections', () => {
  const stock = makeDerived('stock1982', 'Сток 1982', 1);
  const rally = makeDerived('rally20', 'Ралли 2.0', 2);

  const fullTxt = buildCompareTextReport({
    builds: [stock, rally],
    baseline: stock,
    target: rally,
    detail: 'full',
    ambientC: 20,
    altitudeM: 120,
    timestampIso: '2026-12-01T12:00:00.000Z',
  });

  assert.ok(fullTxt.includes('ПОЛНЫЙ ТЕХНИЧЕСКИЙ ОТЧЁТ СРАВНЕНИЯ'));
  assert.ok(fullTxt.includes('1. СВОДНАЯ МАТРИЦА ПОКАЗАТЕЛЕЙ'));
  assert.ok(fullTxt.includes('2. АНАЛИЗ ВЛИЯНИЯ ДОРАБОТОК'));
  assert.ok(fullTxt.includes('3. ПОДРОБНЫЕ ТЕХНИЧЕСКИЕ ПАСПОРТА СБОРОК'));
  assert.ok(fullTxt.includes('4. РАСКЛАДКА СКОРОСТЕЙ ПО ПЕРЕДАЧАМ НА ОТСЕЧКЕ'));
  assert.ok(fullTxt.includes('5. ТАБЛИЦА ВСХ ПО ОБОРОТАМ'));
  assert.ok(fullTxt.includes('### Сток 1982 [ЭТАЛОН]'));
  assert.ok(fullTxt.includes('Ø82.0 × 70.0 мм (1479 см³)'));
  assert.ok(fullTxt.includes('2000'));
  assert.ok(fullTxt.includes('5500'));
});

test('buildCompareTextReport uses standard pump octane, 0.286 m radius for 175/70 R14, and smart target selection', () => {
  const early = makeDerived('early1973', 'Хром 1973', 1);
  const stock = makeDerived('stock1982', 'Сток 1982', 2);
  const gfunk = makeDerived('gfunk', 'G-Funk 1.7', 3);

  const shortTxt = buildCompareTextReport({
    builds: [early, stock, gfunk],
    baseline: early,
    target: stock, // caller passes identical trim; smart selector should promote gfunk
    detail: 'short',
    ambientC: 20,
    altitudeM: 120,
    timestampIso: '2026-12-01T12:00:00.000Z',
  });

  const fullTxt = buildCompareTextReport({
    builds: [early, stock, gfunk],
    baseline: early,
    target: stock,
    detail: 'full',
    ambientC: 20,
    altitudeM: 120,
    timestampIso: '2026-12-01T12:00:00.000Z',
  });

  assert.ok(!fullTxt.includes('АИ-89'), 'Must never display non-existent АИ-89 octane rating');
  assert.ok(fullTxt.includes('треб. АИ-92'), 'Must round 8.75 CR stock requirement up to pump standard АИ-92');
  assert.ok(fullTxt.includes('R=0.286 м'), 'Must report 0.286 m dynamic rolling radius for 175/70 R14');
  assert.ok(
    shortTxt.includes('[ Хром 1973  →  G-Funk 1.7 ]'),
    'Short report must auto-pick non-identical G-Funk target over identical Stock 1982'
  );
  assert.ok(
    !shortTxt.includes('[ Хром 1973  →  Сток 1982 ]'),
    'Short report must skip identical Stock 1982 when G-Funk is available'
  );
});

test('buildCompareTextReport handles single build gracefully', () => {
  const stock = makeDerived('stock1982', 'Текущая (stock1982)', -1);
  const txt = buildCompareTextReport({
    builds: [stock],
    baseline: stock,
    target: stock,
    detail: 'full',
    ambientC: 20,
    altitudeM: 120,
    timestampIso: '2026-12-01T12:00:00.000Z',
  });

  assert.ok(txt.includes('Сборок: 1'));
  assert.ok(txt.includes('1. СВОДНАЯ МАТРИЦА ПОКАЗАТЕЛЕЙ'));
  assert.ok(!txt.includes('2. АНАЛИЗ ВЛИЯНИЯ ДОРАБОТОК'));
  assert.ok(txt.includes('3. ПОДРОБНЫЕ ТЕХНИЧЕСКИЕ ПАСПОРТА СБОРОК'));
});

test('buildCompareTextReport renders 2x horizontal Weber/Dellorto and bottom-end hardware flags in passports', () => {
  const stock = makeDerived('stock1982', 'Сток 1982', 1);
  const preset = SHOWROOM_PRESETS.find((p) => p.id === 'stock1982')!;
  const weberCfg: VehicleConfig = {
    ...DEFAULT_VEHICLE_CONFIG,
    ...preset.cfg,
    engine: {
      ...DEFAULT_VEHICLE_CONFIG.engine,
      ...(preset.cfg.engine ?? {}),
      induction: 'carb',
      tuning: {
        ...DEFAULT_VEHICLE_CONFIG.engine.tuning,
        twinCarb: true,
        lightPistons: true,
        lightFlywheel: true,
      },
    },
  };
  const weber = buildDerivedAnalysisFromConfig(weberCfg, {
    id: 2,
    label: 'Спорт-Вебер',
    color: '#1d5c8f',
    ambientC: 20,
    altitudeM: 120,
  });

  const fullTxt = buildCompareTextReport({
    builds: [stock, weber],
    baseline: stock,
    target: weber,
    detail: 'full',
    ambientC: 20,
    altitudeM: 120,
    timestampIso: '2026-12-01T12:00:00.000Z',
  });

  assert.ok(fullTxt.includes('2× горизонтальные Weber/Dellorto'));
  assert.ok(fullTxt.includes('кованые поршни'));
  assert.ok(fullTxt.includes('лёгкий маховик'));
});

