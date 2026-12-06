// Title screen: Play, dog naming, level select, "Built for" signpost.
import { Check, Dog, Leaf, PawPrint, Play } from 'lucide-react';
import { useGameStore } from '../store/gameStore';
import { AccountPanel } from './AccountPanel';
import { LEVELS } from '../levels';
import { BIOMES } from '../engine/types';
import './title.css';

export interface TitleModalProps {
  /** Name for the signpost from the ?for= link, or null to show "Built for you". */
  builtFor: string | null;
}

export function TitleModal({ builtFor }: TitleModalProps) {
  const phase = useGameStore((s) => s.phase);
  const dogName = useGameStore((s) => s.dogName);
  const setDogName = useGameStore((s) => s.setDogName);
  const completed = useGameStore((s) => s.completed);
  const startGame = useGameStore((s) => s.startGame);
  const account = useGameStore((s) => s.account);
  const syncState = useGameStore((s) => s.syncState);
  const signIn = useGameStore((s) => s.signIn);
  const signOut = useGameStore((s) => s.signOut);

  if (phase !== 'title') return null;

  const firstOpen = LEVELS.findIndex((l) => !completed.includes(l.id));
  const playIndex = firstOpen === -1 ? 0 : firstOpen;

  const worlds = [...new Set(LEVELS.map((l) => l.world))]
    .map((w) => ({
      world: w,
      levels: LEVELS.map((l, index) => ({ l, index })).filter((x) => x.l.world === w),
    }))
    .filter((w) => w.levels.length > 0);

  return (
    <div className="title-overlay" role="dialog" aria-label="Clovercroft title">
      <div className="title-card">
        <div className="title-flourish" aria-hidden="true">
          <Leaf size={22} />
          <PawPrint size={22} />
          <Leaf size={22} style={{ transform: 'scaleX(-1)' }} />
        </div>
        <h1 className="title-name">Clovercroft</h1>
        <p className="title-sub">A Cozy Island Puzzle</p>

        <button className="btn-honey title-play" aria-label="Play" onClick={() => startGame(playIndex)}>
          <Play size={22} fill="currentColor" />
          <span>Play</span>
        </button>

        <label className="title-dog">
          <span className="title-dog-label">
            <Dog size={18} aria-hidden="true" /> Name your Golden Retriever
          </span>
          <input
            type="text"
            value={dogName}
            maxLength={20}
            placeholder="Biscuit"
            aria-label="Golden Retriever name"
            onChange={(e) => setDogName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) startGame(playIndex);
            }}
          />
        </label>

        <AccountPanel account={account} syncState={syncState} onSubmit={signIn} onSignOut={signOut} />

        <div className="title-worlds">
          {worlds.map(({ world, levels }) => (
            <div className="title-world" key={world}>
              <div className="title-world-name">{levels[0].l.worldName ?? BIOMES[levels[0].l.biome].name}</div>
              <div className="title-world-levels">
                {levels.map(({ l, index }) => {
                  const done = completed.includes(l.id);
                  return (
                    <button
                      key={l.id}
                      className={'lvl-btn' + (done ? ' lvl-done' : '')}
                      aria-label={`Level ${l.id}: ${l.name}${done ? ', completed' : ''}`}
                      onClick={() => startGame(index)}
                    >
                      {l.id}
                      {done && (
                        <span className="lvl-check" aria-hidden="true">
                          <Check size={11} strokeWidth={4} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="signpost" aria-label={`Built for ${builtFor ?? 'you'}`}>
        <div className="signpost-plank">Built for {builtFor ?? 'you'}</div>
        <div className="signpost-post" />
      </div>
    </div>
  );
}
