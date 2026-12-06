import * as THREE from 'three';
import type { Cell } from '../../engine/types';

export function disposeObject(o: THREE.Object3D): void {
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const x of Array.isArray(mat) ? mat : [mat]) {
      const map = (x as THREE.MeshBasicMaterial).map;
      if (map) map.dispose();
      x.dispose();
    }
  });
}

/** Rings of white puffs that expand and fade. */
export class DustBursts {
  readonly group = new THREE.Group();
  private readonly geo = new THREE.SphereGeometry(0.07, 8, 6);
  private bursts: { meshes: THREE.Mesh[]; age: number }[] = [];
  private static readonly DUR = 0.5;

  spawn(pos: THREE.Vector3): void {
    const meshes: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false });
      const m = new THREE.Mesh(this.geo, mat);
      m.position.copy(pos);
      m.userData.angle = (i / 8) * Math.PI * 2;
      m.userData.base = pos.clone();
      meshes.push(m);
      this.group.add(m);
    }
    this.bursts.push({ meshes, age: 0 });
  }

  update(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      const u = Math.min(b.age / DustBursts.DUR, 1);
      const ease = 1 - (1 - u) * (1 - u);
      const radius = 0.22 + 0.4 * ease;
      for (const m of b.meshes) {
        const a = m.userData.angle as number;
        const base = m.userData.base as THREE.Vector3;
        m.position.set(base.x + Math.cos(a) * radius, base.y + 0.04 + 0.1 * ease, base.z + Math.sin(a) * radius);
        m.scale.setScalar(1 + 0.8 * ease);
        (m.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - u);
      }
      if (u >= 1) {
        for (const m of b.meshes) {
          this.group.remove(m);
          (m.material as THREE.Material).dispose();
        }
        this.bursts.splice(i, 1);
      }
    }
  }

  dispose(): void {
    for (const b of this.bursts) for (const m of b.meshes) (m.material as THREE.Material).dispose();
    this.bursts = [];
    this.geo.dispose();
  }
}

/** Pulsing gold rings (clue highlight) and a bobbing hint marker. */
export class CellMarkers {
  readonly group = new THREE.Group();
  private readonly ringGeo = new THREE.TorusGeometry(0.44, 0.032, 8, 48).rotateX(Math.PI / 2);
  private readonly diamondGeo = new THREE.OctahedronGeometry(0.17, 0);
  private readonly hlMat = new THREE.MeshBasicMaterial({ color: 0xe6a145, transparent: true, opacity: 0.8, depthWrite: false });
  private readonly hintMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthWrite: false });
  private readonly diamondMat = new THREE.MeshBasicMaterial({ color: 0xffc933 });
  private rings: THREE.Mesh[] = [];
  private hint: THREE.Group | null = null;
  private hintDiamond: THREE.Mesh | null = null;
  private hintRing: THREE.Mesh | null = null;
  private readonly toWorld: (c: Cell) => THREE.Vector3;

  constructor(toWorld: (c: Cell) => THREE.Vector3) {
    this.toWorld = toWorld;
  }

  setHighlights(cells: Cell[]): void {
    for (const r of this.rings) this.group.remove(r);
    this.rings = cells.map((c) => {
      const m = new THREE.Mesh(this.ringGeo, this.hlMat);
      m.position.copy(this.toWorld(c));
      m.position.y += 0.02;
      this.group.add(m);
      return m;
    });
  }

  setHint(cell: Cell | null): void {
    if (this.hint) {
      this.group.remove(this.hint);
      this.hint = null;
      this.hintDiamond = null;
      this.hintRing = null;
    }
    if (!cell) return;
    const g = new THREE.Group();
    g.position.copy(this.toWorld(cell));
    const ring = new THREE.Mesh(this.ringGeo, this.hintMat);
    ring.position.y += 0.025;
    ring.scale.setScalar(0.85);
    const diamond = new THREE.Mesh(this.diamondGeo, this.diamondMat);
    diamond.scale.y = 1.6;
    g.add(ring, diamond);
    this.group.add(g);
    this.hint = g;
    this.hintDiamond = diamond;
    this.hintRing = ring;
  }

  update(t: number): void {
    this.hlMat.opacity = 0.55 + 0.35 * Math.sin(t * 4);
    const s = 1 + 0.07 * Math.sin(t * 4);
    for (const r of this.rings) r.scale.setScalar(s);
    if (this.hintDiamond && this.hintRing) {
      this.hintDiamond.position.y = 1.15 + 0.12 * Math.sin(t * 3);
      this.hintDiamond.rotation.y = t * 2;
      this.hintRing.scale.setScalar(0.85 + 0.12 * (0.5 + 0.5 * Math.sin(t * 3)));
      this.hintMat.opacity = 0.6 + 0.3 * Math.sin(t * 3);
    }
  }

  dispose(): void {
    this.ringGeo.dispose();
    this.diamondGeo.dispose();
    this.hlMat.dispose();
    this.hintMat.dispose();
    this.diamondMat.dispose();
  }
}

/** Flat translucent squares over cells: green where the selected tile fits, red where it breaks a clue. */
export class AllowedTint {
  readonly group = new THREE.Group();
  private readonly geo = new THREE.PlaneGeometry(0.88, 0.88).rotateX(-Math.PI / 2);
  private readonly okMat = new THREE.MeshBasicMaterial({ color: 0x5fd36a, transparent: true, opacity: 0.4, depthWrite: false });
  private readonly badMat = new THREE.MeshBasicMaterial({ color: 0xe0564f, transparent: true, opacity: 0.4, depthWrite: false });
  private meshes: THREE.Mesh[] = [];
  private readonly toWorld: (c: Cell) => THREE.Vector3;

  constructor(toWorld: (c: Cell) => THREE.Vector3) {
    this.toWorld = toWorld;
  }

  set(ok: Cell[], bad: Cell[]): void {
    for (const m of this.meshes) this.group.remove(m);
    this.meshes = [];
    const add = (cells: Cell[], mat: THREE.Material) => {
      for (const c of cells) {
        const m = new THREE.Mesh(this.geo, mat);
        m.position.copy(this.toWorld(c));
        m.position.y += 0.03;
        m.renderOrder = 1;
        this.group.add(m);
        this.meshes.push(m);
      }
    };
    add(ok, this.okMat);
    add(bad, this.badMat);
  }

  dispose(): void {
    this.set([], []);
    this.geo.dispose();
    this.okMat.dispose();
    this.badMat.dispose();
  }
}

interface Puff {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  vel: THREE.Vector3;
  age: number;
  life: number;
  base: number;
  active: boolean;
}

/** Pooled chimney smoke. */
export class Smoke {
  readonly group = new THREE.Group();
  private readonly geo = new THREE.IcosahedronGeometry(0.5, 0);
  private readonly pool: Puff[] = [];
  private emitters: THREE.Vector3[] = [];
  private running = false;
  private acc = 0;

  constructor(poolSize = 80) {
    for (let i = 0; i < poolSize; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0xeceff1, roughness: 1, flatShading: true, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.pool.push({ mesh, mat, vel: new THREE.Vector3(), age: 0, life: 2.5, base: 0.1, active: false });
    }
  }

  start(emitters: THREE.Vector3[]): void {
    this.emitters = emitters;
    this.running = true;
    this.acc = 0.35;
  }

  stop(): void {
    this.running = false;
    for (const p of this.pool) {
      p.active = false;
      p.mesh.visible = false;
    }
  }

  private emit(from: THREE.Vector3): void {
    const p = this.pool.find((x) => !x.active);
    if (!p) return;
    p.active = true;
    p.age = 0;
    p.life = 2.3 + Math.random() * 0.4;
    p.base = 0.12 + Math.random() * 0.06;
    p.vel.set((Math.random() - 0.3) * 0.12 + 0.05, 0.32 + Math.random() * 0.1, (Math.random() - 0.5) * 0.1);
    p.mesh.position.copy(from);
    p.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    p.mesh.visible = true;
  }

  update(dt: number): void {
    if (this.running) {
      this.acc += dt;
      while (this.acc >= 0.35) {
        this.acc -= 0.35;
        for (const e of this.emitters) this.emit(e);
      }
    }
    for (const p of this.pool) {
      if (!p.active) continue;
      p.age += dt;
      const u = p.age / p.life;
      if (u >= 1) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.addScaledVector(p.vel, dt);
      // grow, then shrink
      const s = p.base * (0.5 + 2.2 * Math.sin(Math.PI * Math.pow(u, 0.7)));
      p.mesh.scale.setScalar(Math.max(s, 0.001));
      p.mat.opacity = 0.75 * (1 - u) * Math.min(1, u * 8);
    }
  }

  dispose(): void {
    this.geo.dispose();
    for (const p of this.pool) p.mat.dispose();
  }
}
