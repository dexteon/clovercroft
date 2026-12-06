// Minimal victory banner with Next Level / Replay / Free Orbit.
import { Leaf, Move3d, Orbit, RotateCcw, ArrowRight, Home } from 'lucide-react';
import { useGameStore } from '../store/gameStore';
import { LEVELS } from '../levels';
import './victory.css';

const LEAVES = Array.from({ length: 10 }, (_, i) => ({
  left: 6 + i * 9.5,
  delay: (i % 5) * 0.35,
  dur: 3.2 + (i % 4) * 0.5,
  drift: (i % 2 ? 1 : -1) * (20 + (i % 3) * 14),
  color: ['#7cb342', '#e6a145', '#a3b35a', '#6dbb4a'][i % 4],
}));

export function VictoryOverlay() {
  const phase = useGameStore((s) => s.phase);
  const dogName = useGameStore((s) => s.dogName);
  const level = useGameStore((s) => s.level);
  const levelIndex = useGameStore((s) => s.levelIndex);
  const freeOrbit = useGameStore((s) => s.freeOrbit);
  const setFreeOrbit = useGameStore((s) => s.setFreeOrbit);
  const nextLevel = useGameStore((s) => s.nextLevel);
  const replay = useGameStore((s) => s.replay);

  if (phase !== 'victory') return null;
  const last = levelIndex >= LEVELS.length - 1;

  return (
    <div className="victory-root">
      <div className="confetti" aria-hidden="true">
        {LEAVES.map((l, i) => (
          <Leaf
            key={i}
            size={18}
            fill={l.color}
            color={l.color}
            style={
              {
                left: `${l.left}%`,
                animationDelay: `${l.delay}s`,
                animationDuration: `${l.dur}s`,
                '--drift': `${l.drift}px`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
      <div className="victory-banner" role="status">
        <h2>Hooray! {dogName} loves the new neighborhood!</h2>
        <p>{level.name}</p>
        <div className="victory-actions">
          <button className="vbtn vbtn-primary" aria-label={last ? 'Back to title' : 'Next level'} onClick={nextLevel}>
            {last ? <Home size={18} /> : <ArrowRight size={18} />}
            {last ? 'Back to title' : 'Next Level'}
          </button>
          <button className="vbtn" aria-label="Replay level" onClick={replay}>
            <RotateCcw size={18} /> Replay
          </button>
          <button
            className={'vbtn' + (freeOrbit ? ' vbtn-on' : '')}
            aria-label="Free orbit"
            aria-pressed={freeOrbit}
            onClick={() => setFreeOrbit(!freeOrbit)}
          >
            {freeOrbit ? <Move3d size={18} /> : <Orbit size={18} />} Free Orbit
          </button>
        </div>
      </div>
    </div>
  );
}
