import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  BIOMES,
  ROTATION_Y,
  TILE_DEFS,
  type Biome,
  type Cell,
  type Grid,
  type IslandSceneAPI,
  type Level,
  type Rotation,
  type SceneCallbacks,
  type TileType,
  type VictoryRoute,
} from '../engine/types';
import { pathMask, pondMask, riverMask } from '../engine/autoTile';
import { HILL_HEIGHT, createHillCell, createNameSign, createRiverCell, createTile, type TileVisual } from './TileFactory';
import { RetrieverAgent } from './RetrieverAgent';
import { GridRaycaster, cellToWorldPos } from './GridRaycaster';
import { buildIslandBase, type IslandBase } from './fx/IslandBase';
import { createSunSky, type SunSky } from './fx/SunSky';
import { AllowedTint, CellMarkers, DustBursts, Smoke, disposeObject } from './fx/Effects';

type Anim =
  | { kind: 'drop'; t: number; dust: boolean }
  | { kind: 'out'; t: number }
  | { kind: 'rot'; t: number; from: number; to: number };

interface TileEntry {
  type: TileType;
  rotation: Rotation;
  holder: THREE.Group;
  visual: TileVisual;
  sign: THREE.Group | null;
  anim: Anim | null;
}

interface Ghost {
  visual: TileVisual;
  base: Map<THREE.Material, THREE.Color>;
  mats: THREE.Material[];
}

type TintableMat = THREE.Material & { color?: THREE.Color };

const TAU = Math.PI * 2;
const DROP_FALL = 0.2;
const DROP_TOTAL = 0.45;
const POP_OUT = 0.18;
const ROT_TIME = 0.25;
const CLICK_SLOP = 6;
const RED = new THREE.Color('#ff6b6b');

const key = (c: Cell): string => `${c.row},${c.col}`;

export class IslandScene implements IslandSceneAPI {
  onBark?: () => void;

  private readonly container: HTMLElement;
  private readonly callbacks: SceneCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly controls: OrbitControls;
  private readonly raycaster: GridRaycaster;
  private readonly resizeObs: ResizeObserver;
  private readonly sun: THREE.DirectionalLight;
  private readonly hemi = new THREE.HemisphereLight(0xcfe8ff, 0x7cb342, 0.9);
  private sunSky: SunSky | null = null;
  private readonly sunPos = new THREE.Vector3(-6, 12, 8);
  private readonly root = new THREE.Group();
  private readonly tileRoot = new THREE.Group();
  private readonly dust = new DustBursts();
  private readonly markers: CellMarkers;
  private readonly smoke = new Smoke();
  private readonly allowed: AllowedTint;
  private hintGhost: Ghost | null = null;
  private hintGhostBaseY = 0;

  private size = 5;
  private biome: Biome = BIOMES.clover_meadow;
  private base: IslandBase | null = null;
  private tiles = new Map<string, TileEntry>();
  private dying: TileEntry[] = [];
  private riverCells: TileVisual[] = [];
  private dogName = 'Buddy';
  private ghosts = new Map<TileType, Ghost>();
  private activeGhost: Ghost | null = null;
  private ghostBaseY = 0;
  /** Terrain of the loaded level, so tiles and ghosts on hills sit on top of the mound. */
  private terrain: Grid['terrain'] = [];

  private retriever: RetrieverAgent | null = null;
  private victory = false;
  private freeOrbit = false;
  private saved: { pos: THREE.Vector3; zoom: number; target: THREE.Vector3 } | null = null;
  private victoryZoom = 1;

  private raf = 0;
  private lastTime = 0;
  private elapsed = 0;
  private disposed = false;
  private lastHover: string | null = null;
  private downPos: { x: number; y: number; id: number } | null = null;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = r;
    const dom = r.domElement;
    dom.style.display = 'block';
    dom.style.width = '100%';
    dom.style.height = '100%';
    container.appendChild(dom);

    this.camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
    this.camera.zoom = 1;

    this.controls = new OrbitControls(this.camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minPolarAngle = Math.PI / 6;
    this.controls.maxPolarAngle = Math.PI / 2.6;
    this.controls.minZoom = 0.6;
    this.controls.maxZoom = 2.4;
    this.controls.enablePan = false;
    this.controls.autoRotateSpeed = 1.2;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: null };

    this.raycaster = new GridRaycaster(this.camera, dom, this.size);
    this.markers = new CellMarkers((c) => cellToWorldPos(c, this.size).setY(this.liftAt(c)));

    // Lights
    this.scene.add(this.hemi);
    this.scene.add(new THREE.AmbientLight(0xfff3e0, 0.25));
    const sun = new THREE.DirectionalLight(0xffd9a0, 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    this.sun = sun;
    this.scene.add(sun, sun.target);

    this.allowed = new AllowedTint((c) => cellToWorldPos(c, this.size).setY(this.liftAt(c)));
    this.root.add(this.tileRoot, this.allowed.group, this.dust.group, this.markers.group, this.smoke.group);
    this.scene.add(this.root);

    this.frame();
    this.resetCamera();
    this.resize();

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerleave', this.onPointerLeave);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('contextmenu', this.onContextMenu);

    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---------- public API ----------

  loadLevel(level: Level, grid: Grid): void {
    if (this.victory) this.stopVictory();
    this.clearAll();
    this.size = grid.size;
    this.biome = BIOMES[level.biome];
    this.raycaster.setSize(this.size);
    this.disposeGhosts();
    this.markers.setHighlights([]);
    this.markers.setHint(null);
    this.clearHintGhost();
    this.allowed.set([], []);

    this.base = buildIslandBase(this.size, this.biome);
    this.root.add(this.base.group);
    this.terrain = grid.terrain;
    this.raycaster.setRaised((c) => this.liftAt(c) > 0, HILL_HEIGHT);
    this.buildRiver(grid);

    for (let row = 0; row < grid.size; row++) {
      for (let col = 0; col < grid.size; col++) {
        const t = grid.cells[row][col];
        if (t) this.addTile({ row, col }, t.type, t.rotation, false);
      }
    }
    this.updateMasks(grid);

    // Sun, sky and compass for the level's time of day (east = sunrise, west = sunset).
    this.sunSky?.dispose();
    this.sunSky = createSunSky(this.size, level.sky ?? 'day');
    this.scene.add(this.sunSky.group);
    this.sun.color.copy(this.sunSky.lightColor);
    this.sun.intensity = this.sunSky.lightIntensity;
    this.hemi.color.copy(this.sunSky.hemiSky);
    this.hemi.groundColor.copy(this.sunSky.hemiGround);
    this.sunPos.copy(this.sunSky.lightPosition);

    this.frame();
    this.resetCamera();
    this.updateSunFit();
  }

  syncGrid(grid: Grid): void {
    if (grid.size !== this.size) return;
    for (let row = 0; row < grid.size; row++) {
      for (let col = 0; col < grid.size; col++) {
        const cell = { row, col };
        const k = key(cell);
        const want = grid.cells[row][col];
        const have = this.tiles.get(k);
        if (!want) {
          if (have) this.removeTile(k);
        } else if (have && have.type === want.type) {
          if (TILE_DEFS[want.type].rotatable && have.rotation !== want.rotation) this.rotateTile(have, want.rotation);
        } else {
          if (have) this.removeTile(k);
          this.addTile(cell, want.type, want.rotation, true);
        }
      }
    }
    this.updateMasks(grid);
  }

  setGhost(cell: Cell | null, type: TileType | null, rotation: Rotation, valid: boolean): void {
    if (!cell || !type) {
      if (this.activeGhost) this.activeGhost.visual.group.visible = false;
      this.activeGhost = null;
      return;
    }
    let g = this.ghosts.get(type);
    if (!g) {
      g = this.makeGhost(type);
      this.ghosts.set(type, g);
      this.scene.add(g.visual.group);
    }
    if (this.activeGhost && this.activeGhost !== g) this.activeGhost.visual.group.visible = false;
    this.activeGhost = g;
    g.visual.group.visible = true;
    cellToWorldPos(cell, this.size, g.visual.group.position);
    this.ghostBaseY = 0.04 + this.liftAt(cell);
    g.visual.group.position.y = this.ghostBaseY;
    g.visual.group.rotation.y = TILE_DEFS[type].rotatable ? ROTATION_Y[rotation] : 0;
    for (const [m, c] of g.base) {
      const mat = m as TintableMat;
      if (mat.color) {
        mat.color.copy(c);
        if (!valid) mat.color.lerp(RED, 0.65);
      }
    }
  }

  highlightCells(cells: Cell[]): void {
    this.markers.setHighlights(cells);
  }

  setHint(hint: { cell: Cell; type: TileType; rotation: Rotation } | null): void {
    this.markers.setHint(hint ? hint.cell : null);
    this.clearHintGhost();
    if (!hint) return;
    const g = this.makeGhost(hint.type);
    g.visual.group.visible = true;
    cellToWorldPos(hint.cell, this.size, g.visual.group.position);
    this.hintGhostBaseY = 0.04 + this.liftAt(hint.cell);
    g.visual.group.position.y = this.hintGhostBaseY;
    g.visual.group.rotation.y = TILE_DEFS[hint.type].rotatable ? ROTATION_Y[hint.rotation] : 0;
    this.scene.add(g.visual.group);
    this.hintGhost = g;
  }

  setAllowed(ok: Cell[], bad: Cell[]): void {
    this.allowed.set(ok, bad);
  }

  playVictory(route: VictoryRoute | null, dogName: string): void {
    if (this.victory) this.stopVictory();
    this.victory = true;
    this.dogName = dogName;
    this.setDogName(dogName);
    this.saved = { pos: this.camera.position.clone(), zoom: this.camera.zoom, target: this.controls.target.clone() };
    this.victoryZoom = Math.max(this.controls.minZoom, this.camera.zoom * 0.9);
    this.setGhost(null, null, 0, true);
    this.markers.setHighlights([]);
    this.markers.setHint(null);
    this.clearHintGhost();
    this.allowed.set([], []);
    this.applyOrbitMode();

    // Chimney smoke emitters in world space.
    const emitters: THREE.Vector3[] = [];
    for (const e of this.tiles.values()) {
      if (e.visual.chimneys.length === 0) continue;
      e.visual.group.updateWorldMatrix(true, false);
      for (const c of e.visual.chimneys) emitters.push(e.visual.group.localToWorld(c.clone()));
    }
    this.smoke.start(emitters);

    const agent = new RetrieverAgent((c) => cellToWorldPos(c, this.size));
    agent.onBark = () => this.onBark?.();
    this.root.add(agent.group);
    this.retriever = agent;
    let fallback: Cell = { row: Math.floor(this.size / 2), col: Math.floor(this.size / 2) };
    for (const [k, e] of this.tiles) {
      if (e.type === 'retriever_house') {
        const [row, col] = k.split(',').map(Number);
        fallback = { row, col };
        break;
      }
    }
    agent.start(route, fallback);
  }

  stopVictory(): void {
    if (!this.victory) return;
    this.victory = false;
    this.freeOrbit = false;
    this.smoke.stop();
    if (this.retriever) {
      this.retriever.stop();
      this.root.remove(this.retriever.group);
      this.retriever.dispose();
      this.retriever = null;
    }
    this.controls.autoRotate = false;
    this.controls.enabled = true;
    if (this.saved) {
      this.camera.position.copy(this.saved.pos);
      this.camera.zoom = this.saved.zoom;
      this.controls.target.copy(this.saved.target);
      this.camera.updateProjectionMatrix();
      this.saved = null;
    }
    this.controls.update();
  }

  setFreeOrbit(on: boolean): void {
    this.freeOrbit = on;
    if (this.victory) this.applyOrbitMode();
  }

  setDogName(name: string): void {
    this.dogName = name;
    for (const e of this.tiles.values()) if (e.type === 'retriever_house') this.attachSign(e);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerleave', this.onPointerLeave);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    this.stopVictory();
    this.controls.dispose();
    this.clearAll();
    this.disposeGhosts();
    this.dust.dispose();
    this.markers.dispose();
    this.clearHintGhost();
    this.allowed.dispose();
    this.sunSky?.dispose();
    this.smoke.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) this.container.removeChild(dom);
  }

  // ---------- tiles ----------

  private applyOrbitMode(): void {
    this.controls.autoRotate = this.victory && !this.freeOrbit;
    this.controls.enabled = !this.victory || this.freeOrbit;
  }

  private addTile(cell: Cell, type: TileType, rotation: Rotation, animate: boolean): void {
    const visual = createTile(type, this.biome);
    const holder = new THREE.Group();
    cellToWorldPos(cell, this.size, holder.position);
    holder.add(visual.group);
    visual.group.position.y = this.liftAt(cell);
    visual.group.rotation.y = TILE_DEFS[type].rotatable ? ROTATION_Y[rotation] : 0;
    this.tileRoot.add(holder);
    const entry: TileEntry = { type, rotation, holder, visual, sign: null, anim: null };
    if (type === 'retriever_house') this.attachSign(entry);
    if (animate) {
      entry.anim = { kind: 'drop', t: 0, dust: false };
      holder.position.y = 0.6;
      holder.scale.set(1, 0.85, 1);
    }
    this.tiles.set(key(cell), entry);
  }

  /** Height of the ground at a cell: hill cells are raised by HILL_HEIGHT. */
  private liftAt(cell: Cell): number {
    return this.terrain[cell.row]?.[cell.col] === 'hill' ? HILL_HEIGHT : 0;
  }

  private attachSign(e: TileEntry): void {
    if (e.sign) {
      e.visual.group.remove(e.sign);
      disposeObject(e.sign);
    }
    const sign = createNameSign(this.dogName);
    sign.position.set(0.3, 0, 0.42);
    e.visual.group.add(sign);
    e.sign = sign;
  }

  private removeTile(k: string): void {
    const e = this.tiles.get(k);
    if (!e) return;
    this.tiles.delete(k);
    e.anim = { kind: 'out', t: 0 };
    this.dying.push(e);
  }

  private rotateTile(e: TileEntry, rotation: Rotation): void {
    e.rotation = rotation;
    const to = ROTATION_Y[rotation];
    if (e.anim && e.anim.kind === 'drop') {
      e.visual.group.rotation.y = to;
      return;
    }
    const from = e.visual.group.rotation.y;
    const d = ((((to - from) % TAU) + TAU + Math.PI) % TAU) - Math.PI;
    e.anim = { kind: 'rot', t: 0, from, to: from + d };
  }

  private updateMasks(grid: Grid): void {
    for (const [k, e] of this.tiles) {
      if (e.type !== 'stone_path' && e.type !== 'wooden_bridge' && e.type !== 'road' && e.type !== 'pond') continue;
      const [row, col] = k.split(',').map(Number);
      try {
        e.visual.setMask(e.type === 'pond' ? pondMask(grid, { row, col }) : pathMask(grid, { row, col }));
      } catch {
        /* engine not ready */
      }
    }
  }

  private buildRiver(grid: Grid): void {
    for (let row = 0; row < grid.size; row++) {
      for (let col = 0; col < grid.size; col++) {
        if (grid.terrain[row][col] === 'hill') {
          // Neighboring hill cells merge into one ridge (mask N=1, E=2, S=4, W=8).
          let hm = 0;
          if (grid.terrain[row - 1]?.[col] === 'hill') hm |= 1;
          if (grid.terrain[row]?.[col + 1] === 'hill') hm |= 2;
          if (grid.terrain[row + 1]?.[col] === 'hill') hm |= 4;
          if (grid.terrain[row]?.[col - 1] === 'hill') hm |= 8;
          const h = createHillCell(this.biome, hm);
          cellToWorldPos({ row, col }, this.size, h.group.position);
          this.root.add(h.group);
          this.riverCells.push(h);
          continue;
        }
        if (grid.terrain[row][col] !== 'river') continue;
        let mask = 0;
        try {
          mask = riverMask(grid, { row, col });
        } catch {
          /* engine not ready */
        }
        const v = createRiverCell(this.biome, mask);
        cellToWorldPos({ row, col }, this.size, v.group.position);
        this.root.add(v.group);
        this.riverCells.push(v);
      }
    }
  }

  private clearAll(): void {
    for (const e of this.tiles.values()) this.disposeEntry(e);
    for (const e of this.dying) this.disposeEntry(e);
    this.tiles.clear();
    this.dying = [];
    for (const v of this.riverCells) {
      this.root.remove(v.group);
      v.dispose();
    }
    this.riverCells = [];
    if (this.base) {
      this.root.remove(this.base.group);
      this.base.dispose();
      this.base = null;
    }
  }

  private disposeEntry(e: TileEntry): void {
    this.tileRoot.remove(e.holder);
    if (e.sign) disposeObject(e.sign);
    e.visual.dispose();
  }

  // ---------- ghost ----------

  private makeGhost(type: TileType): Ghost {
    const visual = createTile(type, this.biome);
    const base = new Map<THREE.Material, THREE.Color>();
    const mats: THREE.Material[] = [];
    visual.group.traverse((n) => {
      const m = n as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = false;
      m.receiveShadow = false;
      const src = Array.isArray(m.material) ? m.material : [m.material];
      const out = src.map((s) => {
        const c = s.clone() as TintableMat;
        c.transparent = true;
        c.opacity = 0.45;
        c.depthWrite = false;
        if (c.color) base.set(c, c.color.clone());
        mats.push(c);
        return c;
      });
      m.material = Array.isArray(m.material) ? out : out[0];
    });
    visual.group.visible = false;
    return { visual, base, mats };
  }

  private clearHintGhost(): void {
    const g = this.hintGhost;
    if (!g) return;
    this.scene.remove(g.visual.group);
    for (const m of g.mats) m.dispose();
    g.visual.dispose();
    this.hintGhost = null;
  }

  private disposeGhosts(): void {
    for (const g of this.ghosts.values()) {
      this.scene.remove(g.visual.group);
      for (const m of g.mats) m.dispose();
      g.visual.dispose();
    }
    this.ghosts.clear();
    this.activeGhost = null;
  }

  // ---------- camera / sizing ----------

  private viewSize(): number {
    return (this.size + 3.2) * 0.95;
  }

  /** Fit the ortho frustum to the container aspect. */
  private frame(): void {
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    const aspect = w / h;
    let vh = this.viewSize();
    let vw = vh * aspect;
    if (vw < vh) {
      vw = vh;
      vh = vw / aspect;
    }
    this.camera.left = -vw / 2;
    this.camera.right = vw / 2;
    this.camera.top = vh / 2;
    this.camera.bottom = -vh / 2;
    this.camera.updateProjectionMatrix();
  }

  private resetCamera(): void {
    const polar = THREE.MathUtils.degToRad(55);
    const az = Math.PI / 4;
    const dist = 40;
    const target = new THREE.Vector3(0, -0.35, 0);
    this.controls.target.copy(target);
    this.camera.position.set(
      target.x + dist * Math.sin(polar) * Math.sin(az),
      target.y + dist * Math.cos(polar),
      target.z + dist * Math.sin(polar) * Math.cos(az),
    );
    this.camera.zoom = 1;
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  private updateSunFit(): void {
    const e = this.size / 2 + 2;
    const cam = this.sun.shadow.camera;
    cam.left = -e;
    cam.right = e;
    cam.top = e;
    cam.bottom = -e;
    cam.near = 1;
    cam.far = 50;
    cam.updateProjectionMatrix();
    this.sun.position.copy(this.sunPos);
    this.sun.target.position.set(0, 0, 0);
  }

  private resize(): void {
    if (this.disposed) return;
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    this.renderer.setSize(w, h, false);
    this.frame();
    this.updateSunFit();
  }

  // ---------- pointer ----------

  private onPointerMove = (e: PointerEvent): void => {
    if (this.victory) return;
    const cell = this.raycaster.cellAt(e.clientX, e.clientY);
    const k = cell ? key(cell) : null;
    if (k === this.lastHover) return;
    this.lastHover = k;
    this.callbacks.onCellHover(cell);
  };

  private onPointerLeave = (): void => {
    if (this.lastHover === null) return;
    this.lastHover = null;
    this.callbacks.onCellHover(null);
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.downPos = e.button === 0 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
  };

  private onPointerUp = (e: PointerEvent): void => {
    const d = this.downPos;
    this.downPos = null;
    if (!d || e.button !== 0 || d.id !== e.pointerId || this.victory) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= CLICK_SLOP) return;
    const cell = this.raycaster.cellAt(e.clientX, e.clientY);
    if (cell) this.callbacks.onCellClick(cell, 'left');
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    if (this.victory) return;
    const cell = this.raycaster.cellAt(e.clientX, e.clientY);
    if (cell) this.callbacks.onCellClick(cell, 'right');
  };

  // ---------- loop ----------

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    this.elapsed += dt;
    this.step(dt, this.elapsed);
    this.renderer.render(this.scene, this.camera);
  };

  private step(dt: number, t: number): void {
    for (const e of this.tiles.values()) {
      this.animate(e, dt);
      e.visual.update(dt, t);
    }
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const e = this.dying[i];
      this.animate(e, dt);
      if (e.anim === null) {
        this.disposeEntry(e);
        this.dying.splice(i, 1);
      }
    }
    for (const v of this.riverCells) v.update(dt, t);
    if (this.activeGhost) {
      this.activeGhost.visual.update(dt, t);
      this.activeGhost.visual.group.position.y = this.ghostBaseY + 0.03 * Math.sin(t * 4);
    }
    if (this.hintGhost) {
      this.hintGhost.visual.update(dt, t);
      this.hintGhost.visual.group.position.y = this.hintGhostBaseY + 0.03 * Math.sin(t * 3);
    }
    this.retriever?.update(dt);
    this.dust.update(dt);
    this.markers.update(t);
    this.sunSky?.update(dt, t);
    this.smoke.update(dt);

    if (this.victory && !this.freeOrbit && Math.abs(this.camera.zoom - this.victoryZoom) > 0.001) {
      this.camera.zoom += (this.victoryZoom - this.camera.zoom) * Math.min(1, dt * 0.6);
      this.camera.updateProjectionMatrix();
    }
    this.controls.update();
  }

  private animate(e: TileEntry, dt: number): void {
    const a = e.anim;
    if (!a) return;
    a.t += dt;
    if (a.kind === 'drop') {
      const t = a.t;
      let y = 0;
      let sy = 0.85;
      if (t < DROP_FALL) {
        const f = t / DROP_FALL;
        y = 0.6 * (1 - f * f);
      } else {
        if (!a.dust) {
          a.dust = true;
          this.dust.spawn(new THREE.Vector3(e.holder.position.x, 0.05, e.holder.position.z));
        }
        const s = Math.min((t - DROP_FALL) / (DROP_TOTAL - DROP_FALL), 1);
        sy = 1 - 0.15 * Math.exp(-5 * s) * Math.cos(s * Math.PI * 2.5);
      }
      e.holder.position.y = y;
      e.holder.scale.set(1 + (1 - sy) * 0.5, sy, 1 + (1 - sy) * 0.5);
      if (t >= DROP_TOTAL) {
        e.holder.position.y = 0;
        e.holder.scale.set(1, 1, 1);
        e.anim = null;
      }
    } else if (a.kind === 'out') {
      const u = Math.min(a.t / POP_OUT, 1);
      const s = Math.max((1 - u) * (1 - u), 0.0001);
      e.holder.scale.setScalar(s);
      if (u >= 1) e.anim = null;
    } else {
      const u = Math.min(a.t / ROT_TIME, 1);
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const ease = 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
      e.visual.group.rotation.y = a.from + (a.to - a.from) * ease;
      if (u >= 1) {
        e.visual.group.rotation.y = a.to;
        e.anim = null;
      }
    }
  }
}
