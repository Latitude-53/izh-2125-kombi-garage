export type Interior8Class = 'seat' | 'headliner' | 'trim' | 'cabin' | 'omit';
export type Interior1Class = 'cabin' | 'omit';

interface ComponentGroup {
  triStarts: number[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function extractConnectedComponents(pos: Float32Array, srcIdx: Uint16Array): ComponentGroup[] {
  const nTri = Math.floor(srcIdx.length / 3);
  const vertToTris = new Map<string, number[]>();
  const triKeys: [string, string, string][] = new Array(nTri);

  const keyAt = (v: number) =>
    `${Math.round(pos[v * 3] * 1000)},${Math.round(pos[v * 3 + 1] * 1000)},${Math.round(pos[v * 3 + 2] * 1000)}`;

  for (let t = 0; t < nTri; t += 1) {
    const ka = keyAt(srcIdx[t * 3]);
    const kb = keyAt(srcIdx[t * 3 + 1]);
    const kc = keyAt(srcIdx[t * 3 + 2]);
    triKeys[t] = [ka, kb, kc];
    for (const k of [ka, kb, kc]) {
      let list = vertToTris.get(k);
      if (!list) {
        list = [];
        vertToTris.set(k, list);
      }
      list.push(t);
    }
  }

  const visited = new Uint8Array(nTri);
  const components: ComponentGroup[] = [];

  for (let t = 0; t < nTri; t += 1) {
    if (visited[t]) continue;
    visited[t] = 1;
    const queue = [t];
    const triStarts: number[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    while (queue.length > 0) {
      const cur = queue.pop()!;
      triStarts.push(cur);
      for (let k = 0; k < 3; k += 1) {
        const v = srcIdx[cur * 3 + k];
        const x = pos[v * 3];
        const y = pos[v * 3 + 1];
        const z = pos[v * 3 + 2];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      for (const vk of triKeys[cur]) {
        const nbs = vertToTris.get(vk);
        if (!nbs) continue;
        for (let i = 0; i < nbs.length; i += 1) {
          const nb = nbs[i];
          if (!visited[nb]) {
            visited[nb] = 1;
            queue.push(nb);
          }
        }
      }
    }

    components.push({ triStarts, minX, maxX, minY, maxY, minZ, maxZ });
  }

  return components;
}

/**
 * Classifies Interior[8] by connected component so seat cushions & backrests never suffer
 * centroid-slicing sawtooth artifacts, rearview mirror housing stays dark charcoal trim
 * (not headliner beige), sun visors stay headliner, and the duplicate native shifter stalk/knob
 * are omitted while keeping the native rubber gaiter & tunnel bezel.
 */
export function partitionInterior8Indices(
  pos: Float32Array,
  srcIdx: Uint16Array
): Record<Exclude<Interior8Class, 'omit'>, number[]> {
  const out: Record<Exclude<Interior8Class, 'omit'>, number[]> = {
    seat: [],
    headliner: [],
    trim: [],
    cabin: [],
  };

  const comps = extractConnectedComponents(pos, srcIdx);
  for (const c of comps) {
    const triCount = c.triStarts.length;
    const centerZ = (c.minZ + c.maxZ) * 0.5;
    const spanZ = c.maxZ - c.minZ;

    const isFrontSeat =
      triCount > 100 &&
      c.minX > -0.75 &&
      c.maxX < 0.25 &&
      c.maxY > 0.70 &&
      c.maxY < 1.15 &&
      Math.abs(centerZ) > 0.12;

    // Omit ALL disconnected sub-components of the native static rear bench (backrest, cushion, pleats, base riser)
    // while keeping the side wheel-arch bolsters (|centerZ| >= 0.57, spanZ < 0.06) and rear passenger floor carpets (minY < 0.37).
    const isRearBench =
      c.minX >= 0.25 &&
      c.maxX <= 1.08 &&
      c.minY >= 0.37 &&
      c.maxY <= 1.05 &&
      (spanZ > 0.15 || Math.abs(centerZ) < 0.55);

    // Omit the flat Moskvich-412 sedan trunk cover / rear bulkhead deck at Y = 0.54..0.79 (X >= 0.85)
    const isSedanTrunkDeck =
      c.minX >= 0.85 &&
      c.minY >= 0.50 &&
      c.maxY <= 0.82;

    const isSunVisor = c.minY > 1.20 && Math.abs(centerZ) > 0.12;
    const isRearviewMirrorHousing = c.minY > 1.22 && Math.abs(centerZ) < 0.08 && c.maxX < -0.45;
    const isNativeShifterStalkOrKnob =
      c.minX > -0.74 &&
      c.maxX < -0.50 &&
      Math.abs(centerZ) < 0.06 &&
      c.maxY > 0.62 &&
      c.maxY < 0.85;

    let cls: Interior8Class = 'cabin';
    if (isNativeShifterStalkOrKnob || isSunVisor || isRearBench || isSedanTrunkDeck) cls = 'omit';
    else if (isFrontSeat) cls = 'seat';
    else if (isRearviewMirrorHousing) cls = 'trim';

    if (cls === 'omit') continue;
    const target = out[cls];
    for (let i = 0; i < c.triStarts.length; i += 1) {
      const t = c.triStarts[i];
      target.push(srcIdx[t * 3], srcIdx[t * 3 + 1], srcIdx[t * 3 + 2]);
    }
  }

  return out;
}

/**
 * Splits Interior[0] by connected component and omits the solid sedan bulkhead wall at x ≈ 0.965
 * so the open ИЖ-2125 Kombi cargo bay connects seamlessly through to the cabin when folding the bench.
 */
export function partitionInterior0Indices(
  pos: Float32Array,
  srcIdx: Uint16Array
): { cabin: number[]; omittedTris: number } {
  const cabin: number[] = [];
  let omittedTris = 0;

  const comps = extractConnectedComponents(pos, srcIdx);
  for (const c of comps) {
    const isSedanRearBulkhead =
      c.minX > 0.90 &&
      c.maxX < 1.02 &&
      c.minZ < -0.50 &&
      c.maxZ > 0.50 &&
      c.maxY < 0.98;

    if (isSedanRearBulkhead) {
      omittedTris += c.triStarts.length;
      continue;
    }

    for (let i = 0; i < c.triStarts.length; i += 1) {
      const t = c.triStarts[i];
      cabin.push(srcIdx[t * 3], srcIdx[t * 3 + 1], srcIdx[t * 3 + 2]);
    }
  }

  return { cabin, omittedTris };
}

/**
 * Splits Interior[1] by connected component and omits only the native steering wheel rim,
 * spokes, and horn hub so the high-detail interactive steering wheel renders cleanly without
 * double overlapping rims, while preserving the native steering column shaft & indicator stalks.
 */
export function partitionInterior1Indices(
  pos: Float32Array,
  srcIdx: Uint16Array
): { cabin: number[]; omittedTris: number } {
  const cabin: number[] = [];
  let omittedTris = 0;

  const comps = extractConnectedComponents(pos, srcIdx);
  for (const c of comps) {
    const isNativeSteeringWheel =
      c.minX > -0.615 &&
      c.maxX < -0.48 &&
      c.minZ > 0.20 &&
      c.maxZ < 0.55 &&
      c.maxY < 1.15;

    if (isNativeSteeringWheel) {
      omittedTris += c.triStarts.length;
      continue;
    }

    for (let i = 0; i < c.triStarts.length; i += 1) {
      const t = c.triStarts[i];
      cabin.push(srcIdx[t * 3], srcIdx[t * 3 + 1], srcIdx[t * 3 + 2]);
    }
  }

  return { cabin, omittedTris };
}

/**
 * Welds spatially coincident vertices (within 0.1 mm) to a canonical vertex index
 * so merged mesh sub-groups (e.g. windshield_hi_ok.003 upper/lower panes) share smooth
 * continuous normals without visible bright specular seam lines.
 */
export function weldCoincidentVertices(
  pos: Float32Array,
  indices: Uint16Array
): { weldedIndices: Uint16Array; uniqueVertices: number } {
  const vertCount = Math.floor(pos.length / 3);
  const canonMap = new Map<string, number>();
  const remap = new Uint16Array(vertCount);
  const used = new Uint8Array(vertCount);

  for (let i = 0; i < indices.length; i += 1) {
    used[indices[i]] = 1;
  }

  for (let v = 0; v < vertCount; v += 1) {
    if (!used[v]) {
      remap[v] = v;
      continue;
    }
    const key = `${Math.round(pos[v * 3] * 10000)},${Math.round(pos[v * 3 + 1] * 10000)},${Math.round(pos[v * 3 + 2] * 10000)}`;
    let canon = canonMap.get(key);
    if (canon === undefined) {
      canon = v;
      canonMap.set(key, v);
    }
    remap[v] = canon;
  }

  const weldedIndices = new Uint16Array(indices.length);
  for (let i = 0; i < indices.length; i += 1) {
    weldedIndices[i] = remap[indices[i]];
  }

  return { weldedIndices, uniqueVertices: canonMap.size };
}

