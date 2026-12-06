// Bottom inventory dock with rotation indicator.
import { useEffect } from 'react';
import { Coffee, Droplets, Flower2, Footprints, Home, PawPrint, RotateCw, Snowflake, Store, TowerControl, TreePine, Trees, Umbrella, Waypoints } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useGameStore } from '../store/gameStore';
import { TILE_DEFS } from '../engine/types';
import type { TileType } from '../engine/types';
import './tiletray.css';

const ICONS: Record<TileType, LucideIcon> = {
  blue_cottage: Home,
  red_cottage: Home,
  yellow_cottage: Home,
  retriever_house: Home,
  bakery: Store,
  flower_shop: Flower2,
  dog_park: PawPrint,
  fountain: Droplets,
  oak_tree: Trees,
  pine_tree: TreePine,
  pond: Droplets,
  flowerbed: Flower2,
  stone_path: Footprints,
  wooden_bridge: Waypoints,
  snowman: Snowflake,
  cocoa_stand: Coffee,
  beach_hut: Umbrella,
  lighthouse: TowerControl,
  road: Footprints,
};

const COMPASS = ['N', 'E', 'S', 'W'];

function typingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
}

export function TileTray() {
  const phase = useGameStore((s) => s.phase);
  const level = useGameStore((s) => s.level);
  const inventory = useGameStore((s) => s.inventory);
  const selected = useGameStore((s) => s.selectedTile);
  const rotation = useGameStore((s) => s.rotation);
  const selectTile = useGameStore((s) => s.selectTile);
  const rotate = useGameStore((s) => s.rotate);

  const types = Object.keys(level.inventory) as TileType[];
  const canRotate = selected !== null && TILE_DEFS[selected].rotatable;

  useEffect(() => {
    if (phase !== 'playing') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typingTarget(e.target)) return;
      if (e.key === 'r' || e.key === 'R') {
        rotate();
        return;
      }
      if (/^[1-9]$/.test(e.key)) {
        const t = types[Number(e.key) - 1];
        if (t && (inventory[t] ?? 0) > 0) selectTile(t);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, types, inventory, rotate, selectTile]);

  return (
    <div className={`tt-dock${phase === 'playing' ? '' : ' tt-gone'}`} onContextMenu={(e) => e.stopPropagation()}>
      <div className="tt-tiles">
        {types.map((t, i) => {
          const def = TILE_DEFS[t];
          const count = inventory[t] ?? 0;
          const Icon = ICONS[t];
          const cls = ['tt-btn'];
          if (selected === t) cls.push('tt-sel');
          if (count === 0) cls.push('tt-empty');
          return (
            <button
              key={t}
              type="button"
              className={cls.join(' ')}
              disabled={count === 0}
              onClick={() => selectTile(t)}
              title={`${def.label} (${i + 1})`}
              aria-pressed={selected === t}
            >
              <span className="tt-icon" style={{ background: def.color }}>
                <Icon size={20} strokeWidth={2.4} />
              </span>
              <span className="tt-label">{def.label}</span>
              <span className="tt-count">{count}</span>
              {i < 9 && <span className="tt-key">{i + 1}</span>}
            </button>
          );
        })}
      </div>
      <div className={`tt-rot${canRotate ? '' : ' tt-rot-off'}`}>
        <div className="tt-compass" aria-label={`Facing ${COMPASS[rotation]}`}>
          <span className="tt-n">N</span>
          <span className="tt-arrow" style={{ transform: `rotate(${rotation * 90}deg)` }} />
        </div>
        <button type="button" className="tt-rbtn" onClick={rotate} disabled={!canRotate} aria-label="Rotate">
          <RotateCw size={18} />
        </button>
        <div className="tt-cap">R / right-click to rotate</div>
      </div>
    </div>
  );
}
