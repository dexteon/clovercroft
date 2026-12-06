// Procedural low-poly tile meshes. Pivot bottom center y = 0, footprint about 0.86, door on local +Z.
// Geometries and static materials are shared through module-level caches and never disposed.
// Only per-tile transparent/animated materials and geometries are owned and freed in dispose().
import * as THREE from 'three';
import { BIOMES, TILE_DEFS } from '../engine/types';
import type { Biome, TileType } from '../engine/types';

/** One tile's 3D visual. Fits a 1x1 cell centered on the origin, pivot at bottom center (y = 0), door on local +Z. */
export interface TileVisual {
  group: THREE.Group;
  /** Per-frame animation (tree sway, fountain water, pond foam). t = elapsed seconds. */
  update(dt: number, t: number): void;
  /** Auto-tiling: N=1, E=2, S=4, W=8. Paths and bridges connect arms; ponds merge edges. Others ignore it. */
  setMask(mask: number): void;
  /** Chimney top positions in the group's local space (empty when the tile has no chimney). */
  chimneys: THREE.Vector3[];
  dispose(): void;
}

// ---------------------------------------------------------------- shared helpers

interface Disp {
  dispose(): void;
}

interface Ctx {
  g: THREE.Group;
  own: Disp[];
  chim: THREE.Vector3[];
  anim: Array<(dt: number, t: number) => void>;
  mask?: (m: number) => void;
}

function ctx(): Ctx {
  return { g: new THREE.Group(), own: [], chim: [], anim: [] };
}

function finish(c: Ctx): TileVisual {
  c.mask?.(0);
  return {
    group: c.g,
    update(dt, t) {
      for (const f of c.anim) f(dt, t);
    },
    setMask(m) {
      c.mask?.(m);
    },
    chimneys: c.chim,
    dispose() {
      for (const o of c.own) o.dispose();
      c.own.length = 0;
    },
  };
}

function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tint(hex: string, dl: number, ds = 0): string {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, ds, dl);
  return '#' + c.getHexString();
}

function mix(a: string, b: string, k: number): string {
  const c = new THREE.Color(a).lerp(new THREE.Color(b), k);
  return '#' + c.getHexString();
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
interface MatOpts {
  emissive?: string;
  ei?: number;
  rough?: number;
}
function mat(color: string, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${o.emissive ?? ''}|${o.ei ?? 0}|${o.rough ?? 0.85}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      flatShading: true,
      roughness: o.rough ?? 0.85,
      metalness: 0,
      emissive: o.emissive ?? '#000000',
      emissiveIntensity: o.ei ?? 0,
    });
    matCache.set(key, m);
  }
  return m;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
function geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}
const unitBox = () => geo('box', () => new THREE.BoxGeometry(1, 1, 1));
const unitIco0 = () => geo('ico0', () => new THREE.IcosahedronGeometry(1, 0));
const unitIco1 = () => geo('ico1', () => new THREE.IcosahedronGeometry(1, 1));
/** Cylinder or cone with its bottom at y = 0. */
function cylGeo(rt: number, rb: number, h: number, seg: number): THREE.BufferGeometry {
  return geo(`cyl|${rt}|${rb}|${h}|${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, h / 2, 0));
}
/** Disc facing +Z. */
function discGeo(r: number, t: number): THREE.BufferGeometry {
  return geo(`disc|${r}|${t}`, () => new THREE.CylinderGeometry(r, r, t, 14).rotateX(Math.PI / 2));
}
/** Square-based pyramid, unit half-side 0.7071, base at y = 0, height 1. */
const pyramid = () => geo('pyr', () => new THREE.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0));

function mesh(p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, cast = true): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = cast;
  o.receiveShadow = true;
  p.add(o);
  return o;
}

/** Box with bottom at y, centered on x and z. */
function box(p: THREE.Object3D, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, cast = true): THREE.Mesh {
  const o = mesh(p, unitBox(), m, x, y + h / 2, z, cast);
  o.scale.set(w, h, d);
  return o;
}

function cyl(p: THREE.Object3D, m: THREE.Material, rt: number, rb: number, h: number, x: number, y: number, z: number, seg = 8, cast = true): THREE.Mesh {
  return mesh(p, cylGeo(rt, rb, h, seg), m, x, y, z, cast);
}

/** Low-poly ball centered at (x,y,z); sx/sy/sz optional squash. */
function ball(p: THREE.Object3D, m: THREE.Material, r: number, x: number, y: number, z: number, detail1 = false, sy = 1): THREE.Mesh {
  const o = mesh(p, detail1 ? unitIco1() : unitIco0(), m, x, y, z);
  o.scale.set(r, r * sy, r);
  return o;
}

/** Triangular prism roof. Ridge runs along Z, or along X when ridgeX. Footprint span x len, centered at (x,z), base at y. */
function gableRoof(p: THREE.Object3D, m: THREE.Material, span: number, len: number, h: number, x: number, y: number, z: number, ridgeX: boolean): THREE.Mesh {
  const g = geo(`gable|${span}|${len}|${h}`, () => {
    const s = new THREE.Shape();
    s.moveTo(-span / 2, 0);
    s.lineTo(span / 2, 0);
    s.lineTo(0, h);
    s.closePath();
    const e = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
    e.translate(0, 0, -len / 2);
    return e;
  });
  const o = mesh(p, g, m, x, y, z);
  if (ridgeX) o.rotation.y = Math.PI / 2;
  return o;
}

function hipRoof(p: THREE.Object3D, m: THREE.Material, w: number, d: number, h: number, x: number, y: number, z: number): THREE.Mesh {
  const o = mesh(p, pyramid(), m, x, y, z);
  o.scale.set(w / 2 / 0.7071, h, d / 2 / 0.7071);
  return o;
}

const GLASS = () => mat('#fff0b8', { emissive: '#ffc85a', ei: 0.75, rough: 0.3 });
const CREAM = '#fff4de';
const STONE = '#d9ccb0';
const WOOD = '#8a5a35';

/** Window on a front wall at face z. */
function windowAt(p: THREE.Object3D, x: number, y: number, zf: number, size: number, trim: string): void {
  const tm = mat(trim);
  box(p, tm, size + 0.04, size + 0.04, 0.02, x, y - 0.02, zf + 0.005);
  box(p, GLASS(), size, size, 0.02, x, y, zf + 0.012);
  box(p, tm, size, 0.012, 0.01, x, y + size / 2 - 0.006, zf + 0.025, false);
  box(p, tm, 0.012, size, 0.01, x - 0.0, y, zf + 0.025, false);
  box(p, tm, size + 0.06, 0.02, 0.05, x, y - 0.035, zf + 0.025, false);
}

function doorAt(p: THREE.Object3D, x: number, zf: number, color: string, h = 0.24, w = 0.14, y0 = 0.04): void {
  box(p, mat(CREAM), w + 0.04, h + 0.02, 0.02, x, y0, zf + 0.005);
  box(p, mat(color), w, h, 0.03, x, y0, zf + 0.012);
  ball(p, mat('#ffd36b', { rough: 0.4 }), 0.012, x + w * 0.3, y0 + h * 0.45, zf + 0.032);
}

function porch(p: THREE.Object3D, x: number, zf: number, w = 0.26): void {
  box(p, mat(STONE), w, 0.045, 0.13, x, 0, zf + 0.075);
}

function chimneyAt(c: Ctx, x: number, z: number, yBase: number, top: number): void {
  const brick = mat('#b9604a');
  box(c.g, brick, 0.09, top - yBase, 0.09, x, yBase, z);
  box(c.g, mat('#8f4838'), 0.115, 0.03, 0.115, x, top - 0.03, z);
  c.chim.push(new THREE.Vector3(x, top, z));
}

const FLOWER_COLORS = ['#ff8fb3', '#ffd34d', '#fff3f0', '#b99bff', '#ff9d5c', '#ff6f7d'];

function tinyFlowers(p: THREE.Object3D, x: number, y: number, z: number, n: number, spread: number, seed: number): void {
  const r = rng(seed);
  const leaf = mat('#4f9a3c');
  for (let i = 0; i < n; i++) {
    const fx = x + (i / Math.max(1, n - 1) - 0.5) * spread;
    const fz = z + (r() - 0.5) * 0.02;
    const col = FLOWER_COLORS[Math.floor(r() * FLOWER_COLORS.length)] ?? '#ff8fb3';
    ball(p, leaf, 0.02, fx, y + 0.008, fz, false, 0.8);
    ball(p, mat(col), 0.016, fx, y + 0.03 + r() * 0.012, fz);
  }
}

function awning(p: THREE.Object3D, x: number, y: number, z: number, width: number, depth: number, tilt: number, ca: string, cb: string, n = 6): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.x = tilt;
  p.add(g);
  const sw = width / n;
  for (let i = 0; i < n; i++) {
    const m = mat(i % 2 === 0 ? ca : cb);
    const sx = (i - (n - 1) / 2) * sw;
    box(g, m, sw, 0.018, depth, sx, 0, 0);
    box(g, m, sw, 0.04, 0.014, sx, -0.032, depth / 2 - 0.004, false);
  }
}

// ---------------------------------------------------------------- cottages

type RoofStyle = 'ridgeX' | 'ridgeZ' | 'hip';
interface CottageOpts {
  body: string;
  roof: string;
  door: string;
  w: number;
  d: number;
  h: number;
  roofH: number;
  style: RoofStyle;
  chimX: number;
  extra?: (c: Ctx, zf: number, top: number) => void;
}

const ZC = -0.06;
const BASE = 0.04;

function buildCottage(o: CottageOpts): Ctx {
  const c = ctx();
  const zf = ZC + o.d / 2;
  box(c.g, mat('#cfc3a8'), o.w + 0.05, BASE, o.d + 0.05, 0, 0, ZC);
  box(c.g, mat(o.body), o.w, o.h, o.d, 0, BASE, ZC);
  const eave = BASE + o.h;
  const rm = mat(o.roof);
  if (o.style === 'ridgeX') gableRoof(c.g, rm, o.d + 0.12, o.w + 0.1, o.roofH, 0, eave, ZC, true);
  else if (o.style === 'ridgeZ') gableRoof(c.g, rm, o.w + 0.12, o.d + 0.1, o.roofH, 0, eave, ZC, false);
  else hipRoof(c.g, rm, o.w + 0.12, o.d + 0.12, o.roofH, 0, eave, ZC);
  doorAt(c.g, 0, zf, o.door, Math.min(0.24, o.h - 0.1));
  const wx = o.w * 0.31;
  const wy = BASE + o.h * 0.42;
  windowAt(c.g, -wx, wy, zf, 0.115, CREAM);
  windowAt(c.g, wx, wy, zf, 0.115, CREAM);
  porch(c.g, 0, zf);
  const top = eave + o.roofH * 0.9 + 0.04;
  chimneyAt(c, o.chimX, ZC - 0.08, eave - 0.02, top);
  o.extra?.(c, zf, eave);
  return c;
}

function shutters(c: Ctx, o: CottageOpts, zf: number, color: string): void {
  const wx = o.w * 0.31;
  const wy = BASE + o.h * 0.42;
  const m = mat(color);
  for (const s of [-1, 1]) {
    for (const side of [-1, 1]) {
      box(c.g, m, 0.035, 0.13, 0.015, s * wx + side * 0.092, wy - 0.008, zf + 0.012, false);
    }
  }
}

function buildBlue(): Ctx {
  const o: CottageOpts = {
    body: TILE_DEFS.blue_cottage.color, roof: '#c8693c', door: '#8a5a35', w: 0.62, d: 0.5, h: 0.36, roofH: 0.24, style: 'ridgeX', chimX: 0.2,
    extra: (c, zf) => {
      shutters(c, o, zf, '#e8f1f9');
      const pot = mat('#c8693c');
      cyl(c.g, pot, 0.03, 0.022, 0.04, 0.2, 0, zf + 0.12, 7);
      tinyFlowers(c.g, 0.2, 0.04, zf + 0.12, 3, 0.04, 11);
    },
  };
  return buildCottage(o);
}

function buildRed(): Ctx {
  const o: CottageOpts = {
    body: TILE_DEFS.red_cottage.color, roof: '#3f7f6a', door: '#f4e4c4', w: 0.52, d: 0.56, h: 0.34, roofH: 0.3, style: 'ridgeZ', chimX: 0.16,
    extra: (c, zf, eave) => {
      // Round attic window in the front gable.
      const gz = ZC + (o.d + 0.1) / 2 + 0.008;
      mesh(c.g, discGeo(0.045, 0.02), mat(CREAM), 0, eave + 0.1, gz, false);
      mesh(c.g, discGeo(0.035, 0.024), GLASS(), 0, eave + 0.1, gz + 0.004, false);
      void zf;
    },
  };
  return buildCottage(o);
}

function buildYellow(): Ctx {
  const o: CottageOpts = {
    body: TILE_DEFS.yellow_cottage.color, roof: '#8b5e9e', door: '#7a4b2e', w: 0.6, d: 0.54, h: 0.34, roofH: 0.26, style: 'hip', chimX: -0.17,
    extra: (c, zf) => {
      const pot = mat('#d9825b');
      for (const x of [0.2, 0.27]) {
        cyl(c.g, pot, 0.026, 0.02, 0.035, x, 0, zf + 0.1, 7);
        tinyFlowers(c.g, x, 0.035, zf + 0.1, 1, 0, Math.floor(x * 100));
      }
    },
  };
  return buildCottage(o);
}

function buildRetriever(): Ctx {
  const o: CottageOpts = {
    body: TILE_DEFS.retriever_house.color, roof: '#7a4a2a', door: '#5a8f6e', w: 0.66, d: 0.5, h: 0.4, roofH: 0.22, style: 'ridgeX', chimX: -0.2,
    extra: (c, zf) => {
      const brown = mat('#6b3f1d');
      const py = BASE + 0.325;
      const pz = zf + 0.008;
      ball(c.g, brown, 0.026, 0, py, pz).scale.set(0.028, 0.022, 0.008);
      const toes: Array<[number, number]> = [[-0.036, 0.02], [-0.014, 0.036], [0.014, 0.036], [0.036, 0.02]];
      for (const [tx, ty] of toes) ball(c.g, brown, 0.011, tx, py + ty, pz).scale.set(0.011, 0.013, 0.008);
      // Dog bowl on the porch.
      cyl(c.g, mat('#e0483f'), 0.05, 0.036, 0.034, 0.2, 0, zf + 0.12, 10);
      cyl(c.g, mat('#fff0cf'), 0.036, 0.036, 0.004, 0.2, 0.031, zf + 0.12, 10, false);
      ball(c.g, mat('#c9824a'), 0.008, 0.19, 0.038, zf + 0.12);
      ball(c.g, mat('#c9824a'), 0.008, 0.21, 0.038, zf + 0.115);
    },
  };
  return buildCottage(o);
}

// ---------------------------------------------------------------- shops

function buildBakery(): Ctx {
  const c = ctx();
  const w = 0.58;
  const d = 0.54;
  const h = 0.38;
  const zf = ZC + d / 2;
  box(c.g, mat('#cfc3a8'), w + 0.05, BASE, d + 0.05, 0, 0, ZC);
  box(c.g, mat(TILE_DEFS.bakery.color), w, h, d, 0, BASE, ZC);
  box(c.g, mat('#e9b184'), w + 0.02, 0.03, d + 0.02, 0, BASE + h - 0.03, ZC, false);
  const eave = BASE + h;
  gableRoof(c.g, mat('#a85a3a'), d + 0.12, w + 0.1, 0.17, 0, eave, ZC, true);
  doorAt(c.g, 0.0, zf, '#7a4b2e', 0.22);
  const wy = BASE + h * 0.4;
  windowAt(c.g, -0.2, wy, zf, 0.13, CREAM);
  windowAt(c.g, 0.2, wy, zf, 0.13, CREAM);
  // Loaves on the sills.
  for (const x of [-0.2, 0.2]) ball(c.g, mat('#d99a4e'), 0.022, x, wy - 0.01, zf + 0.06, false, 0.6).scale.x = 0.04;
  awning(c.g, 0, eave - 0.04, zf + 0.1, 0.56, 0.2, 0.42, '#e8554e', '#fff6ea', 8);
  porch(c.g, 0, zf);
  // Hanging bread sign.
  const bx = w / 2 + 0.06;
  box(c.g, mat(WOOD), 0.1, 0.014, 0.014, w / 2 + 0.02, 0.31, zf - 0.03, false);
  mesh(c.g, discGeo(0.052, 0.016), mat('#f2c26b'), bx, 0.26, zf - 0.03, false);
  const ring = mesh(c.g, geo('pretzel', () => new THREE.TorusGeometry(0.026, 0.0095, 5, 10)), mat('#9a5a2c'), bx, 0.262, zf - 0.02, false);
  ring.scale.set(1.2, 0.9, 1);
  const top = eave + 0.17 * 0.9 + 0.04;
  chimneyAt(c, 0.19, ZC - 0.1, eave - 0.02, top);
  return c;
}

function buildFlowerShop(): Ctx {
  const c = ctx();
  const w = 0.6;
  const d = 0.52;
  const h = 0.36;
  const zf = ZC + d / 2;
  box(c.g, mat('#cfc3a8'), w + 0.05, BASE, d + 0.05, 0, 0, ZC);
  box(c.g, mat(TILE_DEFS.flower_shop.color), w, h, d, 0, BASE, ZC);
  const eave = BASE + h;
  gableRoof(c.g, mat('#6f9e78'), w + 0.12, d + 0.1, 0.26, 0, eave, ZC, false);
  doorAt(c.g, 0, zf, '#fff4de', 0.23);
  const wy = BASE + h * 0.4;
  windowAt(c.g, -0.21, wy, zf, 0.12, '#fff4de');
  windowAt(c.g, 0.21, wy, zf, 0.12, '#fff4de');
  for (const [i, x] of [-0.21, 0.21].entries()) {
    box(c.g, mat('#8a5a35'), 0.17, 0.045, 0.055, x, wy - 0.085, zf + 0.04);
    tinyFlowers(c.g, x, wy - 0.04, zf + 0.04, 5, 0.13, 40 + i);
  }
  awning(c.g, 0, eave - 0.07, zf + 0.07, 0.3, 0.14, 0.4, '#ff8fb3', '#fff6ea', 6);
  porch(c.g, 0, zf);
  // Flower buckets by the door.
  const bucket = mat('#7fb7d6');
  cyl(c.g, bucket, 0.03, 0.024, 0.05, -0.18, 0, zf + 0.12, 7);
  tinyFlowers(c.g, -0.18, 0.05, zf + 0.12, 3, 0.04, 77);
  const top = eave + 0.26 * 0.9 + 0.04;
  chimneyAt(c, 0.2, ZC - 0.08, eave - 0.02, top);
  return c;
}

// ---------------------------------------------------------------- dog park

function buildDogPark(): Ctx {
  const c = ctx();
  box(c.g, mat('#a8d86e'), 0.86, 0.025, 0.86, 0, 0, 0, false);
  const wood = mat('#f1e4c6');
  const dark = mat('#d4b98a');
  const pk: Array<[number, number, boolean]> = [];
  for (let x = -0.4; x <= 0.401; x += 0.1) {
    pk.push([x, -0.4, false]);
    if (Math.abs(x) > 0.16) pk.push([x, 0.4, false]);
  }
  for (let z = -0.3; z <= 0.301; z += 0.1) {
    pk.push([-0.4, z, true]);
    pk.push([0.4, z, true]);
  }
  const inst = new THREE.InstancedMesh(unitBox(), wood, pk.length);
  const dm = new THREE.Object3D();
  pk.forEach(([x, z, side], i) => {
    dm.position.set(x, 0.025 + 0.07, z);
    dm.rotation.y = side ? Math.PI / 2 : 0;
    dm.scale.set(0.045, 0.14, 0.022);
    dm.updateMatrix();
    inst.setMatrixAt(i, dm.matrix);
  });
  inst.castShadow = true;
  inst.receiveShadow = true;
  c.g.add(inst);
  c.own.push(inst);
  for (const y of [0.06, 0.11]) {
    box(c.g, dark, 0.84, 0.02, 0.02, 0, y, -0.4, false);
    box(c.g, dark, 0.02, 0.02, 0.8, -0.4, y, 0, false);
    box(c.g, dark, 0.02, 0.02, 0.8, 0.4, y, 0, false);
    box(c.g, dark, 0.28, 0.02, 0.02, -0.28, y, 0.4, false);
    box(c.g, dark, 0.28, 0.02, 0.02, 0.28, y, 0.4, false);
  }
  for (const x of [-0.16, 0.16]) box(c.g, dark, 0.05, 0.17, 0.05, x, 0.025, 0.4);
  // Open gate.
  const gate = new THREE.Group();
  gate.position.set(-0.16, 0.03, 0.4);
  gate.rotation.y = -1.15;
  c.g.add(gate);
  box(gate, wood, 0.14, 0.11, 0.015, 0.075, 0, 0, false);
  box(gate, dark, 0.14, 0.02, 0.02, 0.075, 0.04, 0, false);
  // Hydrant.
  const red = mat('#e0483f');
  cyl(c.g, red, 0.032, 0.038, 0.085, -0.26, 0.025, -0.24, 8);
  ball(c.g, red, 0.034, -0.26, 0.112, -0.24, false, 0.8);
  box(c.g, mat('#c9c9c9'), 0.1, 0.02, 0.02, -0.26, 0.07, -0.24, false);
  // Ball.
  const bm = mat('#d8f24a', { rough: 0.6 });
  const b = ball(c.g, bm, 0.032, 0.2, 0.06, 0.12, true);
  c.anim.push((_dt, t) => {
    b.position.y = 0.06 + Math.abs(Math.sin(t * 3.2)) * 0.05;
    b.rotation.x = t * 3;
  });
  // Tiny bone.
  const bone = mat('#fff4de');
  box(c.g, bone, 0.07, 0.016, 0.016, -0.1, 0.03, 0.18, false).rotation.y = 0.5;
  return c;
}

// ---------------------------------------------------------------- fountain

function buildFountain(): Ctx {
  const c = ctx();
  const stone = mat(TILE_DEFS.fountain.color);
  const stoneDark = mat(tint(TILE_DEFS.fountain.color, -0.1));
  cyl(c.g, stone, 0.4, 0.42, 0.14, 0, 0, 0, 10);
  cyl(c.g, stoneDark, 0.43, 0.43, 0.03, 0, 0, 0, 10);
  const waterMat = new THREE.MeshStandardMaterial({ color: '#7fd4ea', flatShading: true, transparent: true, opacity: 0.78, roughness: 0.2 });
  c.own.push(waterMat);
  const water = cyl(c.g, waterMat, 0.33, 0.33, 0.02, 0, 0.12, 0, 10, false);
  cyl(c.g, stone, 0.07, 0.09, 0.3, 0, 0.12, 0, 8);
  cyl(c.g, stone, 0.2, 0.1, 0.07, 0, 0.36, 0, 10);
  const upper = cyl(c.g, waterMat, 0.17, 0.17, 0.012, 0, 0.425, 0, 10, false);
  cyl(c.g, stone, 0.03, 0.05, 0.1, 0, 0.42, 0, 8);
  const drop = ball(c.g, waterMat, 0.05, 0, 0.55, 0, true);
  const drops: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) drops.push(ball(c.g, waterMat, 0.022, 0, 0.5, 0, false));
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.4, depthWrite: false });
  c.own.push(ringMat);
  const ringG = new THREE.RingGeometry(0.1, 0.13, 20).rotateX(-Math.PI / 2);
  c.own.push(ringG);
  const ring = mesh(c.g, ringG, ringMat, 0, 0.14, 0, false);
  c.anim.push((_dt, t) => {
    water.position.y = 0.12 + Math.sin(t * 1.6) * 0.006;
    upper.scale.set(1 + Math.sin(t * 2.1) * 0.03, 1, 1 + Math.sin(t * 2.1) * 0.03);
    drop.position.y = 0.55 + Math.sin(t * 2.6) * 0.02;
    drop.scale.setScalar(0.05 * (1 + Math.sin(t * 3.1) * 0.12));
    drops.forEach((m, i) => {
      const p = (t * 0.9 + i * 0.25) % 1;
      const a = (i / 4) * Math.PI * 2 + t * 0.3;
      const r = 0.04 + p * 0.14;
      m.position.set(Math.cos(a) * r, 0.55 + Math.sin(p * Math.PI) * 0.1 - p * 0.14, Math.sin(a) * r);
    });
    const p = (t * 0.5) % 1;
    ring.scale.setScalar(1 + p * 1.6);
    ringMat.opacity = (1 - p) * 0.4;
  });
  return c;
}

// ---------------------------------------------------------------- trees

function buildOak(biome: Biome): Ctx {
  const c = ctx();
  const phase = Math.random() * Math.PI * 2;
  cyl(c.g, mat('#8a5a3a'), 0.055, 0.08, 0.32, 0, 0, 0, 7);
  const can = new THREE.Group();
  can.position.set(0, 0.28, 0);
  c.g.add(can);
  const f = biome.foliage;
  ball(can, mat(f), 0.27, 0, 0.2, 0, true, 0.9);
  ball(can, mat(tint(f, 0.06)), 0.18, 0.15, 0.12, 0.09, true);
  ball(can, mat(tint(f, -0.05)), 0.19, -0.14, 0.11, -0.1, true);
  ball(can, mat(tint(f, 0.1)), 0.14, 0.02, 0.38, -0.02, true);
  if (biome.id === 'frost_hollow') {
    const snow = mat('#ffffff', { rough: 0.95 });
    ball(can, snow, 0.105, 0.02, 0.495, -0.02, false, 0.5);
    ball(can, snow, 0.09, 0.13, 0.3, 0.05, false, 0.45);
    ball(can, snow, 0.085, -0.12, 0.28, -0.08, false, 0.45);
    ball(can, snow, 0.07, -0.02, 0.4, 0.14, false, 0.45);
  }
  c.anim.push((_dt, t) => {
    can.rotation.z = Math.sin(t * 1.3 + phase) * 0.035;
    can.rotation.x = Math.cos(t * 1.05 + phase) * 0.025;
  });
  return c;
}

function buildPine(biome: Biome): Ctx {
  const c = ctx();
  const phase = Math.random() * Math.PI * 2;
  cyl(c.g, mat('#7d5133'), 0.05, 0.07, 0.16, 0, 0, 0, 7);
  const can = new THREE.Group();
  can.position.set(0, 0.1, 0);
  c.g.add(can);
  const base = mix(TILE_DEFS.pine_tree.color, biome.foliage, 0.2);
  mesh(can, cylGeo(0, 0.31, 0.3, 7), mat(base), 0, 0, 0);
  mesh(can, cylGeo(0, 0.24, 0.28, 7), mat(tint(base, 0.04)), 0, 0.2, 0);
  mesh(can, cylGeo(0, 0.17, 0.26, 7), mat(tint(base, 0.08)), 0, 0.4, 0);
  ball(can, mat('#fff4de'), 0.025, 0, 0.67, 0);
  if (biome.id === 'frost_hollow') {
    const snow = mat('#ffffff', { rough: 0.95 });
    mesh(can, cylGeo(0, 0.13, 0.125, 7), snow, 0, 0.178, 0);
    mesh(can, cylGeo(0, 0.105, 0.115, 7), snow, 0, 0.368, 0);
    mesh(can, cylGeo(0, 0.075, 0.1, 7), snow, 0, 0.562, 0);
  }
  c.anim.push((_dt, t) => {
    can.rotation.z = Math.sin(t * 1.1 + phase) * 0.03;
    can.rotation.x = Math.cos(t * 0.9 + phase) * 0.02;
  });
  return c;
}

// ---------------------------------------------------------------- pond

function buildPond(): Ctx {
  const c = ctx();
  const sand = mat('#ead7a4');
  const waterMat = new THREE.MeshStandardMaterial({ color: TILE_DEFS.pond.color, flatShading: true, transparent: true, opacity: 0.84, roughness: 0.2, metalness: 0.05 });
  c.own.push(waterMat);
  const water = box(c.g, waterMat, 1, 0.04, 1, 0, 0, 0, false);
  const bars: THREE.Mesh[] = [0, 1, 2, 3].map(() => box(c.g, sand, 1, 0.07, 0.07, 0, 0, 0));
  // Pebbles per side: N E S W.
  const pebbleGroups: THREE.Group[] = [];
  const pr = rng(5);
  const stoneM = mat('#bdb2a0');
  for (let s = 0; s < 4; s++) {
    const pg = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const along = (i === 0 ? -0.18 : 0.15) + (pr() - 0.5) * 0.06;
      const b = ball(pg, stoneM, 0.03 + pr() * 0.015, 0, 0.07, 0, false, 0.7);
      b.position.x = s % 2 === 0 ? along : 0;
      b.position.z = s % 2 === 0 ? 0 : along;
    }
    pg.position.set(s === 1 ? 0.395 : s === 3 ? -0.395 : 0, 0, s === 0 ? -0.395 : s === 2 ? 0.395 : 0);
    c.g.add(pg);
    pebbleGroups.push(pg);
  }
  const pad = cyl(c.g, mat('#5fae55'), 0.07, 0.07, 0.012, -0.13, 0.04, 0.1, 9, false);
  const petal = ball(c.g, mat('#ff9fc0'), 0.02, -0.12, 0.062, 0.1, false, 0.8);
  const foam: Array<{ m: THREE.Mesh; mt: THREE.MeshBasicMaterial; off: number }> = [];
  const foamG = new THREE.RingGeometry(0.12, 0.15, 18).rotateX(-Math.PI / 2);
  c.own.push(foamG);
  for (let i = 0; i < 2; i++) {
    const mt = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false });
    c.own.push(mt);
    foam.push({ m: mesh(c.g, foamG, mt, 0.08, 0.045, -0.06, false), mt, off: i * 0.5 });
  }
  c.anim.push((_dt, t) => {
    pad.position.y = 0.04 + Math.sin(t * 1.4) * 0.004;
    petal.position.y = 0.062 + Math.sin(t * 1.4) * 0.004;
    for (const f of foam) {
      const p = (t * 0.35 + f.off) % 1;
      f.m.scale.setScalar(0.8 + p * 1.1);
      f.mt.opacity = Math.sin(p * Math.PI) * 0.5;
    }
  });
  c.mask = (mask) => {
    const N = (mask & 1) !== 0;
    const E = (mask & 2) !== 0;
    const S = (mask & 4) !== 0;
    const W = (mask & 8) !== 0;
    const lo = (open: boolean, rim: number) => (open ? -0.5 : -rim);
    const hi = (open: boolean, rim: number) => (open ? 0.5 : rim);
    const xn = W ? 0.5 : 0.39;
    const xp = E ? 0.5 : 0.39;
    const zn = N ? 0.5 : 0.39;
    const zp = S ? 0.5 : 0.39;
    water.scale.set(xn + xp, 0.04, zn + zp);
    water.position.set((xp - xn) / 2, 0.02, (zp - zn) / 2);
    const place = (m: THREE.Mesh, x0: number, x1: number, z0: number, z1: number, vis: boolean) => {
      m.visible = vis;
      m.scale.set(x1 - x0, 0.07, z1 - z0);
      m.position.set((x0 + x1) / 2, 0.035, (z0 + z1) / 2);
    };
    const [bn, be, bs, bw] = bars as [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
    place(bn, lo(W, 0.43), hi(E, 0.43), -0.43, -0.36, !N);
    place(bs, lo(W, 0.43), hi(E, 0.43), 0.36, 0.43, !S);
    place(be, 0.36, 0.43, N ? -0.5 : -0.36, S ? 0.5 : 0.36, !E);
    place(bw, -0.43, -0.36, N ? -0.5 : -0.36, S ? 0.5 : 0.36, !W);
    const vis = [!N, !E, !S, !W];
    pebbleGroups.forEach((g, i) => (g.visible = vis[i] ?? true));
  };
  return c;
}

// ---------------------------------------------------------------- flowerbed

function buildFlowerbed(): Ctx {
  const c = ctx();
  box(c.g, mat('#6b4a32'), 0.8, 0.06, 0.8, 0, 0, 0);
  const wood = mat('#b98a5a');
  box(c.g, wood, 0.86, 0.09, 0.045, 0, 0, -0.41);
  box(c.g, wood, 0.86, 0.09, 0.045, 0, 0, 0.41);
  box(c.g, wood, 0.045, 0.09, 0.78, -0.41, 0, 0);
  box(c.g, wood, 0.045, 0.09, 0.78, 0.41, 0, 0);
  const n = 16;
  const stems = new THREE.InstancedMesh(cylGeo(0.008, 0.008, 1, 4), mat('#4f9a3c'), n);
  const heads = new THREE.InstancedMesh(unitIco0(), new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 0.7 }), n);
  c.own.push(heads.material as THREE.Material);
  const r = rng(21);
  const dm = new THREE.Object3D();
  const col = new THREE.Color();
  const palette = [TILE_DEFS.flowerbed.color, '#ffd34d', '#fff3f0', '#b99bff', '#ff9d5c', '#ff6f7d'];
  let i = 0;
  for (let gx = 0; gx < 4; gx++) {
    for (let gz = 0; gz < 4; gz++) {
      const x = (gx - 1.5) * 0.18 + (r() - 0.5) * 0.04;
      const z = (gz - 1.5) * 0.18 + (r() - 0.5) * 0.04;
      const h = 0.1 + r() * 0.07;
      dm.rotation.set(0, 0, 0);
      dm.position.set(x, 0.06, z);
      dm.scale.set(1, h, 1);
      dm.updateMatrix();
      stems.setMatrixAt(i, dm.matrix);
      dm.position.set(x, 0.06 + h, z);
      dm.scale.setScalar(0.04 + r() * 0.012);
      dm.rotation.y = r() * 3;
      dm.updateMatrix();
      heads.setMatrixAt(i, dm.matrix);
      col.set(palette[(gx + gz * 2) % palette.length] ?? '#ff8fb3');
      heads.setColorAt(i, col);
      i++;
    }
  }
  for (const m of [stems, heads]) {
    m.castShadow = true;
    m.receiveShadow = true;
    c.g.add(m);
    c.own.push(m);
  }
  return c;
}

// ---------------------------------------------------------------- stone path

function buildPath(): Ctx {
  const c = ctx();
  const r = rng(9);
  const shades = ['#d8cbb5', '#cfc1a8', '#e0d4bf', '#c6b89f'].map((s) => mat(s));
  const sand = mat('#c9b58f');
  const stone = (p: THREE.Object3D, x: number, z: number, rad: number, k: number) => {
    const o = cyl(p, shades[k % shades.length] ?? sand, rad, rad * 1.08, 0.04, x, 0, z, 7);
    o.scale.set(1 + r() * 0.25, 1, 0.85 + r() * 0.3);
    o.rotation.y = r() * 3;
  };
  const center = new THREE.Group();
  c.g.add(center);
  box(center, sand, 0.34, 0.012, 0.34, 0, 0, 0, false);
  stone(center, 0, 0, 0.14, 0);
  stone(center, -0.12, 0.1, 0.06, 1);
  stone(center, 0.12, -0.1, 0.06, 2);
  const dirs: Array<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const arms: THREE.Group[] = dirs.map(([dx, dz], idx) => {
    const g = new THREE.Group();
    const along = dx !== 0;
    box(g, sand, along ? 0.34 : 0.2, 0.012, along ? 0.2 : 0.34, dx * 0.33, 0, dz * 0.33, false);
    stone(g, dx * 0.27 + (along ? 0 : (r() - 0.5) * 0.04), dz * 0.27 + (along ? (r() - 0.5) * 0.04 : 0), 0.085, idx + 1);
    stone(g, dx * 0.43, dz * 0.43, 0.075, idx + 2);
    c.g.add(g);
    return g;
  });
  c.mask = (mask) => {
    arms.forEach((a, i) => (a.visible = (mask & (1 << i)) !== 0));
  };
  return c;
}

// ---------------------------------------------------------------- bridge

function buildBridge(): Ctx {
  const c = ctx();
  const deck = new THREE.Group();
  c.g.add(deck);
  const wood = ['#a0703c', '#b07f48', '#96672f'].map((s) => mat(s));
  const rail = mat('#7a4f28');
  // Deck runs along Z by default.
  for (const x of [-0.2, 0.2]) box(deck, rail, 0.06, 0.04, 1.0, x, 0.02, 0);
  const n = 9;
  for (let i = 0; i < n; i++) {
    const z = -0.45 + (i * 0.9) / (n - 1);
    box(deck, wood[i % 3] ?? rail, 0.6, 0.025, 0.095, 0, 0.055, z);
  }
  for (const x of [-0.29, 0.29]) {
    box(deck, rail, 0.035, 0.03, 0.98, x, 0.14, 0, false);
    for (const z of [-0.46, -0.15, 0.15, 0.46]) box(deck, rail, 0.045, 0.14, 0.045, x, 0.06, z);
  }
  c.mask = (mask) => {
    const ew = (mask & 10) !== 0 && (mask & 5) === 0;
    deck.rotation.y = ew ? Math.PI / 2 : 0;
  };
  return c;
}

// ---------------------------------------------------------------- snowman

function buildSnowman(): Ctx {
  const c = ctx();
  const snow = mat('#f7fbfd', { rough: 0.95 });
  const coal = mat('#2b2b30');
  ball(c.g, snow, 0.2, 0, 0.19, 0, true);
  ball(c.g, snow, 0.15, 0, 0.5, 0, true);
  ball(c.g, snow, 0.11, 0, 0.73, 0, true);
  for (const y of [0.45, 0.53, 0.6]) ball(c.g, coal, 0.016, 0, y, 0.145, false);
  for (const x of [-0.04, 0.04]) ball(c.g, coal, 0.014, x, 0.755, 0.098, false);
  // Carrot nose points to +Z.
  const nose = mesh(c.g, cylGeo(0.0, 0.022, 0.11, 6), mat('#ff8a2a'), 0, 0.725, 0.1, false);
  nose.rotation.x = Math.PI / 2;
  // Scarf with a hanging tail.
  const red = mat('#e0483f');
  cyl(c.g, red, 0.125, 0.135, 0.045, 0, 0.6, 0, 8);
  box(c.g, red, 0.05, 0.13, 0.025, 0.07, 0.48, 0.13);
  box(c.g, mat('#fff4de'), 0.05, 0.02, 0.026, 0.07, 0.52, 0.13, false);
  // Stick arms.
  const stick = mat('#6b4426');
  for (const s of [-1, 1]) {
    const a = box(c.g, stick, 0.26, 0.02, 0.02, s * 0.25, 0.54, 0, false);
    a.rotation.z = s * 0.55;
    const f = box(c.g, stick, 0.07, 0.016, 0.016, s * 0.35, 0.62, 0, false);
    f.rotation.z = -s * 0.5;
  }
  // Little top hat-free pom: tiny snow lump on the head.
  ball(c.g, snow, 0.03, 0.02, 0.83, 0, false, 0.6);
  return c;
}

// ---------------------------------------------------------------- cocoa stand

function buildCocoaStand(): Ctx {
  const c = ctx();
  const wood = mat(TILE_DEFS.cocoa_stand.color);
  const dark = mat(tint(TILE_DEFS.cocoa_stand.color, -0.1));
  const light = mat('#b98a5a');
  box(c.g, mat('#a88b6a'), 0.68, 0.03, 0.5, 0, 0, -0.04);
  box(c.g, dark, 0.56, 0.36, 0.04, 0, 0.03, -0.25);
  for (const s of [-1, 1]) {
    box(c.g, wood, 0.04, 0.36, 0.38, s * 0.28, 0.03, -0.08);
    box(c.g, light, 0.05, 0.4, 0.05, s * 0.29, 0.03, 0.14);
  }
  // Counter with planks.
  box(c.g, wood, 0.58, 0.14, 0.1, 0, 0.03, 0.14);
  box(c.g, light, 0.64, 0.025, 0.16, 0, 0.17, 0.14);
  for (const x of [-0.14, 0, 0.14]) box(c.g, dark, 0.012, 0.12, 0.012, x, 0.04, 0.195, false);
  // Striped awning.
  awning(c.g, 0, 0.45, 0.0, 0.7, 0.5, 0.22, '#c8443f', '#fff4de', 8);
  // Cocoa pot and mugs on the counter.
  cyl(c.g, mat('#5a3a2a'), 0.04, 0.05, 0.06, -0.17, 0.195, 0.14, 8);
  ball(c.g, mat('#7a4a30'), 0.036, -0.17, 0.26, 0.14, false, 0.5);
  for (const x of [0.04, 0.12]) {
    cyl(c.g, mat('#fff4de'), 0.026, 0.022, 0.04, x, 0.195, 0.15, 7);
    cyl(c.g, mat('#6b3f27'), 0.02, 0.02, 0.004, x, 0.232, 0.15, 7, false);
  }
  // Mug sign on the roof.
  box(c.g, dark, 0.2, 0.12, 0.02, 0, 0.5, 0.0);
  cyl(c.g, mat('#fff4de'), 0.032, 0.028, 0.06, 0, 0.52, 0.025, 8, false);
  const handle = mesh(c.g, geo('mugH', () => new THREE.TorusGeometry(0.016, 0.006, 4, 8)), mat('#fff4de'), 0.034, 0.55, 0.025, false);
  handle.rotation.y = Math.PI / 2;
  // Warm lantern at the back of the roof beside the chimney.
  ball(c.g, GLASS(), 0.018, -0.22, 0.4, 0.1, false);
  chimneyAt(c, 0.2, -0.17, 0.4, 0.68);
  return c;
}

// ---------------------------------------------------------------- beach hut

function buildBeachHut(): Ctx {
  const c = ctx();
  const body = TILE_DEFS.beach_hut.color;
  const bm = mat(body);
  const wood = mat('#c9a77a');
  const wd = 0.14; // stilt height
  const zc = -0.05;
  for (const x of [-0.25, 0.25]) for (const z of [-0.24, 0.12]) cyl(c.g, wood, 0.025, 0.03, wd, x, 0, z + 0.0, 6);
  box(c.g, wood, 0.6, 0.035, 0.46, 0, wd, zc);
  const y0 = wd + 0.035;
  const w = 0.46;
  const d = 0.36;
  const h = 0.28;
  box(c.g, bm, w, h, d, 0, y0, zc);
  // Painted vertical planks.
  const plank = mat(tint(body, 0.05));
  for (const x of [-0.15, 0, 0.15]) box(c.g, plank, 0.03, h - 0.02, 0.01, x - 0.08, y0 + 0.01, zc + d / 2 + 0.002, false);
  gableRoof(c.g, mat('#ff9e8a'), w + 0.12, d + 0.1, 0.17, 0, y0 + h, zc, false);
  const zf = zc + d / 2;
  // Striped door.
  box(c.g, mat(CREAM), 0.17, 0.2, 0.02, 0.1, y0, zf + 0.005, false);
  const stripeA = mat('#ff7f9a');
  const stripeB = mat('#fff4de');
  for (let i = 0; i < 3; i++) box(c.g, i % 2 === 0 ? stripeA : stripeB, 0.045, 0.19, 0.03, 0.1 + (i - 1) * 0.05, y0, zf + 0.012, false);
  windowAt(c.g, -0.12, y0 + 0.11, zf, 0.1, CREAM);
  // Porch step.
  box(c.g, wood, 0.24, 0.03, 0.1, 0.1, wd + 0.035, zf + 0.15);
  box(c.g, wood, 0.2, 0.05, 0.08, 0.1, 0.045, zf + 0.25);
  // Surfboard leaning on the side.
  const sb = box(c.g, mat('#ffd34d'), 0.05, 0.3, 0.012, -0.27, wd + 0.02, zf + 0.05, false);
  sb.rotation.z = -0.15;
  box(c.g, mat('#e0483f'), 0.01, 0.3, 0.014, -0.27, wd + 0.02, zf + 0.05, false).rotation.z = -0.15;
  return c;
}

// ---------------------------------------------------------------- lighthouse

function buildLighthouse(): Ctx {
  const c = ctx();
  const red = mat('#e0483f');
  const white = mat(TILE_DEFS.lighthouse.color);
  const rock = mat('#9a9890');
  cyl(c.g, mat('#bdb2a0'), 0.3, 0.33, 0.06, 0, 0, 0, 10);
  const rr = rng(33);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rr();
    ball(c.g, i % 2 ? rock : mat('#b0aea6'), 0.05 + rr() * 0.03, Math.cos(a) * 0.3, 0.05, Math.sin(a) * 0.3, false, 0.7);
  }
  const y0 = 0.06;
  const H = 0.9;
  const rAt = (y: number) => 0.2 - 0.08 * ((y - y0) / H);
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const ya = y0 + (H * i) / bands;
    const yb = y0 + (H * (i + 1)) / bands;
    cyl(c.g, i % 2 === 0 ? red : white, rAt(yb), rAt(ya), yb - ya, 0, ya, 0, 10);
  }
  const yt = y0 + H;
  // Gallery.
  cyl(c.g, mat('#4a4a52'), 0.18, 0.17, 0.03, 0, yt, 0, 10);
  const railM = mat('#3a3a42');
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    box(c.g, railM, 0.015, 0.07, 0.015, Math.cos(a) * 0.165, yt + 0.03, Math.sin(a) * 0.165, false);
  }
  const rail = mesh(c.g, geo('lhRail', () => new THREE.TorusGeometry(0.165, 0.007, 4, 12)), railM, 0, yt + 0.1, 0, false);
  rail.rotation.x = Math.PI / 2;
  // Lamp room.
  const lampMat = new THREE.MeshStandardMaterial({ color: '#fff0b8', emissive: '#ffd060', emissiveIntensity: 0.9, flatShading: true, roughness: 0.3 });
  c.own.push(lampMat);
  cyl(c.g, lampMat, 0.085, 0.085, 0.13, 0, yt + 0.03, 0, 8, false);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    box(c.g, railM, 0.012, 0.13, 0.012, Math.cos(a) * 0.088, yt + 0.03, Math.sin(a) * 0.088, false);
  }
  cyl(c.g, red, 0.0, 0.12, 0.11, 0, yt + 0.16, 0, 8);
  ball(c.g, mat('#fff4de'), 0.018, 0, yt + 0.28, 0);
  // Door and windows facing +Z.
  box(c.g, mat('#6b4426'), 0.07, 0.13, 0.03, 0, y0, rAt(y0 + 0.07) - 0.002, false);
  box(c.g, mat('#2f3a4a'), 0.035, 0.05, 0.02, 0, y0 + 0.4, rAt(y0 + 0.4) - 0.003, false);
  box(c.g, mat('#2f3a4a'), 0.03, 0.045, 0.02, 0, y0 + 0.65, rAt(y0 + 0.65) - 0.003, false);
  c.anim.push((_dt, t) => {
    lampMat.emissiveIntensity = 0.85 + Math.sin(t * 2.2) * 0.2;
  });
  return c;
}

// ---------------------------------------------------------------- road

function buildRoad(): Ctx {
  const c = ctx();
  const asphalt = mat(TILE_DEFS.road.color);
  const edge = mat(tint(TILE_DEFS.road.color, -0.08));
  const paint = mat('#f4d35e', { rough: 0.7 });
  const W = 0.5;
  const TH = 0.03;
  const center = new THREE.Group();
  c.g.add(center);
  box(center, edge, W + 0.04, TH - 0.008, W + 0.04, 0, 0, 0, false);
  box(center, asphalt, W, TH, W, 0, 0, 0, false);
  box(center, paint, 0.03, 0.006, 0.07, 0, TH, 0, false);
  const dirs: Array<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const arms: THREE.Group[] = dirs.map(([dx, dz]) => {
    const g = new THREE.Group();
    const along = dx !== 0;
    const len = 0.25 + 0.0;
    const mid = 0.25 + len / 2;
    box(g, edge, along ? len : W + 0.04, TH - 0.008, along ? W + 0.04 : len, dx * mid, 0, dz * mid, false);
    box(g, asphalt, along ? len : W, TH, along ? W : len, dx * mid, 0, dz * mid, false);
    // Dashed center line: dashes at 0.16 and 0.4 from the cell center.
    for (const d of [0.16, 0.4]) box(g, paint, along ? 0.09 : 0.03, 0.006, along ? 0.03 : 0.09, dx * d, TH, dz * d, false);
    c.g.add(g);
    return g;
  });
  c.mask = (mask) => {
    arms.forEach((a, i) => (a.visible = (mask & (1 << i)) !== 0));
    // Lone dash only when no arm, so a straight road keeps an even rhythm.
    center.children[2]!.visible = mask === 0;
  };
  return c;
}

// ---------------------------------------------------------------- public API

export function createTile(type: TileType, biome: Biome): TileVisual {
  let c: Ctx;
  switch (type) {
    case 'blue_cottage': c = buildBlue(); break;
    case 'red_cottage': c = buildRed(); break;
    case 'yellow_cottage': c = buildYellow(); break;
    case 'retriever_house': c = buildRetriever(); break;
    case 'bakery': c = buildBakery(); break;
    case 'flower_shop': c = buildFlowerShop(); break;
    case 'dog_park': c = buildDogPark(); break;
    case 'fountain': c = buildFountain(); break;
    case 'oak_tree': c = buildOak(biome); break;
    case 'pine_tree': c = buildPine(biome); break;
    case 'pond': c = buildPond(); break;
    case 'flowerbed': c = buildFlowerbed(); break;
    case 'stone_path': c = buildPath(); break;
    case 'wooden_bridge': c = buildBridge(); break;
    case 'snowman': c = buildSnowman(); break;
    case 'cocoa_stand': c = buildCocoaStand(); break;
    case 'beach_hut': c = buildBeachHut(); break;
    case 'lighthouse': c = buildLighthouse(); break;
    case 'road': c = buildRoad(); break;
    default: c = ctx();
  }
  return finish(c);
}

/** River water for one river-terrain cell; mask (N=1, E=2, S=4, W=8) marks river neighbors for banks. */
export function createRiverCell(biome: Biome, mask: number): TileVisual {
  const c = ctx();
  const SEG = 6;
  const g = new THREE.PlaneGeometry(1, 1, SEG, SEG).rotateX(-Math.PI / 2);
  c.own.push(g);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const base = new Float32Array(pos.array.length);
  base.set(pos.array as Float32Array);
  const wm = new THREE.MeshStandardMaterial({ color: biome.river, flatShading: true, transparent: true, opacity: 0.88, roughness: 0.25 });
  c.own.push(wm);
  // The island top is solid, so the river surface sits just above the grass (ripple stays above y 0).
  const water = mesh(c.g, g, wm, 0, 0.028, 0, false);
  water.receiveShadow = true;
  box(c.g, mat(tint(biome.river, -0.18)), 1, 0.12, 1, 0, -0.34, 0, false);
  const sand = mat('#e8d6a2');
  const banks: THREE.Group[] = [];
  const dirs: Array<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const r = rng(Math.floor(biome.river.length * 31 + 7));
  for (const [dx, dz] of dirs) {
    const bg = new THREE.Group();
    const along = dx === 0;
    box(bg, sand, along ? 1 : 0.08, 0.055, along ? 0.08 : 1, dx * 0.46, 0, dz * 0.46);
    for (let i = 0; i < 2; i++) {
      const o = (i === 0 ? -0.22 : 0.2) + (r() - 0.5) * 0.08;
      ball(bg, mat('#bfb39a'), 0.022 + r() * 0.012, dx * 0.4 + (along ? o : 0), 0.05, dz * 0.4 + (along ? 0 : o), false, 0.7);
    }
    c.g.add(bg);
    banks.push(bg);
  }
  const TAU = Math.PI * 2;
  c.anim.push((_dt, t) => {
    const arr = pos.array as Float32Array;
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3] ?? 0;
      const z = base[i * 3 + 2] ?? 0;
      arr[i * 3 + 1] = Math.sin(x * TAU + t * 1.4) * 0.011 + Math.cos(z * TAU * 1 - t * 1.1 + x * TAU) * 0.01;
    }
    pos.needsUpdate = true;
  });
  c.mask = (m) => {
    banks.forEach((b, i) => (b.visible = (m & (1 << i)) === 0));
  };
  c.mask(mask);
  const v = finish(c);
  v.setMask(mask);
  return v;
}

/** Height of a hill's flat top above the ground. Tiles placed on a hill are lifted by this much. */
export const HILL_HEIGHT = 0.42;

function hillGeometry(mask: number): THREE.BufferGeometry {
  const inset = 0.14;
  const hasN = (mask & 1) !== 0;
  const hasE = (mask & 2) !== 0;
  const hasS = (mask & 4) !== 0;
  const hasW = (mask & 8) !== 0;
  const x0 = hasW ? -0.5 : -0.5 + inset;
  const x1 = hasE ? 0.5 : 0.5 - inset;
  const z0 = hasN ? -0.5 : -0.5 + inset;
  const z1 = hasS ? 0.5 : 0.5 - inset;
  const yb = -0.02;
  const T: Array<[number, number, number]> = [[x0, HILL_HEIGHT, z0], [x1, HILL_HEIGHT, z0], [x1, HILL_HEIGHT, z1], [x0, HILL_HEIGHT, z1]];
  const B: Array<[number, number, number]> = [[-0.5, yb, -0.5], [0.5, yb, -0.5], [0.5, yb, 0.5], [-0.5, yb, 0.5]];
  const pos: number[] = [];
  const tri = (p: number[], q: number[], r: number[], out: number[]) => {
    const ax = q[0]! - p[0]!, ay = q[1]! - p[1]!, az = q[2]! - p[2]!;
    const bx = r[0]! - p[0]!, by = r[1]! - p[1]!, bz = r[2]! - p[2]!;
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const flip = nx * out[0]! + ny * out[1]! + nz * out[2]! < 0;
    pos.push(...p, ...(flip ? r : q), ...(flip ? q : r));
  };
  const up = [0, 1, 0];
  tri(T[0]!, T[3]!, T[2]!, up);
  tri(T[0]!, T[2]!, T[1]!, up);
  const topVerts = pos.length / 3;
  const sides: Array<[boolean, number, number, number[]]> = [
    [hasN, 0, 1, [0, 0.3, -1]],
    [hasE, 1, 2, [1, 0.3, 0]],
    [hasS, 2, 3, [0, 0.3, 1]],
    [hasW, 3, 0, [-1, 0.3, 0]],
  ];
  for (const [has, a, b, out] of sides) {
    if (has) continue;
    tri(B[a]!, B[b]!, T[b]!, out);
    tri(B[a]!, T[b]!, T[a]!, out);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.addGroup(0, topVerts, 0);
  g.addGroup(topVerts, pos.length / 3 - topVerts, 1);
  return g;
}

/** Raised grassy mound for one hill-terrain cell; mask (N=1, E=2, S=4, W=8) marks hill neighbors so ridges merge. */
export function createHillCell(biome: Biome, mask: number): TileVisual {
  const c = ctx();
  // Hills must read as raised ground at a glance: a distinct top (blue ice in Frost Hollow, sand dunes
  // in Saltwind Cove, a lighter meadow elsewhere) over earthy sides.
  const topColor = biome.id === 'frost_hollow' ? '#bcd9ea' : biome.id === 'saltwind_cove' ? '#ecd59c' : tint(biome.grass, 0.12);
  const top = mat(topColor);
  const side = mat(biome.id === 'frost_hollow' ? '#7f939f' : biome.id === 'saltwind_cove' ? '#cfae6c' : tint(biome.earth, 0.08));
  const body = new THREE.Mesh(hillGeometry(mask), [top, side]);
  body.castShadow = true;
  body.receiveShadow = true;
  c.g.add(body);
  c.own.push({ dispose: () => body.geometry.dispose() });
  // One rock per side, shown only on open (sloped) edges.
  const rr = rng(Math.floor(biome.grass.length * 17 + 3));
  const rockM = mat('#b4ada0');
  const rocks: THREE.Mesh[] = [];
  const spots: Array<[number, number]> = [[0.15, -0.44], [0.44, -0.12], [-0.12, 0.44], [-0.44, 0.1]];
  for (const [x, z] of spots) {
    const m = ball(c.g, rockM, 0.04 + rr() * 0.03, x, 0.1, z, false, 0.7);
    m.rotation.y = rr() * 3;
    rocks.push(m);
  }
  c.mask = (m) => {
    body.geometry.dispose();
    body.geometry = hillGeometry(m);
    rocks.forEach((r, i) => (r.visible = (m & (1 << i)) === 0));
  };
  const v = finish(c);
  v.setMask(mask);
  return v;
}

/** Small wooden sign with text, for the retriever_house name plate. Local origin at the sign's foot. */
export function createNameSign(text: string): THREE.Group {
  const g = new THREE.Group();
  const post = mat('#8a5a35');
  box(g, post, 0.03, 0.2, 0.03, 0, 0, 0);
  box(g, mat('#d9a866'), 0.35, 0.15, 0.02, 0, 0.16, 0.0);
  box(g, mat('#a8743b'), 0.37, 0.012, 0.024, 0, 0.31, 0, false);
  const cv = document.createElement('canvas');
  cv.width = 280;
  cv.height = 120;
  const cx = cv.getContext('2d');
  if (cx) {
    cx.clearRect(0, 0, cv.width, cv.height);
    cx.textAlign = 'center';
    cx.textBaseline = 'middle';
    let size = 72;
    const face = (s: number) => `800 ${s}px Fredoka, "Arial Rounded MT Bold", sans-serif`;
    cx.font = face(size);
    while (size > 18 && cx.measureText(text).width > cv.width - 24) {
      size -= 4;
      cx.font = face(size);
    }
    cx.lineJoin = 'round';
    cx.lineWidth = 6;
    cx.strokeStyle = '#f6e0b4';
    cx.strokeText(text, cv.width / 2, cv.height / 2 + 4);
    cx.fillStyle = '#5a3516';
    cx.fillText(text, cv.width / 2, cv.height / 2 + 4);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const pm = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9 });
  const pg = new THREE.PlaneGeometry(0.33, 0.33 * (cv.height / cv.width));
  const plane = new THREE.Mesh(pg, pm);
  // Board spans y 0.16..0.31, plane centered on it, just in front of the face.
  plane.position.set(0, 0.235, 0.0115);
  g.add(plane);
  g.userData['dispose'] = () => {
    tex.dispose();
    pm.dispose();
    pg.dispose();
  };
  return g;
}

// Keep BIOMES referenced for callers that want a default biome.
export const DEFAULT_BIOME: Biome = BIOMES.clover_meadow;
