import { formatDate, relativeTime } from '../src/utils/time';
import { applyReaction, nextReaction } from '../src/utils/reactions';

describe('relativeTime', () => {
  const now = new Date(2026, 5, 15, 12, 0, 0).getTime(); // local time, Jun 15 2026
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const S = 1000;
  const M = 60 * S;
  const H = 60 * M;
  const D = 24 * H;

  it.each([
    [0, 'just now'],
    [44 * S, 'just now'],
    [2 * M, '2m ago'],
    [59 * M, '59m ago'],
    [3 * H, '3h ago'],
    [23 * H, '23h ago'],
    [2 * D, '2d ago'],
    [6 * D, '6d ago'],
  ])('%p ms ago -> %p', (ms, expected) => {
    expect(relativeTime(ago(ms), now)).toBe(expected);
  });

  it('never reports "0m ago" just past the 45s threshold', () => {
    expect(relativeTime(ago(46 * S), now)).toBe('1m ago');
  });

  it('rolls 59.5 minutes up to hours, not "60m ago"', () => {
    expect(relativeTime(ago(59.5 * M), now)).toBe('1h ago');
  });

  it('treats future timestamps (clock skew) as "just now"', () => {
    expect(relativeTime(new Date(now + 5 * M).toISOString(), now)).toBe('just now');
  });

  it('shows month/day for same-year dates older than a week', () => {
    const iso = new Date(2026, 2, 4, 9, 0, 0).toISOString();
    expect(relativeTime(iso, now)).toBe('Mar 4');
  });

  it('includes the year for older years', () => {
    const iso = new Date(2024, 2, 4, 9, 0, 0).toISOString();
    expect(relativeTime(iso, now)).toBe('Mar 4, 2024');
  });

  it('returns empty string for invalid input', () => {
    expect(relativeTime('not a date', now)).toBe('');
  });

  it('defaults "now" to Date.now()', () => {
    expect(relativeTime(new Date().toISOString())).toBe('just now');
  });
});

describe('formatDate', () => {
  it('formats as "Mon D, YYYY"', () => {
    expect(formatDate(new Date(2025, 11, 31, 10).toISOString())).toBe('Dec 31, 2025');
  });
  it('returns empty string for invalid input', () => {
    expect(formatDate('nope')).toBe('');
  });
});

describe('nextReaction', () => {
  it('sets the tapped value when nothing is active', () => {
    expect(nextReaction(0, 1)).toBe(1);
    expect(nextReaction(0, -1)).toBe(-1);
  });
  it('clears to 0 when tapping the active value', () => {
    expect(nextReaction(1, 1)).toBe(0);
    expect(nextReaction(-1, -1)).toBe(0);
  });
  it('switches between like and dislike', () => {
    expect(nextReaction(1, -1)).toBe(-1);
    expect(nextReaction(-1, 1)).toBe(1);
  });
});

describe('applyReaction', () => {
  const base = { likes: 5, dislikes: 2 };
  it('none -> like', () => {
    expect(applyReaction({ ...base, myReaction: 0 }, 1)).toEqual({ likes: 6, dislikes: 2, myReaction: 1 });
  });
  it('none -> dislike', () => {
    expect(applyReaction({ ...base, myReaction: 0 }, -1)).toEqual({ likes: 5, dislikes: 3, myReaction: -1 });
  });
  it('like -> none', () => {
    expect(applyReaction({ ...base, myReaction: 1 }, 0)).toEqual({ likes: 4, dislikes: 2, myReaction: 0 });
  });
  it('like -> dislike moves one count across', () => {
    expect(applyReaction({ ...base, myReaction: 1 }, -1)).toEqual({ likes: 4, dislikes: 3, myReaction: -1 });
  });
  it('dislike -> like moves one count across', () => {
    expect(applyReaction({ ...base, myReaction: -1 }, 1)).toEqual({ likes: 6, dislikes: 1, myReaction: 1 });
  });
  it('never goes negative on inconsistent input', () => {
    expect(applyReaction({ likes: 0, dislikes: 0, myReaction: 1 }, 0)).toEqual({ likes: 0, dislikes: 0, myReaction: 0 });
  });
  it('does not mutate the input', () => {
    const p = { ...base, myReaction: 0 as const };
    applyReaction(p, 1);
    expect(p).toEqual({ ...base, myReaction: 0 });
  });
});
