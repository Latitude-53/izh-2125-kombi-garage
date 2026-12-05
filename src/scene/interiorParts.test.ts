import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  partitionInterior0Indices,
  partitionInterior1Indices,
  partitionInterior8Indices,
  weldCoincidentVertices,
} from './interiorParts';

function makeBoxTris(
  verts: number[],
  indices: number[],
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  repeat = 1
) {
  for (let r = 0; r < repeat; r += 1) {
    const base = verts.length / 3;
    verts.push(
      x0, y0, z0,
      x1, y0, z0,
      x1, y1, z0,
      x0, y1, z0,
      x0, y0, z1,
      x1, y0, z1,
      x1, y1, z1,
      x0, y1, z1
    );
    indices.push(
      base, base + 1, base + 2,
      base, base + 2, base + 3,
      base + 4, base + 5, base + 6,
      base + 4, base + 6, base + 7
    );
  }
}

test('partitionInterior8Indices assigns full front/rear seats cleanly, excludes shifter stalk, and keeps mirror dark trim', () => {
  const verts: number[] = [];
  const idx: number[] = [];

  // Front seat spanning x=[-0.64..0.16], y=[0.34..1.07] with >100 connected tris
  const baseSeat = verts.length / 3;
  for (let i = 0; i < 60; i += 1) {
    const t = i / 59;
    const x = -0.64 + t * 0.8;
    const y = i < 30 ? 0.34 : 1.07;
    verts.push(x, y, 0.12, x + 0.01, y, 0.56);
  }
  for (let i = 0; i < 58; i += 1) {
    const a = baseSeat + i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  // Floor carpet under seat
  makeBoxTris(verts, idx, -0.20, 0.40, 0.358, 0.36, 0.10, 0.58);
  // Sun visor
  makeBoxTris(verts, idx, -0.56, -0.42, 1.25, 1.39, 0.15, 0.49);
  // Mirror housing
  makeBoxTris(verts, idx, -0.60, -0.54, 1.27, 1.40, -0.08, 0.08);
  // Shifter boot (kept) and shifter knob (omitted)
  makeBoxTris(verts, idx, -0.71, -0.63, 0.50, 0.57, -0.03, 0.04);
  makeBoxTris(verts, idx, -0.61, -0.55, 0.72, 0.79, 0.01, 0.04);

  const out = partitionInterior8Indices(new Float32Array(verts), new Uint16Array(idx));

  // Entire front seat must be in `seat`, zero triangles in `cabin`
  assert.equal(out.seat.length, 58 * 2 * 3);
  // Crooked native sun visors are omitted cleanly
  assert.equal(out.headliner.length, 0);
  assert.equal(out.trim.length, 12);
  // Floor carpet (12) + shifter boot (12) = 24; knob omitted!
  assert.equal(out.cabin.length, 24);
});

test('partitionInterior8Indices cleanly partitions real izh2125Mesh Interior[8] & Interior[1] data', () => {
  const mesh = JSON.parse(fs.readFileSync('src/scene/izh2125Mesh.json', 'utf8'));
  const interior = mesh.parts.find((p: { name: string }) => p.name === 'Interior');
  assert.ok(interior);

  const rawBuf = Buffer.from(interior.pos, 'base64');
  const rawPos = new Int16Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength / 2);
  const pos = new Float32Array(rawPos.length);
  for (let i = 0; i < rawPos.length; i += 3) {
    pos[i] = (rawPos[i] - 2102.5) / 1000;
    pos[i + 1] = rawPos[i + 1] / 1000;
    pos[i + 2] = -rawPos[i + 2] / 1000;
  }

  const g8Buf = Buffer.from(interior.g[8].i, 'base64');
  const g8Idx = new Uint16Array(g8Buf.buffer, g8Buf.byteOffset, g8Buf.byteLength / 2);
  const p8 = partitionInterior8Indices(pos, g8Idx);

  // Front buckets = 415 + 415 = 830 seat tris (rear bench replaced by articulated folding seat)
  assert.equal(p8.seat.length / 3, 830);
  // Crooked native sun visors omitted (replaced by flush folded roof visors)
  assert.equal(p8.headliner.length, 0);
  // Native rearview mirror housing = 198 tris (dark trim, not beige headliner)
  assert.equal(p8.trim.length / 3, 198);
  // All static rear bench sub-parts and sedan y=0.79 trunk shelf omitted (744 cabin tris remain)
  assert.equal(p8.cabin.length / 3, 744);

  const g0Buf = Buffer.from(interior.g[0].i, 'base64');
  const g0Idx = new Uint16Array(g0Buf.buffer, g0Buf.byteOffset, g0Buf.byteLength / 2);
  const p0 = partitionInterior0Indices(pos, g0Idx);
  assert.equal(p0.omittedTris, 32);
  assert.equal(p0.cabin.length / 3, 160);

  const g1Buf = Buffer.from(interior.g[1].i, 'base64');
  const g1Idx = new Uint16Array(g1Buf.buffer, g1Buf.byteOffset, g1Buf.byteLength / 2);
  const p1 = partitionInterior1Indices(pos, g1Idx);

  // Native steering wheel components (66 + 160 + 448 + 10 = 684 tris) omitted, column + stalks kept
  assert.equal(p1.omittedTris, 684);
  assert.equal(p1.cabin.length / 3, g1Idx.length / 3 - 684);
});

test('weldCoincidentVertices welds all 25 duplicated seam vertices on windscreen_hi_ok.003', () => {
  const mesh = JSON.parse(fs.readFileSync('src/scene/izh2125Mesh.json', 'utf8'));
  const ws = mesh.parts.find((p: { name: string }) => p.name === 'windscreen_hi_ok.003');
  assert.ok(ws);

  const rawBuf = Buffer.from(ws.pos, 'base64');
  const rawPos = new Int16Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength / 2);
  const pos = new Float32Array(rawPos.length);
  for (let i = 0; i < rawPos.length; i += 3) {
    pos[i] = (rawPos[i] - 2102.5) / 1000;
    pos[i + 1] = rawPos[i + 1] / 1000;
    pos[i + 2] = -rawPos[i + 2] / 1000;
  }

  const g0Buf = Buffer.from(ws.g[0].i, 'base64');
  const g1Buf = Buffer.from(ws.g[1].i, 'base64');
  const i0 = new Uint16Array(g0Buf.buffer, g0Buf.byteOffset, g0Buf.byteLength / 2);
  const i1 = new Uint16Array(g1Buf.buffer, g1Buf.byteOffset, g1Buf.byteLength / 2);
  const merged = new Uint16Array(i0.length + i1.length);
  merged.set(i0, 0);
  merged.set(i1, i0.length);

  const { weldedIndices, uniqueVertices } = weldCoincidentVertices(pos, merged);
  assert.equal(uniqueVertices, 73);
  assert.equal(weldedIndices.length, merged.length);

  // Every spatial edge across g0 and g1 must now share exact vertex IDs
  const e0 = new Set<string>();
  for (let k = 0; k < i0.length; k += 3) {
    const tri = [weldedIndices[k], weldedIndices[k + 1], weldedIndices[k + 2]];
    for (let e = 0; e < 3; e += 1) {
      const a = tri[e];
      const b = tri[(e + 1) % 3];
      e0.add(`${Math.min(a, b)}:${Math.max(a, b)}`);
    }
  }
  let sharedEdges = 0;
  for (let k = i0.length; k < weldedIndices.length; k += 3) {
    const tri = [weldedIndices[k], weldedIndices[k + 1], weldedIndices[k + 2]];
    for (let e = 0; e < 3; e += 1) {
      const a = tri[e];
      const b = tri[(e + 1) % 3];
      if (e0.has(`${Math.min(a, b)}:${Math.max(a, b)}`)) sharedEdges += 1;
    }
  }
  assert.equal(sharedEdges, 24);
});

