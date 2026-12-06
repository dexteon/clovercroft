// Top HUD: level name and world, Hint, mute, back to title.
import { Eye, Home, Lightbulb, Volume2, VolumeX } from 'lucide-react';
import { useGameStore } from '../store/gameStore';
import './topbar.css';

export function TopBar() {
  const phase = useGameStore((s) => s.phase);
  const level = useGameStore((s) => s.level);
  const levelIndex = useGameStore((s) => s.levelIndex);
  const inventory = useGameStore((s) => s.inventory);
  const muted = useGameStore((s) => s.muted);
  const goToTitle = useGameStore((s) => s.goToTitle);
  const requestHint = useGameStore((s) => s.requestHint);
  const showAllowed = useGameStore((s) => s.helpType !== null);
  const requestHelp = useGameStore((s) => s.requestHelp);
  const setMuted = useGameStore((s) => s.setMuted);

  // Rendered during victory too so it can fade out; hidden on title.
  if (phase === 'title') return null;
  const visible = phase === 'playing';

  const left = Object.values(inventory).reduce<number>((a, n) => a + (n ?? 0), 0);
  // Level number within its world: count earlier levels with the same world.
  const m = (levelIndex - firstIndexOfWorld(level.world, levelIndex)) + 1;

  return (
    <div
      className={'topbar fade-hud' + (visible ? '' : ' topbar-hidden')}
      aria-hidden={!visible}
      inert={!visible}
    >
      <div className="topbar-left">
        <button className="tb-btn tb-icon" aria-label="Back to title" onClick={goToTitle}>
          <Home size={20} />
        </button>
        <div className="tb-badge">
          World {level.world} <span aria-hidden="true">&middot;</span> Level {m}: {level.name}
        </div>
      </div>
      <div className="topbar-right">
        <div className="tb-left" aria-label={`${left} tiles left`}>
          {left} left
        </div>
        <button
          className={'tb-btn tb-help' + (showAllowed ? ' tb-help-on' : '')}
          aria-label="Show where this tile can go"
          title="Show where this tile can go"
          aria-pressed={showAllowed}
          onClick={requestHelp}
        >
          <Eye size={18} /> <span className="tb-hint-text">Help</span>
        </button>
        <button className="tb-btn tb-hint" aria-label="Hint" onClick={requestHint}>
          <Lightbulb size={18} /> <span className="tb-hint-text">Hint</span>
        </button>
        <button
          className="tb-btn tb-icon"
          aria-label={muted ? 'Unmute' : 'Mute'}
          aria-pressed={muted}
          onClick={() => setMuted(!muted)}
        >
          {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
        </button>
      </div>
    </div>
  );
}

import { LEVELS } from '../levels';

function firstIndexOfWorld(world: number, upTo: number): number {
  for (let i = 0; i <= upTo; i++) if (LEVELS[i]?.world === world) return i;
  return upTo;
}
