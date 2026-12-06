// Shared contracts for Clovercroft. Owned by the lead. Subagents read only.
//
// Coordinate system (everyone must agree on this):
// - A Cell is { row, col }. row 0 is the NORTH edge, col 0 is the WEST edge.
// - Directions: N = row - 1, E = col + 1, S = row + 1, W = col - 1.
// - World space: cell center is x = col - (size - 1) / 2, z = row - (size - 1) / 2, y = 0.
//   So north is -Z and east is +X.
// - Rotation r in 0|1|2|3 means the building's front door faces DIRS[r] (N, E, S, W).
// - Meshes are modelled with the door on local +Z. Apply group.rotation.y = ROTATION_Y[r].

export type TileType =
  | 'blue_cottage'
  | 'red_cottage'
  | 'yellow_cottage'
  | 'retriever_house'
  | 'bakery'
  | 'flower_shop'
  | 'dog_park'
  | 'fountain'
  | 'oak_tree'
  | 'pine_tree'
  | 'pond'
  | 'flowerbed'
  | 'stone_path'
  | 'wooden_bridge'
  | 'snowman'
  | 'cocoa_stand'
  | 'beach_hut'
  | 'lighthouse'
  | 'road';

export type Tag =
  | 'house'
  | 'residential'
  | 'dog_house'
  | 'shop'
  | 'landmark'
  | 'noisy'
  | 'park'
  | 'tree'
  | 'water'
  | 'nature'
  | 'scenic'
  | 'path'
  | 'walkable'
  | 'road';

export type Rotation = 0 | 1 | 2 | 3;
/** grass: normal ground. river: bridges only. hill: raised ground for tiles with hillOk only; paths cannot cross it. */
export type Terrain = 'grass' | 'river' | 'hill';

export interface Cell {
  row: number;
  col: number;
}

export interface TileDef {
  type: TileType;
  label: string;
  tags: Tag[];
  rotatable: boolean;
  walkable: boolean;
  /** Terrain this tile may be placed on. Bridges go on river only; everything else on grass. */
  terrain: Terrain;
  /** true when this tile may also stand on hill terrain (trees, snowman, lighthouse). */
  hillOk?: boolean;
  /** Main body color, used by both the 3D mesh and the UI swatch. */
  color: string;
}

export const TILE_DEFS: Record<TileType, TileDef> = {
  blue_cottage: { type: 'blue_cottage', label: 'Blue Cottage', tags: ['house', 'residential'], rotatable: true, walkable: false, terrain: 'grass', color: '#7fb3e0' },
  red_cottage: { type: 'red_cottage', label: 'Red Cottage', tags: ['house', 'residential'], rotatable: true, walkable: false, terrain: 'grass', color: '#e07f7f' },
  yellow_cottage: { type: 'yellow_cottage', label: 'Yellow Cottage', tags: ['house', 'residential'], rotatable: true, walkable: false, terrain: 'grass', color: '#f2d06b' },
  retriever_house: { type: 'retriever_house', label: 'Retriever House', tags: ['house', 'residential', 'dog_house'], rotatable: true, walkable: false, terrain: 'grass', color: '#e6a145' },
  bakery: { type: 'bakery', label: 'Bakery', tags: ['shop', 'landmark', 'noisy'], rotatable: true, walkable: false, terrain: 'grass', color: '#f5c9a0' },
  flower_shop: { type: 'flower_shop', label: 'Flower Shop', tags: ['shop', 'landmark'], rotatable: true, walkable: false, terrain: 'grass', color: '#f4a7c3' },
  dog_park: { type: 'dog_park', label: 'Dog Park', tags: ['landmark', 'park'], rotatable: false, walkable: false, terrain: 'grass', color: '#8bc34a' },
  fountain: { type: 'fountain', label: 'Fountain', tags: ['landmark', 'scenic'], rotatable: false, walkable: false, terrain: 'grass', color: '#b0bec5' },
  oak_tree: { type: 'oak_tree', label: 'Oak Tree', tags: ['tree', 'nature', 'scenic'], rotatable: false, walkable: false, terrain: 'grass', hillOk: true, color: '#5a9e3a' },
  pine_tree: { type: 'pine_tree', label: 'Pine Tree', tags: ['tree', 'nature', 'scenic'], rotatable: false, walkable: false, terrain: 'grass', hillOk: true, color: '#2e7d4f' },
  pond: { type: 'pond', label: 'Pond', tags: ['water', 'nature', 'scenic'], rotatable: false, walkable: false, terrain: 'grass', color: '#5ec4d6' },
  flowerbed: { type: 'flowerbed', label: 'Flowerbed', tags: ['nature', 'scenic'], rotatable: false, walkable: false, terrain: 'grass', color: '#e57399' },
  stone_path: { type: 'stone_path', label: 'Stone Path', tags: ['path', 'walkable'], rotatable: false, walkable: true, terrain: 'grass', color: '#d8cbb5' },
  wooden_bridge: { type: 'wooden_bridge', label: 'Wooden Bridge', tags: ['path', 'walkable'], rotatable: false, walkable: true, terrain: 'river', color: '#a0703c' },
  snowman: { type: 'snowman', label: 'Snowman', tags: ['nature', 'scenic'], rotatable: false, walkable: false, terrain: 'grass', hillOk: true, color: '#f4f8fb' },
  cocoa_stand: { type: 'cocoa_stand', label: 'Cocoa Stand', tags: ['shop', 'landmark'], rotatable: true, walkable: false, terrain: 'grass', color: '#8d5a3b' },
  beach_hut: { type: 'beach_hut', label: 'Beach Hut', tags: ['house', 'residential'], rotatable: true, walkable: false, terrain: 'grass', color: '#7fd1c7' },
  lighthouse: { type: 'lighthouse', label: 'Lighthouse', tags: ['landmark', 'scenic'], rotatable: false, walkable: false, terrain: 'grass', hillOk: true, color: '#f2f2ee' },
  road: { type: 'road', label: 'Main Road', tags: ['path', 'walkable', 'road'], rotatable: false, walkable: true, terrain: 'grass', color: '#8a8378' },
};

export const ALL_TILE_TYPES = Object.keys(TILE_DEFS) as TileType[];

/** Row/col deltas indexed by Rotation: N, E, S, W. */
export const DIRS: readonly Cell[] = [
  { row: -1, col: 0 },
  { row: 0, col: 1 },
  { row: 1, col: 0 },
  { row: 0, col: -1 },
];

/** Neighbor bitmask bits, indexed like DIRS: N=1, E=2, S=4, W=8. */
export const DIR_BITS = [1, 2, 4, 8] as const;

/** group.rotation.y that turns a local +Z door to face DIRS[r]. */
export const ROTATION_Y: readonly number[] = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];

export interface PlacedTile {
  type: TileType;
  rotation: Rotation;
  /** Pre-placed level anchors are locked and cannot be picked up. */
  locked: boolean;
}

export interface Grid {
  size: number;
  /** cells[row][col] */
  cells: (PlacedTile | null)[][];
  /** terrain[row][col] */
  terrain: Terrain[][];
}

/** Matches a tile by exact type, by tag, or both (both must hold when both are given). */
export interface Selector {
  type?: TileType;
  tag?: Tag;
}

// Rule semantics. "Subject tiles" = every placed tile matching `subject`.
// evaluateRule returns { passed, relevant }:
//   relevant = false shows the clue grey ("pending"); the rule then also counts as not passed.
// - adjacent_to: relevant when >= 1 subject tile. Passed when EVERY subject tile has a count of
//   neighbors matching `target` within [min ?? 1, max ?? Infinity]. Neighbors are orthogonal,
//   plus diagonals when diagonal = true.
// - not_adjacent_to: relevant when >= 1 subject tile. Passed when NO subject tile has a neighbor
//   matching `target` (orthogonal, plus diagonal when diagonal = true).
// - connected_by_path: relevant when >= 1 subject tile. Passed when EVERY subject tile reaches
//   at least one target tile: either directly orthogonally adjacent, or via a chain of
//   orthogonally connected walkable tiles where the first is adjacent to the subject and the
//   last is adjacent to the target.
// - row_or_col_count: relevant when >= 1 tile matches `target`. Passed when every row (axis
//   'row'), every column (axis 'col'), or both (axis 'both') holds a count of matching tiles
//   within [min ?? 0, max ?? Infinity].
// - facing: relevant when >= 1 subject tile. Passed when EVERY subject tile's front cell
//   (cell + DIRS[rotation]) is inside the grid and holds a tile matching `target`.
// - distance_within: relevant when >= 1 subject AND >= 1 target tile. Passed when EVERY subject
//   tile has some target tile at Manhattan distance <= maxDistance.
// - compound_and: relevant when any child is relevant. Passed when every child passes.
// - faces_direction: relevant when >= 1 subject tile. Passed when EVERY subject tile's door faces
//   compass way `dir` (rotation === dir). East (1) is sunrise, west (3) is sunset.
// - clear_view: relevant when >= 1 subject tile. Passed when, for EVERY subject tile, the straight
//   line of cells from the subject toward `dir` up to the board edge holds no tile matching
//   `blockers` (the subject's own cell is not part of the line).
export type Rule =
  | { kind: 'adjacent_to'; subject: Selector; target: Selector; min?: number; max?: number; diagonal?: boolean }
  | { kind: 'not_adjacent_to'; subject: Selector; target: Selector; diagonal?: boolean }
  | { kind: 'connected_by_path'; subject: Selector; target: Selector }
  | { kind: 'row_or_col_count'; target: Selector; axis: 'row' | 'col' | 'both'; min?: number; max?: number }
  | { kind: 'facing'; subject: Selector; target: Selector }
  | { kind: 'distance_within'; subject: Selector; target: Selector; maxDistance: number }
  | { kind: 'compound_and'; conditions: Rule[] }
  | { kind: 'faces_direction'; subject: Selector; dir: Rotation }
  | { kind: 'clear_view'; subject: Selector; dir: Rotation; blockers: Selector };

export type RuleKind = Rule['kind'];

export interface RuleResult {
  passed: boolean;
  relevant: boolean;
}

export type RuleStatus = 'pending' | 'violated' | 'satisfied';

export function statusOf(r: RuleResult): RuleStatus {
  if (!r.relevant) return 'pending';
  return r.passed ? 'satisfied' : 'violated';
}

export interface Clue {
  id: string;
  /** Villager name shown on the postcard, e.g. "Mrs. Bramble". */
  speaker: string;
  /** One emoji shown as the speaker icon. */
  icon: string;
  /** Short friendly rule text, e.g. "My cottage must sit next to a pond!" */
  text: string;
  rule: Rule;
}

export interface Placement {
  cell: Cell;
  type: TileType;
  rotation: Rotation;
}

export type BiomeId = 'clover_meadow' | 'brookside_bend' | 'maple_heights' | 'frost_hollow' | 'saltwind_cove';

export interface Biome {
  id: BiomeId;
  name: string;
  /** CSS background gradient stops. */
  skyTop: string;
  skyBottom: string;
  grass: string;
  earth: string;
  accent: string;
  /** Foliage tint for trees in this biome. */
  foliage: string;
  river: string;
}

export const BIOMES: Record<BiomeId, Biome> = {
  clover_meadow: { id: 'clover_meadow', name: 'Clover Meadow', skyTop: '#cfe8ff', skyBottom: '#fff4e0', grass: '#7cb342', earth: '#8d6e4f', accent: '#e6a145', foliage: '#6dbb4a', river: '#5ec4d6' },
  brookside_bend: { id: 'brookside_bend', name: 'Brookside Bend', skyTop: '#c8f0ec', skyBottom: '#f3fbf4', grass: '#6fb56b', earth: '#7f6650', accent: '#e6a145', foliage: '#4fa56a', river: '#3fb2c4' },
  maple_heights: { id: 'maple_heights', name: 'Maple Heights', skyTop: '#ffe1c4', skyBottom: '#fff4e0', grass: '#a3b35a', earth: '#7a5a40', accent: '#e6a145', foliage: '#e0803a', river: '#5aa9c4' },
  frost_hollow: { id: 'frost_hollow', name: 'Frost Hollow', skyTop: '#d8ecff', skyBottom: '#f4f8ff', grass: '#e8f0f3', earth: '#7d6a5c', accent: '#e6a145', foliage: '#3f7d64', river: '#7fb6d6' },
  saltwind_cove: { id: 'saltwind_cove', name: 'Saltwind Cove', skyTop: '#bfe9f5', skyBottom: '#fff1d6', grass: '#9cc76a', earth: '#c9a46a', accent: '#e6a145', foliage: '#4c9a5a', river: '#2fa8c9' },
};

/** Time of day for a level. Sunrise puts a low sun in the east, sunset in the west. */
export type Sky = 'sunrise' | 'day' | 'sunset';

export interface Level {
  /** 1..N, contiguous, append-only (saved progress stores these ids). */
  id: number;
  name: string;
  /** World number, 1..N. Worlds 6+ may reuse an existing biome and set worldName. */
  world: number;
  /** Title-screen name for the world; defaults to the biome name. Set it on the world's first level. */
  worldName?: string;
  biome: BiomeId;
  size: 4 | 5 | 6 | 7;
  /** Time of day; defaults to 'day'. Sun clues should match it (sunrise = east, sunset = west). */
  sky?: Sky;
  /** Cells whose terrain is river. Only wooden_bridge may be placed there. */
  river: Cell[];
  /** Cells whose terrain is hill (raised). Only tiles with hillOk may stand there; paths go around. */
  hills?: Cell[];
  /** Locked anchors placed when the level loads. */
  preplaced: Placement[];
  /** Tiles the player must place. The level is solved only when this is empty. */
  inventory: Partial<Record<TileType, number>>;
  clues: Clue[];
  /** One known-valid placement of every inventory tile. Used by tests and the Hint button. */
  solution: Placement[];
}

/** Victory lap route for the retriever. */
export interface VictoryRoute {
  /** Every cell the dog walks through, in order, starting at the retriever_house cell. */
  cells: Cell[];
  /** Indices into `cells` where the dog pauses to wag at a house it is visiting. */
  pauses: number[];
  /** Cell of the dog_park for the final zoomies, or null when the level has none. */
  park: Cell | null;
}

/** Procedural Web Audio sound effects. Implemented in src/audio/sfx.ts as `export const sfx: SfxAPI`. */
export interface SfxAPI {
  /** Create or resume the AudioContext. Call from a user gesture. Safe to call often. */
  unlock(): void;
  /** Woodblock clack on placement. */
  clack(): void;
  /** Soft pop on pickup. */
  pop(): void;
  /** Short two-note chime when one clue turns satisfied. */
  chime(): void;
  /** Rising marimba arpeggio on level victory. */
  arpeggio(): void;
  /** Cheerful synthesized dog bark. */
  bark(): void;
  /** Gentle tick when rotating. */
  tick(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
}

export interface SceneCallbacks {
  onCellHover(cell: Cell | null): void;
  /** button: 'left' places or picks up, 'right' rotates. */
  onCellClick(cell: Cell, button: 'left' | 'right'): void;
}

/** Public API of src/scene/IslandScene.ts (`export class IslandScene implements IslandSceneAPI`). */
export interface IslandSceneAPI {
  /** Rebuild the island for a level and show the given grid with no animation. */
  loadLevel(level: Level, grid: Grid): void;
  /** Diff the grid against what is shown. New tiles drop in with a bounce and dust puff; removed tiles pop out. Re-run auto-tiling. */
  syncGrid(grid: Grid): void;
  /** Ghost preview of the selected tile at a cell. null hides it. valid = false tints it red. */
  setGhost(cell: Cell | null, type: TileType | null, rotation: Rotation, valid: boolean): void;
  /** Pulsing gold rings on these cells (clue hover). Empty array clears. */
  highlightCells(cells: Cell[]): void;
  /** A distinct hint marker on one cell, plus a see-through ghost of the correct tile. null clears both. */
  setHint(hint: { cell: Cell; type: TileType; rotation: Rotation } | null): void;
  /** Help overlay: soft green tint on cells where the selected tile fits, soft red where it breaks a clue. Empty arrays clear. */
  setAllowed(ok: Cell[], bad: Cell[]): void;
  /** Start the victory sequence: cinematic orbit, chimney smoke, retriever lap. */
  playVictory(route: VictoryRoute | null, dogName: string): void;
  /** Stop the victory sequence and restore the normal camera. */
  stopVictory(): void;
  /** true lets the player orbit freely during victory. */
  setFreeOrbit(on: boolean): void;
  /** Name shown on the retriever_house sign. */
  setDogName(name: string): void;
  /** Called by the scene when the retriever barks (so the app can play sfx.bark). */
  onBark?: () => void;
  dispose(): void;
}
