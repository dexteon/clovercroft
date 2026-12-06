import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from './store/gameStore';
import { IslandScene } from './scene/IslandScene';
import { sfx } from './audio/sfx';
import { placementError, tileAt } from './engine/grid';
import { runHelp } from './workers/helpClient';
import { cellsForRule } from './engine/ruleEvaluator';
import { computeVictoryRoute } from './engine/pathfinder';
import { BIOMES } from './engine/types';
import { ClueBoard } from './ui/ClueBoard';
import { TileTray } from './ui/TileTray';
import { TitleModal } from './ui/TitleModal';
import { VictoryOverlay } from './ui/VictoryOverlay';
import { TopBar } from './ui/TopBar';
import { HintWait } from './ui/HintWait';

/** Name for the title signpost from a ?for= link. Plain text only, never stored. */
function readBuiltFor(): string | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('for');
    if (!raw) return null;
    const clean = raw.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩<>]/g, '').trim().slice(0, 24);
    return clean || null;
  } catch {
    return null;
  }
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (e) {
    console.warn('[clovercroft]', e);
    return fallback;
  }
}

export default function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<IslandScene | null>(null);
  const builtFor = useMemo(readBuiltFor, []);

  const phase = useGameStore((s) => s.phase);
  const level = useGameStore((s) => s.level);
  const grid = useGameStore((s) => s.grid);
  const inventory = useGameStore((s) => s.inventory);
  const selectedTile = useGameStore((s) => s.selectedTile);
  const rotation = useGameStore((s) => s.rotation);
  const hoverCell = useGameStore((s) => s.hoverCell);
  const hoveredClueId = useGameStore((s) => s.hoveredClueId);
  const hintCell = useGameStore((s) => s.hintCell);
  const hintTile = useGameStore((s) => s.hintTile);
  const helpType = useGameStore((s) => s.helpType);
  const dogName = useGameStore((s) => s.dogName);
  const freeOrbit = useGameStore((s) => s.freeOrbit);
  const muted = useGameStore((s) => s.muted);
  const lastEvent = useGameStore((s) => s.lastEvent);
  const loadSeq = useGameStore((s) => s.loadSeq);
  const [noWebgl, setNoWebgl] = useState(false);
  const [helpStuck, setHelpStuck] = useState(false);

  // Create the 3D scene once.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let scene: IslandScene;
    try {
      scene = new IslandScene(host, {
      onCellHover: (cell) => useGameStore.getState().setHoverCell(cell),
      onCellClick: (cell, button) => {
        sfx.unlock();
        const st = useGameStore.getState();
        if (button === 'right') st.rotateAt(cell);
        else st.clickCell(cell);
      },
      });
    } catch (e) {
      console.warn('[clovercroft] 3D scene unavailable', e);
      setNoWebgl(true);
      return;
    }
    scene.onBark = () => sfx.bark();
    sceneRef.current = scene;
    const s = useGameStore.getState();
    scene.loadLevel(s.level, s.grid);
    scene.setDogName(s.dogName.trim() || 'Biscuit');
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Unlock audio on the first gesture anywhere.
  useEffect(() => {
    const unlock = () => sfx.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // New level (or a replay of the same one): rebuild the island and set the biome sky.
  useEffect(() => {
    sceneRef.current?.loadLevel(level, useGameStore.getState().grid);
    const b = BIOMES[level.biome];
    document.body.style.setProperty('--bg-top', b.skyTop);
    document.body.style.setProperty('--bg-bottom', b.skyBottom);
  }, [level, loadSeq]);

  useEffect(() => {
    sceneRef.current?.syncGrid(grid);
  }, [grid]);

  // Ghost preview.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (phase !== 'playing' || !hoverCell || !selectedTile || tileAt(grid, hoverCell)) {
      scene.setGhost(null, null, rotation, true);
      return;
    }
    const valid = (inventory[selectedTile] ?? 0) > 0 && !placementError(grid, hoverCell, selectedTile);
    scene.setGhost(hoverCell, selectedTile, rotation, valid);
  }, [phase, hoverCell, selectedTile, rotation, grid, inventory]);

  // Clue hover highlight.
  useEffect(() => {
    const clue = level.clues.find((c) => c.id === hoveredClueId);
    sceneRef.current?.highlightCells(clue ? safe(() => cellsForRule(grid, clue.rule), []) : []);
  }, [hoveredClueId, level, grid]);

  useEffect(() => {
    sceneRef.current?.setHint(hintCell && hintTile ? { cell: hintCell, type: hintTile.type, rotation: hintTile.rotation } : null);
  }, [hintCell, hintTile]);

  // Help overlay: solver-backed tint, run in a worker. Green = a full solution is still possible there.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setAllowed([], []);
    setHelpStuck(false);
    if (!helpType || phase !== 'playing' || helpType !== selectedTile || !(inventory[helpType] ?? 0)) return;
    return runHelp({ level, grid, clues: level.clues, type: helpType, inventory }, (r) => {
      if (r.status === 'stuck') setHelpStuck(true);
      else scene.setAllowed(r.ok, r.bad);
    });
  }, [helpType, phase, grid, level, selectedTile, inventory, loadSeq]);

  useEffect(() => {
    sceneRef.current?.setDogName(dogName.trim() || 'Biscuit');
  }, [dogName]);

  useEffect(() => {
    sfx.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    sceneRef.current?.setFreeOrbit(freeOrbit);
  }, [freeOrbit]);

  // Victory sequence.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (phase === 'victory') {
      const route = safe(() => computeVictoryRoute(useGameStore.getState().grid), null);
      scene.playVictory(route, useGameStore.getState().dogName.trim() || 'Biscuit');
      return () => scene.stopVictory();
    }
  }, [phase]);

  // Sound for game events.
  useEffect(() => {
    if (!lastEvent) return;
    switch (lastEvent.kind) {
      case 'place':
        sfx.clack();
        break;
      case 'pickup':
        sfx.pop();
        break;
      case 'rotate':
        sfx.tick();
        break;
      case 'clueSolved':
        sfx.clack();
        sfx.chime();
        break;
      case 'victory':
        sfx.clack();
        sfx.arpeggio();
        break;
      case 'invalid':
      case 'load':
        break;
    }
  }, [lastEvent]);

  return (
    <div className={`app phase-${phase}`}>
      <div ref={hostRef} className="scene-host" onContextMenu={(e) => e.preventDefault()} />
      {noWebgl && (
        <div className="no-webgl" role="alert">
          This browser could not start 3D graphics. Try turning on hardware acceleration, or open Clovercroft in another browser.
        </div>
      )}
      <TopBar />
      <HintWait />
      {helpStuck && (
        <div className="help-stuck" role="status">
          One of your tiles is in a spot that cannot work. Try moving one.
        </div>
      )}
      <ClueBoard />
      <TileTray />
      <VictoryOverlay />
      <TitleModal builtFor={builtFor} />
    </div>
  );
}
