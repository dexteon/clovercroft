import * as THREE from 'three';
import type { Biome } from '../../engine/types';

function roundedShape(w: number, r: number): THREE.Shape {
  const h = w / 2;
  const rr = Math.min(r, h - 0.01);
  const s = new THREE.Shape();
  s.moveTo(-h + rr, -h);
  s.lineTo(h - rr, -h);
  s.quadraticCurveTo(h, -h, h, -h + rr);
  s.lineTo(h, h - rr);
  s.quadraticCurveTo(h, h, h - rr, h);
  s.lineTo(-h + rr, h);
  s.quadraticCurveTo(-h, h, -h, h - rr);
  s.lineTo(-h, -h + rr);
  s.quadraticCurveTo(-h, -h, -h + rr, -h);
  return s;
}

/** Slab spanning y0..y1 (flat sides, no bevel). */
function slab(w: number, r: number, y0: number, y1: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(roundedShape(w, r), { depth: y1 - y0, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return g;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface IslandBase {
  group: THREE.Group;
  dispose(): void;
}

/** Rounded cutaway island: grass slab (top at y = 0), earth strata, hanging rocks, faint grid lines. */
export function buildIslandBase(size: number, biome: Biome): IslandBase {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Material, shadow = false): THREE.Mesh => {
    geos.push(g);
    mats.push(m);
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = shadow;
    group.add(mesh);
    return mesh;
  };

  // Grass top with a bevel. Extrude depth + bevels spans y = -bt..depth+bt before the shift.
  const bt = 0.05;
  const depth = 0.12;
  const topGeo = new THREE.ExtrudeGeometry(roundedShape(size + 0.7, 0.5), {
    depth,
    bevelEnabled: true,
    bevelThickness: bt,
    bevelSize: bt,
    bevelSegments: 3,
    curveSegments: 6,
  });
  topGeo.rotateX(-Math.PI / 2);
  topGeo.translate(0, -(depth + bt), 0);
  add(topGeo, new THREE.MeshStandardMaterial({ color: biome.grass, roughness: 0.95, flatShading: false }), true);

  const earth = new THREE.Color(biome.earth);
  const bottom = -(depth + 2 * bt);
  const layers: { w: number; y0: number; y1: number; shade: number }[] = [
    { w: size + 0.55, y0: -0.62, y1: bottom, shade: 1.0 },
    { w: size + 0.05, y0: -0.97, y1: -0.62, shade: 0.82 },
    { w: size - 0.55, y0: -1.28, y1: -0.97, shade: 0.66 },
  ];
  for (const l of layers) {
    const c = earth.clone().multiplyScalar(l.shade);
    add(slab(l.w, 0.45, l.y0, l.y1), new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
  }

  // Low-poly rocks hanging beneath.
  const rand = rng(size * 977 + biome.id.length);
  const rockMat = new THREE.MeshStandardMaterial({ color: earth.clone().multiplyScalar(0.55), roughness: 1, flatShading: true });
  mats.push(rockMat);
  const half = (size - 1.2) / 2;
  for (let i = 0; i < 6; i++) {
    const g = new THREE.IcosahedronGeometry(0.22 + rand() * 0.28, 0);
    geos.push(g);
    const rock = new THREE.Mesh(g, rockMat);
    rock.position.set((rand() * 2 - 1) * half, -1.3 - rand() * 0.35, (rand() * 2 - 1) * half);
    rock.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    rock.scale.y = 1.2;
    group.add(rock);
  }

  // Faint cell lines.
  const pts: number[] = [];
  const e = size / 2;
  for (let i = 0; i <= size; i++) {
    const p = i - e;
    pts.push(-e, 0, p, e, 0, p, p, 0, -e, p, 0, e);
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geos.push(lineGeo);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false });
  mats.push(lineMat);
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.position.y = 0.006;
  group.add(lines);

  return {
    group,
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
