import * as THREE from 'three';

export interface NormalUnifyOptions {
  radius?: number;
  cosThreshold?: number;
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _fn = new THREE.Vector3();

interface TriFaceRecord {
  geomIdx: number;
  triStartVertex: number;
  nx: number;
  ny: number;
  nz: number;
  area: number;
}

/**
 * Unifies normals across adjacent automotive body panels (fenders, doors, pillars, quarter panels)
 * so clearcoat & metallic reflections flow seamlessly across panel seams while keeping sharp
 * character creases (> ~49 deg) and inner double-skin faces crisp and properly oriented.
 *
 * Returns non-indexed BufferGeometries with clean area-weighted, spatially welded normals.
 */
export function unifyAutomotiveNormals(
  geometries: THREE.BufferGeometry[],
  options: NormalUnifyOptions = {}
): THREE.BufferGeometry[] {
  const radius = options.radius ?? 0.018;
  const cosThreshold = options.cosThreshold ?? 0.65;
  const radiusSq = radius * radius;
  const cellSize = Math.max(0.005, radius);
  const invCell = 1 / cellSize;

  const outGeoms = geometries.map((g) => (g.index ? g.toNonIndexed() : g.clone()));

  // Spatial bucket key -> list of vertex entries (geomIdx, vIdx, x, y, z, faceIdx)
  interface VertEntry {
    geomIdx: number;
    vIdx: number;
    x: number;
    y: number;
    z: number;
    faceIdx: number;
  }
  const faces: TriFaceRecord[] = [];
  const grid = new Map<string, VertEntry[]>();
  const vertFaceIndex: number[][] = [];

  for (let gi = 0; gi < outGeoms.length; gi += 1) {
    const pos = outGeoms[gi].attributes.position as THREE.BufferAttribute;
    const vCount = pos.count;
    const fMap = new Array<number>(vCount);
    vertFaceIndex.push(fMap);

    for (let v = 0; v + 2 < vCount; v += 3) {
      _pA.fromBufferAttribute(pos, v);
      _pB.fromBufferAttribute(pos, v + 1);
      _pC.fromBufferAttribute(pos, v + 2);
      _e1.subVectors(_pB, _pA);
      _e2.subVectors(_pC, _pA);
      _fn.crossVectors(_e1, _e2);
      const twiceArea = _fn.length();
      if (twiceArea < 1e-10) {
        _fn.set(0, 1, 0);
      } else {
        _fn.divideScalar(twiceArea);
      }
      const faceIdx = faces.length;
      faces.push({
        geomIdx: gi,
        triStartVertex: v,
        nx: _fn.x,
        ny: _fn.y,
        nz: _fn.z,
        area: Math.max(1e-7, twiceArea * 0.5),
      });

      for (let k = 0; k < 3; k += 1) {
        const vi = v + k;
        fMap[vi] = faceIdx;
        const x = pos.getX(vi);
        const y = pos.getY(vi);
        const z = pos.getZ(vi);
        const cx = Math.floor(x * invCell);
        const cy = Math.floor(y * invCell);
        const cz = Math.floor(z * invCell);
        const key = `${cx},${cy},${cz}`;
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push({ geomIdx: gi, vIdx: vi, x, y, z, faceIdx });
      }
    }
  }

  // Accumulate neighbor face normals aligned to each corner's own triangle winding hemisphere
  for (let gi = 0; gi < outGeoms.length; gi += 1) {
    const geo = outGeoms[gi];
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const vCount = pos.count;
    const normArr = new Float32Array(vCount * 3);
    const fMap = vertFaceIndex[gi];

    for (let vi = 0; vi < vCount; vi += 1) {
      const selfFace = faces[fMap[vi]];
      if (!selfFace) {
        normArr[vi * 3 + 1] = 1;
        continue;
      }
      const sx = pos.getX(vi);
      const sy = pos.getY(vi);
      const sz = pos.getZ(vi);
      const cx = Math.floor(sx * invCell);
      const cy = Math.floor(sy * invCell);
      const cz = Math.floor(sz * invCell);

      let ax = selfFace.nx * selfFace.area;
      let ay = selfFace.ny * selfFace.area;
      let az = selfFace.nz * selfFace.area;

      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dz = -1; dz <= 1; dz += 1) {
            const bucket = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
            if (!bucket) continue;
            for (let b = 0; b < bucket.length; b += 1) {
              const nb = bucket[b];
              if (nb.faceIdx === fMap[vi]) continue;
              const ddx = nb.x - sx;
              const ddy = nb.y - sy;
              const ddz = nb.z - sz;
              if (ddx * ddx + ddy * ddy + ddz * ddz > radiusSq) continue;
              const nf = faces[nb.faceIdx];
              const dot = selfFace.nx * nf.nx + selfFace.ny * nf.ny + selfFace.nz * nf.nz;
              if (Math.abs(dot) >= cosThreshold) {
                const sign = dot >= 0 ? 1 : -1;
                const w = nf.area * sign;
                ax += nf.nx * w;
                ay += nf.ny * w;
                az += nf.nz * w;
              }
            }
          }
        }
      }

      const len = Math.hypot(ax, ay, az);
      if (len > 1e-8) {
        normArr[vi * 3] = ax / len;
        normArr[vi * 3 + 1] = ay / len;
        normArr[vi * 3 + 2] = az / len;
      } else {
        normArr[vi * 3] = selfFace.nx;
        normArr[vi * 3 + 1] = selfFace.ny;
        normArr[vi * 3 + 2] = selfFace.nz;
      }
    }

    geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  }

  return outGeoms;
}

/**
 * Safely computes vertex tangents on indexed UV-mapped BufferGeometry for normalMap accuracy.
 */
export function computeUVTangentsSafe(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geo.index && geo.attributes.position && geo.attributes.normal && geo.attributes.uv) {
    geo.computeTangents();
  }
  return geo;
}
