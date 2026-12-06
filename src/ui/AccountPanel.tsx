// "Save my progress" panel for the title card: create / sign in, or show sync status.
import { Check, Cloud, CloudOff, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { validatePin, validateUsername } from '../net/saveApi';
import './account.css';

export interface AccountPanelProps {
  account: { username: string } | null;
  syncState: 'idle' | 'syncing' | 'saved' | 'offline';
  onSubmit(mode: 'create' | 'login', username: string, pin: string): Promise<string | null>;
  onSignOut(): void;
}

export function AccountPanel({ account, syncState, onSubmit, onSignOut }: AccountPanelProps) {
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (account) {
    return (
      <div className="acct acct-in">
        <span className="acct-who">
          Saving as <strong>{account.username}</strong>
        </span>
        <span className={'acct-chip acct-chip-' + syncState} role="status">
          {syncState === 'syncing' && (
            <>
              <Loader2 size={13} className="acct-spin" aria-hidden="true" /> Saving...
            </>
          )}
          {syncState === 'saved' && (
            <>
              <Check size={13} aria-hidden="true" /> Saved
            </>
          )}
          {syncState === 'offline' && (
            <>
              <CloudOff size={13} aria-hidden="true" /> Offline: saved on this device
            </>
          )}
          {syncState === 'idle' && (
            <>
              <Cloud size={13} aria-hidden="true" /> Ready
            </>
          )}
        </span>
        <button type="button" className="acct-link" onClick={onSignOut}>
          Sign out
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" className="acct acct-toggle" aria-expanded="false" onClick={() => setOpen(true)}>
        <Cloud size={18} aria-hidden="true" />
        <span>Save my progress across devices</span>
      </button>
    );
  }

  const submit = async (mode: 'create' | 'login') => {
    if (pending) return;
    const name = username.trim();
    const bad = validateUsername(name) ?? validatePin(pin);
    if (bad) {
      setError(bad);
      return;
    }
    setError(null);
    setPending(true);
    try {
      const err = await onSubmit(mode, name, pin);
      if (err) setError(err);
      else setPin('');
    } catch {
      setError('Something went wrong, try again');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="acct acct-form" role="group" aria-label="Save my progress">
      <div className="acct-head">
        <Cloud size={18} aria-hidden="true" /> Save my progress
      </div>
      <input
        type="text"
        value={username}
        maxLength={20}
        placeholder="Your name"
        aria-label="Save name"
        autoComplete="username"
        disabled={pending}
        onChange={(e) => setUsername(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit('login');
        }}
      />
      <input
        type="password"
        inputMode="numeric"
        value={pin}
        maxLength={6}
        placeholder="PIN (4 to 6 digits)"
        aria-label="PIN"
        autoComplete="off"
        disabled={pending}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit('login');
        }}
      />
      <div className="acct-buttons">
        <button type="button" className="btn-honey acct-btn" disabled={pending} onClick={() => void submit('create')}>
          Create
        </button>
        <button type="button" className="btn-honey acct-btn" disabled={pending} onClick={() => void submit('login')}>
          Sign in
        </button>
      </div>
      <div className="acct-msg" role="alert" aria-live="polite">
        {pending ? 'One moment...' : error}
      </div>
      <p className="acct-note">
        Pick any name and a 4-digit PIN. Use them on any device to pick up where you left off.
      </p>
    </div>
  );
}
