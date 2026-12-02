import test from 'node:test';
import assert from 'node:assert/strict';
import { PART_STYLE_OPTIONS } from '../sim/catalog';
import { computeFrontFasciaLayout, FRONT_BAY_HALF_WIDTH } from './frontFasciaLayout';

test('1973 chrome series preserves baseline flags untouched', () => {
  const layout = computeFrontFasciaLayout({ grille: 'izh-ref', head: 'izh-ref' });
  assert.equal(layout.isStock1973, true);
  assert.equal(layout.showNativeGrille, true);
  assert.equal(layout.showNativeSpectacles, true);
  assert.equal(layout.showCenterGrilleBar, true);
  assert.equal(layout.showCornerLamps, true);
  assert.equal(layout.showBumperSignals, false);
  assert.equal(layout.showAzlkBumper, false);
  assert.equal(layout.showBumperOverriders, true);
  assert.equal(layout.cornerAmberTop, false);
});

test('1982 IZH-21251 uses 45% black vertical grille, round optics, amber-top corners, and no chrome bar', () => {
  const layout = computeFrontFasciaLayout({ grille: 'black', head: 'round-82' });
  assert.equal(layout.isStock1973, false);
  assert.equal(layout.showCenterGrilleBar, false);
  assert.equal(layout.showIzhBadge, true);
  assert.equal(layout.showAzlkBadge, false);
  assert.equal(layout.showNativeSpectacles, false);
  assert.equal(layout.showBlindBackFull, true);
  assert.equal(layout.showCornerLamps, true);
  assert.equal(layout.showAzlkBumper, false);
  assert.equal(layout.showBumperOverriders, true);
  assert.equal(layout.cornerAmberTop, true);
  assert.ok(Math.abs(layout.zGrilleHalf / FRONT_BAY_HALF_WIDTH - 0.448) < 0.02);
});

test('Export AZLK and Rally AZLK hide bumper overriders and enable continuous black bumper strip', () => {
  const exportPair = computeFrontFasciaLayout({ grille: 'azlk', head: 'izh-ref' });
  assert.equal(exportPair.showAzlkBumper, true);
  assert.equal(exportPair.showBumperOverriders, false);
  assert.equal(exportPair.showCornerLamps, true);

  const layout = computeFrontFasciaLayout({ grille: 'azlk', head: 'azlk-rally' });
  assert.equal(layout.isStock1973, false);
  assert.equal(layout.showCornerLamps, false);
  assert.equal(layout.showBumperSignals, true);
  assert.equal(layout.showAzlkBumper, true);
  assert.equal(layout.showBumperOverriders, false);
  assert.equal(layout.showAzlkBadge, true);
  assert.equal(layout.showIzhBadge, false);
  assert.ok(layout.opticCenterZ + layout.opticHalfWidth >= 0.718);
  assert.ok(layout.opticCenterZ - layout.opticHalfWidth <= layout.zGrilleHalf);
});

test('All grille x headlamp style pairings seal 100% of bay half-width with zero gaps', () => {
  for (const g of PART_STYLE_OPTIONS.grille) {
    for (const h of PART_STYLE_OPTIONS.head) {
      const layout = computeFrontFasciaLayout({ grille: g.id, head: h.id });
      assert.equal(layout.showAzlkBumper, !layout.showBumperOverriders);
      if (layout.showNativeSpectacles) {
        assert.ok(layout.showBlindBackCenter);
        continue;
      }
      assert.equal(layout.showBlindBackFull, true, `Expected blind backing for ${g.id} + ${h.id}`);
      const opticInner = layout.opticCenterZ - layout.opticHalfWidth;
      const opticOuter = layout.opticCenterZ + layout.opticHalfWidth;
      assert.ok(
        opticOuter >= layout.zHeadOuter - 0.001,
        `Outer gap for ${g.id} + ${h.id}: opticOuter=${opticOuter} < zHeadOuter=${layout.zHeadOuter}`
      );
      if (layout.transitionEndZ - layout.transitionStartZ <= 0.004) {
        assert.ok(
          opticInner <= layout.zGrilleHalf + 0.002,
          `Inner gap for ${g.id} + ${h.id}: opticInner=${opticInner} > zGrilleHalf=${layout.zGrilleHalf}`
        );
      } else {
        assert.ok(layout.transitionStartZ <= layout.zGrilleHalf);
        assert.ok(layout.transitionEndZ >= opticInner);
      }
    }
  }
});
