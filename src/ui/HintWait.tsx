// Full-screen wait shown while a hint is coming. No skip button.
// An ad could be shown here later; for now it is only a friendly countdown.
import { useEffect, useState } from 'react';
import { PawPrint } from 'lucide-react';
import { useGameStore } from '../store/gameStore';
import './hintwait.css';

export function HintWait() {
  const until = useGameStore((s) => s.hintWaitUntil);
  const kind = useGameStore((s) => s.hintWaitKind);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (until === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [until]);

  if (until === null) return null;
  const secs = Math.max(1, Math.ceil((until - now) / 1000));

  return (
    <div className="hintwait" role="alertdialog" aria-modal="true" aria-label={kind === 'help' ? 'Your help is on the way' : 'Your hint is on the way'}>
      <div className="hintwait-card">
        <div className="hintwait-paws" aria-hidden="true">
          <PawPrint size={34} className="hintwait-paw hintwait-paw-1" />
          <PawPrint size={34} className="hintwait-paw hintwait-paw-2" />
          <PawPrint size={34} className="hintwait-paw hintwait-paw-3" />
        </div>
        <p className="hintwait-title">Taking a little break...</p>
        <p className="hintwait-text">{kind === 'help' ? 'Your help is coming in' : 'Your hint is coming in'}</p>
        <p className="hintwait-count" aria-live="polite">
          {secs}
        </p>
        <p className="hintwait-sub">Stretch, sip some water, and have another look at the clues.</p>
      </div>
    </div>
  );
}
