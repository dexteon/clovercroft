// Left-side corkboard of postcard clues.
import { useEffect, useRef, useState } from 'react';
import { Check, ClipboardList, X } from 'lucide-react';
import { useGameStore } from '../store/gameStore';
import type { RuleStatus } from '../engine/types';
import './clueboard.css';

function tiltFor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return ((Math.abs(h) % 1000) / 1000) * 4.4 - 2.2;
}

export function ClueBoard() {
  const phase = useGameStore((s) => s.phase);
  const level = useGameStore((s) => s.level);
  const statuses = useGameStore((s) => s.ruleStatuses);
  const hoveredId = useGameStore((s) => s.hoveredClueId);
  const setHoveredClue = useGameStore((s) => s.setHoveredClue);
  const [open, setOpen] = useState(false);
  const [popped, setPopped] = useState<string[]>([]);
  const prev = useRef<{ levelId: number; statuses: RuleStatus[] } | null>(null);

  useEffect(() => {
    const last = prev.current;
    prev.current = { levelId: level.id, statuses };
    if (!last || last.levelId !== level.id) {
      setPopped([]);
      return;
    }
    const fresh: string[] = [];
    level.clues.forEach((c, i) => {
      if (statuses[i] === 'satisfied' && last.statuses[i] !== 'satisfied') fresh.push(c.id);
    });
    if (fresh.length === 0) {
      setPopped([]);
      return;
    }
    setPopped(fresh);
    const t = window.setTimeout(() => setPopped([]), 700);
    return () => window.clearTimeout(t);
  }, [statuses, level]);

  const visible = phase === 'playing';
  const done = statuses.filter((s) => s === 'satisfied').length;

  return (
    <>
      <button
        type="button"
        className={`cb-toggle${visible ? '' : ' cb-gone'}`}
        aria-expanded={open}
        aria-label="Toggle village requests"
        onClick={() => setOpen((o) => !o)}
      >
        <ClipboardList size={18} />
        <span>
          {done}/{level.clues.length}
        </span>
      </button>
      <aside
        className={`cb-board${visible ? '' : ' cb-gone'}${open ? ' cb-open' : ''}`}
        aria-label="Village requests"
        onContextMenu={(e) => e.stopPropagation()}
      >
        <div className="cb-frame">
          <div className="cb-head">
            <h2>Village Requests</h2>
            <button type="button" className="cb-close" aria-label="Close" onClick={() => setOpen(false)}>
              <X size={16} />
            </button>
          </div>
          <div className="cb-cork">
            {level.clues.map((clue, i) => {
              const st: RuleStatus = statuses[i] ?? 'pending';
              const cls = ['cb-card', `cb-${st}`];
              if (hoveredId === clue.id) cls.push('cb-hover');
              if (popped.includes(clue.id)) cls.push('cb-pop');
              return (
                <div
                  key={clue.id}
                  className={cls.join(' ')}
                  style={{ ['--tilt' as string]: `${tiltFor(clue.id).toFixed(2)}deg` }}
                  onMouseEnter={() => setHoveredClue(clue.id)}
                  onMouseLeave={() => setHoveredClue(null)}
                >
                  <span className="cb-pin" />
                  <span className="cb-badge" aria-hidden="true">
                    {clue.icon}
                  </span>
                  <div className="cb-body">
                    <div className="cb-speaker">{clue.speaker}</div>
                    <div className="cb-text">{clue.text}</div>
                  </div>
                  <span className="cb-state" aria-label={st}>
                    {st === 'satisfied' && <Check size={13} strokeWidth={3.5} />}
                    {st === 'violated' && <i className="cb-dot" />}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    </>
  );
}
