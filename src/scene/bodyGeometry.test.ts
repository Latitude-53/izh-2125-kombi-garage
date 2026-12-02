import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { computeUVTangentsSafe, unifyAutomotiveNormals } from './bodyGeometry';

function makeQuadPanel(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  invertWinding = false
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array([
    x0, 0, z0,
    x1, 0, z1,
    x1, 1, z1,
    x0, 1, z0,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const idx = invertWinding ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

test('unifyAutomotiveNormals blends seam normals across separate panels even with opposite winding', () => {
  // Left panel curves from z=0 to z=0.2; right panel starts at x=1 (with a 2mm seam gap) and curves back to z=0
  const panelA = makeQuadPanel(0, 1.0, 0, 0.2, false);
  const panelB = makeQuadPanel(1.002, 2.0, 0.2, 0, true); // inverted winding!

  const [outA, outB] = unifyAutomotiveNormals([panelA, panelB], { radius: 0.015, cosThreshold: 0.6 });

  const posA = outA.attributes.position as THREE.BufferAttribute;
  const normA = outA.attributes.normal as THREE.BufferAttribute;
  const posB = outB.attributes.position as THREE.BufferAttribute;
  const normB = outB.attributes.normal as THREE.BufferAttribute;

  // Find seam vertices at x=1.0 on panelA and x=1.002 on panelB
  let nAx = 0;
  let nAz = 0;
  for (let i = 0; i < posA.count; i += 1) {
    if (Math.abs(posA.getX(i) - 1.0) < 1e-4) {
      nAx = normA.getX(i);
      nAz = normA.getZ(i);
      break;
    }
  }
  let nBx = 0;
  let nBz = 0;
  for (let i = 0; i < posB.count; i += 1) {
    if (Math.abs(posB.getX(i) - 1.002) < 1e-4) {
      nBx = normB.getX(i);
      nBz = normB.getZ(i);
      break;
    }
  }

  // After unification, seam normal tilt drops sharply toward vertical apex and matches identically across the seam
  assert.ok(Math.abs(nAx) < 0.08, `Expected welded panelA X-normal < 0.08, got ${nAx}`);
  assert.ok(Math.abs(nBx) < 0.08, `Expected welded panelB X-normal < 0.08, got ${nBx}`);
  assert.ok(Math.abs(nAx + nBx) < 0.01, `Expected matching seam normal across panels: ${nAx} vs ${-nBx}`);
  assert.ok(Math.abs(nAz + nBz) < 0.01, `Expected matching seam Z normal across panels: ${nAz} vs ${-nBz}`);
  assert.ok(Math.abs(Math.abs(nAz) - 1) < 0.01, `Expected unit Z normal on panelA, got ${nAz}`);
});

test('unifyAutomotiveNormals preserves sharp 90-degree automotive character creases', () => {
  const flatTop = new THREE.BufferGeometry();
  flatTop.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([0, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1]), 3)
  );
  flatTop.setIndex([0, 2, 1, 0, 3, 2]);

  const verticalSide = makeQuadPanel(0, 1, 1, 1, false);
  const [outTop, outSide] = unifyAutomotiveNormals([flatTop, verticalSide], { radius: 0.02, cosThreshold: 0.65 });

  const normTop = outTop.attributes.normal as THREE.BufferAttribute;
  const normSide = outSide.attributes.normal as THREE.BufferAttribute;
  assert.ok(Math.abs(normTop.getY(0)) > 0.99);
  assert.ok(Math.abs(normSide.getZ(0)) > 0.99);
});

test('computeUVTangentsSafe populates tangent attribute on indexed UV geometry', () => {
  const quad = makeQuadPanel(0, 1, 0, 0, false);
  quad.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  computeUVTangentsSafe(quad);
  assert.ok(quad.attributes.tangent, 'Expected tangent attribute to be computed');
});
