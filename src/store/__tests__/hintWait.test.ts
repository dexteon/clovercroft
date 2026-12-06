import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HINT_WAIT_MS, useGameStore } from '../gameStore';

describe('hint wait', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useGameStore.getState().startGame(0);
  });
  afterEach(() => {
    useGameStore.getState().goToTitle();
    vi.useRealTimers();
  });

  it('holds the hint back until the countdown ends', () => {
    useGameStore.getState().requestHint();
    let s = useGameStore.getState();
    expect(s.hintWaitUntil).not.toBeNull();
    expect(s.hintCell).toBeNull();
    vi.advanceTimersByTime(HINT_WAIT_MS - 1);
    expect(useGameStore.getState().hintCell).toBeNull();
    vi.advanceTimersByTime(1);
    s = useGameStore.getState();
    expect(s.hintWaitUntil).toBeNull();
    expect(s.hintCell).not.toBeNull();
    expect(s.hintTile).not.toBeNull();
  });

  it('ignores a second press during the countdown', () => {
    useGameStore.getState().requestHint();
    const until = useGameStore.getState().hintWaitUntil;
    vi.advanceTimersByTime(5000);
    useGameStore.getState().requestHint();
    expect(useGameStore.getState().hintWaitUntil).toBe(until);
  });

  it('cancels when returning to the title', () => {
    useGameStore.getState().requestHint();
    useGameStore.getState().goToTitle();
    vi.advanceTimersByTime(HINT_WAIT_MS * 2);
    const s = useGameStore.getState();
    expect(s.hintWaitUntil).toBeNull();
    expect(s.hintCell).toBeNull();
  });

  it('cancels when a level loads', () => {
    useGameStore.getState().requestHint();
    useGameStore.getState().loadLevel(1);
    vi.advanceTimersByTime(HINT_WAIT_MS * 2);
    const s = useGameStore.getState();
    expect(s.hintWaitUntil).toBeNull();
    expect(s.hintCell).toBeNull();
  });
});
