// Game state. Owned by the lead. UI components read state and call actions through useGameStore.
import { create } from 'zustand';
import { LEVELS } from '../levels';
import { cellKey, cloneGrid, gridForLevel, inventoryCount, placementError, sameCell, tileAt } from '../engine/grid';
import { cellsForRule, evaluateClues, isSolved } from '../engine/ruleEvaluator';
import { TILE_DEFS } from '../engine/types';
import type { Cell, Grid, Level, Rotation, RuleStatus, TileType } from '../engine/types';
import * as api from '../net/saveApi';

export type Phase = 'title' | 'playing' | 'victory';
export type SyncState = 'idle' | 'syncing' | 'saved' | 'offline';

export interface GameState {
  phase: Phase;
  levelIndex: number;
  level: Level;
  grid: Grid;
  inventory: Partial<Record<TileType, number>>;
  selectedTile: TileType | null;
  rotation: Rotation;
  ruleStatuses: RuleStatus[];
  solved: boolean;
  dogName: string;
  /** Level ids the player has solved (persisted in localStorage). */
  completed: number[];
  freeOrbit: boolean;
  hoveredClueId: string | null;
  hoverCell: Cell | null;
  hintCell: Cell | null;
  /** The correct tile for hintCell, shown as a ghost. Always null when hintCell is null. */
  hintTile: { type: TileType; rotation: Rotation } | null;
  /** Help is on for this tile type (tint where it can go), or null when off. Cleared when another tile is picked. */
  helpType: TileType | null;
  /** Epoch ms when the hint or help countdown ends, or null when no countdown is running. */
  hintWaitUntil: number | null;
  /** What the running countdown is for. */
  hintWaitKind: 'hint' | 'help';
  muted: boolean;
  /** Increments on each event so effects can react. */
  lastEvent: { kind: 'place' | 'pickup' | 'rotate' | 'clueSolved' | 'victory' | 'invalid' | 'load'; seq: number } | null;
  /** Increments on every level load, including replays of the same level. */
  loadSeq: number;
  /** Signed-in save account (progress follows the player across devices), or null. */
  account: { username: string } | null;
  syncState: SyncState;

  startGame(levelIndex?: number): void;
  goToTitle(): void;
  loadLevel(levelIndex: number): void;
  nextLevel(): void;
  replay(): void;
  selectTile(type: TileType | null): void;
  rotate(): void;
  /** Left click on a cell: place the selected tile, or pick up an unlocked tile. */
  clickCell(cell: Cell): void;
  /** Right click on a cell: rotate the placed unlocked tile there, else rotate the selection. */
  rotateAt(cell: Cell): void;
  setHoverCell(cell: Cell | null): void;
  setHoveredClue(id: string | null): void;
  /** Starts the HINT_WAIT_MS countdown; the hint appears when it ends. Ignored while one is running. */
  requestHint(): void;
  cancelHintWait(): void;
  /** Turns Help off, or starts the HINT_WAIT_MS countdown that turns it on for the selected tile. */
  requestHelp(): void;
  setDogName(name: string): void;
  setFreeOrbit(on: boolean): void;
  setMuted(m: boolean): void;
  /** Create an account or sign in. Resolves to null on success, else a friendly error message. */
  signIn(mode: 'create' | 'login', username: string, pin: string): Promise<string | null>;
  signOut(): void;
}

/** How long the player waits before a hint is shown. An ad could be shown during this wait later. */
export const HINT_WAIT_MS = 15_000;
let hintTimer: ReturnType<typeof setTimeout> | null = null;
function clearHintTimer(): void {
  if (hintTimer) clearTimeout(hintTimer);
  hintTimer = null;
}

const STORAGE_KEY = 'clovercroft.v1';

const DEFAULT_DOG = 'Biscuit';

/** Lowercase username whose progress this browser holds, or null for progress never tied to an account. */
let localOwner: string | null = null;

function loadSaved(): { dogName: string; completed: number[] } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const v = JSON.parse(raw) as { dogName?: unknown; completed?: unknown; owner?: unknown };
      localOwner = typeof v.owner === 'string' ? v.owner : null;
      return {
        dogName: typeof v.dogName === 'string' ? v.dogName.slice(0, 20) : DEFAULT_DOG,
        completed: Array.isArray(v.completed) ? v.completed.filter((n): n is number => typeof n === 'number') : [],
      };
    }
  } catch {
    // storage unavailable: fall through to defaults
  }
  return { dogName: DEFAULT_DOG, completed: [] };
}

function save(dogName: string, completed: number[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ dogName, completed, owner: localOwner }));
  } catch {
    // ignore
  }
}

function firstAvailable(inv: Partial<Record<TileType, number>>): TileType | null {
  for (const [t, n] of Object.entries(inv)) if ((n ?? 0) > 0) return t as TileType;
  return null;
}

function freshLevelState(levelIndex: number) {
  const level = LEVELS[levelIndex];
  const grid = gridForLevel(level);
  const inventory = { ...level.inventory };
  return {
    levelIndex,
    level,
    grid,
    inventory,
    selectedTile: firstAvailable(inventory),
    rotation: 2 as Rotation,
    ruleStatuses: evaluateClues(grid, level.clues),
    solved: false,
    hintCell: null,
    hintTile: null,
    helpType: null,
    hintWaitUntil: null,
    hintWaitKind: 'hint' as const,
    hoveredClueId: null,
    freeOrbit: false,
  };
}

const saved = loadSaved();
let session: api.Account | null = api.loadAccount();
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let seq = 0;
const ev = (kind: NonNullable<GameState['lastEvent']>['kind']) => ({ kind, seq: ++seq });

export const useGameStore = create<GameState>((set, get) => {
  /** Re-evaluate after a grid change and emit the right event. */
  function commit(grid: Grid, inventory: Partial<Record<TileType, number>>, kind: 'place' | 'pickup' | 'rotate', extra: Partial<GameState> = {}) {
    const s = get();
    const statuses = evaluateClues(grid, s.level.clues);
    const solved = isSolved(grid, s.level.clues, inventoryCount(inventory));
    const newlySolvedClue = statuses.some((st, i) => st === 'satisfied' && s.ruleStatuses[i] !== 'satisfied');
    let completed = s.completed;
    if (solved && !completed.includes(s.level.id)) {
      completed = [...completed, s.level.id];
      save(s.dogName, completed);
      schedulePush(0);
    }
    let selectedTile = extra.selectedTile !== undefined ? extra.selectedTile : s.selectedTile;
    if (selectedTile && !(inventory[selectedTile] ?? 0)) selectedTile = firstAvailable(inventory);
    set({
      ...extra,
      grid,
      inventory,
      selectedTile,
      helpType: selectedTile !== null && selectedTile === s.helpType ? s.helpType : null,
      ruleStatuses: statuses,
      solved,
      completed,
      hintCell: null,
      hintTile: null,
      hoveredClueId: solved ? null : s.hoveredClueId,
      phase: solved ? 'victory' : s.phase,
      lastEvent: ev(solved ? 'victory' : newlySolvedClue ? 'clueSolved' : kind),
    });
  }

  /** Hold a hint (or Help) back until the countdown ends, then apply it. */
  function startHintWait(patch: Partial<GameState>, kind: 'hint' | 'help' = 'hint') {
    clearHintTimer();
    set({ hintCell: null, hintTile: null, hintWaitUntil: Date.now() + HINT_WAIT_MS, hintWaitKind: kind });
    hintTimer = setTimeout(() => {
      hintTimer = null;
      if (get().hintWaitUntil === null) return;
      set({ ...patch, hintWaitUntil: null });
    }, HINT_WAIT_MS);
  }

  /** Send local progress to the server (debounced). The server merges, so this never loses levels. */
  function schedulePush(delayMs = 800) {
    if (!session) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      void pushNow();
    }, delayMs);
  }

  async function pushNow() {
    const acct = session;
    if (!acct) return;
    const s = get();
    set({ syncState: 'syncing' });
    try {
      // lastLevel only while playing, so a page load (title screen) never resets it to level 1.
      const body = { completed: s.completed, dogName: s.dogName, ...(s.phase !== 'title' ? { lastLevel: s.level.id } : {}) };
      const p = await api.putProgress(acct.token, body as api.ServerProgress);
      if (session !== acct) return;
      // This device's dog name always wins, so typing during a request is never undone.
      adoptServer(p, { replace: false, takeName: false });
      set({ syncState: 'saved' });
    } catch (e) {
      handleSyncError(e, acct);
    }
  }

  /**
   * Pull server progress, combine it with this device's, then push the result back.
   * Progress from a different account on this browser is replaced, never merged in, so a shared
   * computer cannot leak one coworker's levels into another's account.
   */
  async function pullAndMerge(signingIn: boolean) {
    const acct = session;
    if (!acct) return;
    set({ syncState: 'syncing' });
    try {
      const p = await api.getProgress(acct.token);
      if (session !== acct) return;
      const key = acct.username.toLowerCase();
      const replace = localOwner !== null && localOwner !== key;
      const takeName = replace || (signingIn && get().dogName === DEFAULT_DOG);
      localOwner = key;
      adoptServer(p, { replace, takeName });
      await pushNow();
    } catch (e) {
      handleSyncError(e, acct);
    }
  }

  function adoptServer(p: api.ServerProgress, opts: { replace: boolean; takeName: boolean }) {
    const s = get();
    const completed = opts.replace ? [...p.completed].sort((a, b) => a - b) : [...new Set([...s.completed, ...p.completed])].sort((a, b) => a - b);
    const dogName = opts.takeName && p.dogName ? p.dogName : s.dogName;
    save(dogName, completed);
    set({ completed, dogName });
  }

  function handleSyncError(e: unknown, acct: api.Account) {
    if (session !== acct) return;
    if (e instanceof api.SaveApiError && e.status === 401) {
      // Token expired or account deleted elsewhere: drop it quietly, local progress stays.
      session = null;
      api.saveAccount(null);
      set({ account: null, syncState: 'idle' });
      return;
    }
    set({ syncState: 'offline' });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => schedulePush(0));
    if (session) setTimeout(() => void pullAndMerge(false), 0);
  }

  return {
    phase: 'title',
    ...freshLevelState(0),
    dogName: saved.dogName,
    completed: saved.completed,
    hoverCell: null,
    muted: false,
    lastEvent: null,
    loadSeq: 0,
    account: session ? { username: session.username } : null,
    syncState: 'idle',

    startGame(levelIndex) {
      clearHintTimer();
      set({ ...freshLevelState(levelIndex ?? get().levelIndex), phase: 'playing', loadSeq: get().loadSeq + 1, lastEvent: ev('load') });
    },
    goToTitle() {
      clearHintTimer();
      set({ hintWaitUntil: null, phase: 'title', freeOrbit: false, hoveredClueId: null, hintCell: null, hintTile: null, helpType: null });
    },
    loadLevel(levelIndex) {
      clearHintTimer();
      if (levelIndex < 0 || levelIndex >= LEVELS.length) return;
      set({ ...freshLevelState(levelIndex), phase: 'playing', loadSeq: get().loadSeq + 1, lastEvent: ev('load') });
      schedulePush(2000);
    },
    nextLevel() {
      const i = get().levelIndex + 1;
      if (i >= LEVELS.length) get().goToTitle();
      else get().loadLevel(i);
    },
    replay() {
      get().loadLevel(get().levelIndex);
    },
    selectTile(type) {
      set({ selectedTile: type, ...(type !== get().helpType ? { helpType: null } : {}) });
    },
    rotate() {
      const s = get();
      if (s.phase !== 'playing' || !s.selectedTile || !TILE_DEFS[s.selectedTile].rotatable) return;
      set({ rotation: ((s.rotation + 1) % 4) as Rotation, lastEvent: ev('rotate') });
    },
    clickCell(cell) {
      const s = get();
      if (s.phase !== 'playing') return;
      const existing = tileAt(s.grid, cell);
      if (existing) {
        if (existing.locked) {
          set({ lastEvent: ev('invalid') });
          return;
        }
        const grid = cloneGrid(s.grid);
        grid.cells[cell.row][cell.col] = null;
        const inventory = { ...s.inventory, [existing.type]: (s.inventory[existing.type] ?? 0) + 1 };
        commit(grid, inventory, 'pickup', TILE_DEFS[existing.type].rotatable ? { selectedTile: existing.type, rotation: existing.rotation } : { selectedTile: existing.type });
        return;
      }
      const t = s.selectedTile;
      if (!t || !(s.inventory[t] ?? 0) || placementError(s.grid, cell, t)) {
        set({ lastEvent: ev('invalid') });
        return;
      }
      const grid = cloneGrid(s.grid);
      grid.cells[cell.row][cell.col] = { type: t, rotation: TILE_DEFS[t].rotatable ? s.rotation : 0, locked: false };
      const inventory = { ...s.inventory, [t]: (s.inventory[t] ?? 0) - 1 };
      commit(grid, inventory, 'place');
    },
    rotateAt(cell) {
      const s = get();
      if (s.phase !== 'playing') return;
      const existing = tileAt(s.grid, cell);
      if (existing && !existing.locked && TILE_DEFS[existing.type].rotatable) {
        const grid = cloneGrid(s.grid);
        grid.cells[cell.row][cell.col] = { ...existing, rotation: ((existing.rotation + 1) % 4) as Rotation };
        commit(grid, s.inventory, 'rotate');
      } else {
        s.rotate();
      }
    },
    setHoverCell(cell) {
      const cur = get().hoverCell;
      if (cur === cell || (cur && cell && sameCell(cur, cell))) return;
      set({ hoverCell: cell });
    },
    setHoveredClue(id) {
      set({ hoveredClueId: id });
    },
    requestHint() {
      const s = get();
      if (s.phase !== 'playing' || s.hintWaitUntil !== null) return;
      // Levels can have several valid layouts, so only call a placed tile "misplaced" when it differs
      // from the known solution AND sits in a clue that is currently violated. Else hint an unplaced one.
      const suspect = new Set<string>();
      s.level.clues.forEach((c, i) => {
        if (s.ruleStatuses[i] === 'violated') for (const cell of cellsForRule(s.grid, c.rule)) suspect.add(cellKey(cell));
      });
      for (const p of s.level.solution) {
        const t = tileAt(s.grid, p.cell);
        if (t && !t.locked && suspect.has(cellKey(p.cell)) && (t.type !== p.type || (TILE_DEFS[t.type].rotatable && t.rotation !== p.rotation))) {
          startHintWait({ hintCell: p.cell, hintTile: { type: p.type, rotation: p.rotation } });
          return;
        }
      }
      for (const p of s.level.solution) {
        if (!tileAt(s.grid, p.cell)) {
          startHintWait({ hintCell: p.cell, hintTile: { type: p.type, rotation: p.rotation }, selectedTile: (s.inventory[p.type] ?? 0) > 0 ? p.type : s.selectedTile, rotation: p.rotation });
          return;
        }
      }
      set({ hintCell: null, hintTile: null });
    },
    cancelHintWait() {
      clearHintTimer();
      set({ hintWaitUntil: null });
    },
    requestHelp() {
      const s = get();
      if (s.phase !== 'playing' || s.hintWaitUntil !== null) return;
      if (s.helpType) {
        set({ helpType: null });
        return;
      }
      const t = s.selectedTile;
      if (!t || !(s.inventory[t] ?? 0)) return;
      startHintWait({ helpType: t }, 'help');
    },
    setDogName(name) {
      const dogName = name.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩<>]/g, '').slice(0, 20);
      set({ dogName });
      save(dogName, get().completed);
      schedulePush();
    },
    setFreeOrbit(on) {
      set({ freeOrbit: on });
    },
    setMuted(m) {
      set({ muted: m });
    },
    async signIn(mode, username, pin) {
      const bad = api.validateUsername(username) ?? api.validatePin(pin);
      if (bad) return bad;
      try {
        const acct = mode === 'create' ? await api.register(username.trim(), pin) : await api.login(username.trim(), pin);
        session = acct;
        api.saveAccount(acct);
        set({ account: { username: acct.username } });
        await pullAndMerge(true);
        return null;
      } catch (e) {
        return api.friendlyError(e);
      }
    },
    signOut() {
      const acct = session;
      session = null;
      if (pushTimer) clearTimeout(pushTimer);
      api.saveAccount(null);
      set({ account: null, syncState: 'idle' });
      if (acct) api.logout(acct.token).catch(() => undefined);
    },
  };
});

// Test hook: only in dev mode and with ?debug in the URL, so automated checks can drive the store.
try {
  if (import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')) {
    (window as unknown as { __clover: typeof useGameStore }).__clover = useGameStore;
  }
} catch {
  // ignore
}
