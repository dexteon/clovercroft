import * as THREE from 'three';
import type { Cell, VictoryRoute } from '../engine/types';

type State = 'idle' | 'walk' | 'pause' | 'zoom' | 'sit';

const TROT = 1.4; // cells per second
const PAUSE_TIME = 1.5;
const ZOOM_RATE = 5; // radians per second along the figure-eight
const ZOOM_LOOPS = 2.5;
const ZOOM_R = 0.3;
const TAU = Math.PI * 2;

const lerpAngle = (a: number, b: number, k: number): number => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * Math.min(1, k);
};

export class RetrieverAgent {
  /** Add this to the scene. Hidden until start(). */
  readonly group = new THREE.Group();
  /** Called each time the dog barks. */
  onBark: (() => void) | null = null;

  private readonly toWorld: (c: Cell) => THREE.Vector3;
  private readonly dog = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly tail = new THREE.Group();
  private readonly legs: THREE.Group[] = []; // FL, FR, HL, HR
  private readonly heart: THREE.Mesh;

  private state: State = 'idle';
  private t = 0;
  private clock = 0;
  private legPhase = 0;
  private sitAmt = 0;
  private pts: THREE.Vector3[] = [];
  private pauses = new Set<number>();
  private idx = 0;
  private segT = 0;
  private unit = 1;
  private hasPark = false;
  private center = new THREE.Vector3();
  private zoomFrom = new THREE.Vector3();
  private barks = 0;
  private heartT = 9;

  /** cellToWorld maps a grid cell to its world-space center at ground level (y = 0). */
  constructor(cellToWorld: (c: Cell) => THREE.Vector3) {
    this.toWorld = cellToWorld;
    const mat = (color: number) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85 });
    const gold = mat(0xe6a145), cream = mat(0xf5deb3), dark = mat(0x2a1a14), red = mat(0xc9372c);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const sph = (r: number) => new THREE.IcosahedronGeometry(r, 1);

    add(this.body, new THREE.BoxGeometry(0.17, 0.16, 0.26), gold, 0, 0.21, -0.02);
    add(this.body, sph(0.085), gold, 0, 0.21, -0.14);
    add(this.body, sph(0.09), cream, 0, 0.19, 0.1);
    const collar = add(this.body, new THREE.TorusGeometry(0.088, 0.013, 6, 14), red, 0, 0.21, 0.1);
    collar.scale.set(1, 0.95, 1);

    this.head.position.set(0, 0.27, 0.12);
    this.body.add(this.head);
    add(this.head, sph(0.078), gold, 0, 0.01, 0.05);
    add(this.head, new THREE.BoxGeometry(0.07, 0.05, 0.075), cream, 0, -0.015, 0.115);
    add(this.head, sph(0.017), dark, 0, 0.007, 0.155);
    for (const s of [-1, 1]) {
      add(this.head, sph(0.012), dark, s * 0.035, 0.035, 0.11);
      const ear = new THREE.Group();
      ear.position.set(s * 0.07, 0.07, 0.04);
      ear.rotation.z = s * 0.35;
      add(ear, new THREE.BoxGeometry(0.03, 0.08, 0.055), gold, s * 0.008, -0.035, 0);
      this.head.add(ear);
    }

    this.tail.position.set(0, 0.27, -0.15);
    this.tail.rotation.x = -0.6;
    add(this.tail, sph(0.045), gold, 0, 0.02, -0.07).scale.set(1, 1, 2.2);
    this.body.add(this.tail);

    const legGeo = new THREE.BoxGeometry(0.05, 0.14, 0.05);
    const pawGeo = new THREE.BoxGeometry(0.054, 0.03, 0.065);
    for (const [x, z] of [[-0.06, 0.07], [0.06, 0.07], [-0.06, -0.1], [0.06, -0.1]] as const) {
      const leg = new THREE.Group();
      leg.position.set(x, 0.14, z);
      add(leg, legGeo, gold, 0, -0.07, 0);
      add(leg, pawGeo, cream, 0, -0.125, 0.005);
      this.body.add(leg);
      this.legs.push(leg);
    }

    const hs = new THREE.Shape();
    hs.moveTo(0, -0.5);
    hs.bezierCurveTo(-0.9, 0.1, -0.5, 0.75, 0, 0.3);
    hs.bezierCurveTo(0.5, 0.75, 0.9, 0.1, 0, -0.5);
    const heartGeo = new THREE.ExtrudeGeometry(hs, { depth: 0.2, bevelEnabled: false });
    heartGeo.translate(0, 0, -0.1);
    this.heart = new THREE.Mesh(heartGeo, new THREE.MeshBasicMaterial({ color: 0xff5a7a, transparent: true }));
    this.heart.visible = false;
    this.dog.add(this.heart);

    this.dog.add(this.body);
    this.group.add(this.dog);
    this.group.visible = false;
  }

  /** Begin the victory lap. route may be null (then the dog does zoomies near `fallback`). */
  start(route: VictoryRoute | null, fallback: Cell): void {
    this.reset();
    const cells = route && route.cells.length > 0 ? route.cells : [fallback];
    this.pts = cells.map((c) => this.toWorld(c).clone());
    this.pauses = new Set(route ? route.pauses : []);
    this.hasPark = !!route && route.park !== null;
    this.unit = this.pts.length > 1 ? Math.max(0.01, this.pts[0].distanceTo(this.pts[1])) : 1;
    this.dog.position.copy(this.pts[0]);
    if (this.pts.length > 1) this.dog.rotation.y = Math.atan2(this.pts[1].x - this.pts[0].x, this.pts[1].z - this.pts[0].z);
    this.group.visible = true;
    if (!route) {
      this.beginZoom(this.pts[0]);
    } else {
      if (route.park) this.center.copy(this.toWorld(route.park));
      this.arrive();
    }
  }

  update(dt: number): void {
    if (this.state === 'idle') return;
    dt = Math.min(Math.max(dt, 0), 0.1);
    this.t += dt;
    this.clock += dt;
    this.heartT += dt;
    const pos = this.dog.position;
    let gait = 0, wagF = 5, wagA = 0.25, bob = 0, hop = 0;
    const sitGoal = this.state === 'sit' ? 1 : 0;
    this.sitAmt += (sitGoal - this.sitAmt) * Math.min(1, dt * 6);

    if (this.state === 'walk') {
      const a = this.pts[this.idx], b = this.pts[this.idx + 1];
      const len = Math.max(0.001, a.distanceTo(b));
      this.segT += (TROT * this.unit * dt) / len;
      gait = 1;
      if (this.segT >= 1) {
        this.idx++;
        this.segT = 0;
        pos.copy(b);
        this.arrive();
      } else {
        pos.lerpVectors(a, b, this.segT);
        this.dog.rotation.y = lerpAngle(this.dog.rotation.y, Math.atan2(b.x - a.x, b.z - a.z), dt * 10);
      }
    } else if (this.state === 'pause') {
      wagF = 18; wagA = 0.6;
      const u = (this.t - 0.3) / 0.5;
      if (u > 0 && u < 1) hop = 0.1 * Math.sin(u * Math.PI);
      if (this.t >= PAUSE_TIME) {
        if (this.idx >= this.pts.length - 1) this.finishRoute();
        else this.state = 'walk';
      }
    } else if (this.state === 'zoom') {
      gait = 1.5; wagF = 16; wagA = 0.6;
      const a = this.t * ZOOM_RATE;
      const px = this.center.x + ZOOM_R * Math.sin(a);
      const pz = this.center.z + ZOOM_R * 0.6 * Math.sin(2 * a);
      const dx = Math.cos(a), dz = 1.2 * Math.cos(2 * a);
      const k = Math.min(1, this.t / 0.5);
      const s = k * k * (3 - 2 * k);
      pos.set(this.zoomFrom.x + (px - this.zoomFrom.x) * s, 0, this.zoomFrom.z + (pz - this.zoomFrom.z) * s);
      this.dog.rotation.y = lerpAngle(this.dog.rotation.y, Math.atan2(dx, dz), dt * 12);
      if (this.barks < 1 && this.t > 0.8) this.bark();
      if (this.barks < 2 && this.t > 2.6) this.bark();
      if (a >= ZOOM_LOOPS * TAU) {
        this.state = 'sit';
        this.t = 0;
        pos.y = 0;
      }
    } else {
      wagF = 3.5; wagA = 0.4;
    }

    this.legPhase += dt * 11 * gait;
    const swing = gait > 0 ? 0.7 * Math.min(1.3, gait) : 0;
    const sit = this.sitAmt;
    this.legs[0].rotation.x = Math.sin(this.legPhase) * swing + 0.45 * sit;
    this.legs[3].rotation.x = Math.sin(this.legPhase) * swing * (1 - sit) - 1.3 * sit;
    this.legs[1].rotation.x = Math.sin(this.legPhase + Math.PI) * swing + 0.45 * sit;
    this.legs[2].rotation.x = Math.sin(this.legPhase + Math.PI) * swing * (1 - sit) - 1.3 * sit;
    if (gait > 0) bob = Math.abs(Math.sin(this.legPhase)) * 0.025 * gait;
    this.body.position.y = bob + hop - 0.03 * sit;
    this.body.rotation.x = -0.4 * sit;
    this.tail.rotation.y = Math.sin(this.clock * wagF) * wagA;
    const bark = this.t < 0.15 && this.barks > 0 ? Math.sin((this.t / 0.15) * Math.PI) : 0;
    this.head.rotation.x = -0.35 * bark + 0.25 * sit;

    const ht = this.heartT;
    if (ht < 1.1) {
      const k = ht / 1.1;
      this.heart.visible = true;
      this.heart.position.set(0, 0.5 + 0.18 * k, 0);
      this.heart.scale.setScalar(0.1 * Math.min(1, ht * 6) * (1 + 0.15 * Math.sin(ht * 10)));
      this.heart.rotation.y = ht * 3;
      (this.heart.material as THREE.MeshBasicMaterial).opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    } else {
      this.heart.visible = false;
    }
  }

  stop(): void {
    this.reset();
    this.group.visible = false;
  }

  dispose(): void {
    this.stop();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      }
    });
    this.group.removeFromParent();
  }

  private reset(): void {
    this.state = 'idle';
    this.t = this.clock = this.legPhase = this.sitAmt = this.segT = 0;
    this.idx = this.barks = 0;
    this.heartT = 9;
    this.heart.visible = false;
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    this.legs.forEach((l) => l.rotation.set(0, 0, 0));
    this.dog.rotation.set(0, 0, 0);
  }

  /** Called on reaching pts[idx] (also at start): pause here, finish, or keep walking. */
  private arrive(): void {
    if (this.pauses.has(this.idx)) {
      this.state = 'pause';
      this.t = 0;
      this.heartT = 0;
      this.bark();
    } else if (this.idx >= this.pts.length - 1) this.finishRoute();
    else this.state = 'walk';
  }

  private finishRoute(): void {
    if (this.hasPark) this.beginZoom(this.center);
    else {
      this.state = 'sit';
      this.t = 0;
    }
  }

  private beginZoom(center: THREE.Vector3): void {
    this.center.copy(center);
    this.zoomFrom.copy(this.dog.position);
    this.state = 'zoom';
    this.t = 0;
    this.barks = 0;
  }

  private bark(): void {
    this.barks++;
    this.onBark?.();
  }
}
