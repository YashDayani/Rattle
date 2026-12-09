import {
  ACTIVITY_LOG_LIMIT,
  appendActivity,
  createActivityId,
  formatActivityTime,
  groupActivityByDay,
  mergeActivity,
} from '../lib/activity.js';
import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '../lib/bridge-protocol.js';

const at = (iso: string) => new Date(iso).getTime();
const entry = (id: string, when: number, extra: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id,
  at: when,
  feature: 'dictation',
  title: id,
  ok: true,
  ...extra,
});

describe('appendActivity', () => {
  it('keeps the log newest first, replaces a repeated id and caps it', () => {
    let log: ActivityEntry[] = [];
    for (let index = 0; index < ACTIVITY_LOG_LIMIT + 5; index++) log = appendActivity(log, entry(`e${index}`, index));

    expect(log).toHaveLength(ACTIVITY_LOG_LIMIT);
    expect(log[0]?.id).toBe(`e${ACTIVITY_LOG_LIMIT + 4}`);
    expect(log.at(-1)?.id).toBe('e5');

    const replaced = appendActivity(log, entry('e10', 10, { title: 'updated' }));
    expect(replaced.filter(item => item.id === 'e10')).toEqual([expect.objectContaining({ title: 'updated' })]);
  });

  it('honours a custom limit and sorts out-of-order inserts', () => {
    const log = appendActivity([entry('b', 20), entry('a', 10)], entry('c', 15), 2);
    expect(log.map(item => item.id)).toEqual(['b', 'c']);
  });
});

describe('mergeActivity', () => {
  it('tags each side, keeps same ids from different sides apart and drops repeats', () => {
    const merged = mergeActivity(
      [entry('x', 30), entry('x', 30), entry('m', 10)],
      [entry('x', 20), entry('c', 40, { ok: false })],
    );
    expect(merged.map(item => `${item.source}:${item.id}`)).toEqual(['chrome:c', 'mac:x', 'chrome:x', 'mac:m']);
    expect(merged[0]?.ok).toBe(false);
  });

  it('caps the combined timeline', () => {
    const mac = Array.from({ length: 5 }, (_, index) => entry(`m${index}`, index));
    expect(mergeActivity(mac, [], 3).map(item => item.id)).toEqual(['m4', 'm3', 'm2']);
  });
});

describe('groupActivityByDay', () => {
  it('groups by local day with Today and Yesterday labels', () => {
    const now = at('2026-03-12T15:00:00');
    const items = mergeActivity(
      [entry('a', at('2026-03-12T09:00:00')), entry('b', at('2026-03-11T22:00:00'))],
      [entry('c', at('2026-03-12T14:00:00')), entry('d', at('2026-03-05T10:00:00'))],
    );

    const days = groupActivityByDay(items, now);

    expect(days.map(day => day.label.slice(0, 9))).toEqual(['Today', 'Yesterday', expect.any(String)]);
    expect(days[0]?.items.map(item => item.id)).toEqual(['c', 'a']);
    expect(days[2]?.label).not.toMatch(/Today|Yesterday/);
    expect(groupActivityByDay([], now)).toEqual([]);
  });
});

describe('formatActivityTime', () => {
  const now = at('2026-03-12T15:00:00');
  it('reads like the app: just now, minutes, hours, then a time', () => {
    expect(formatActivityTime(now - 10_000, now)).toBe('Just now');
    expect(formatActivityTime(now + 5_000, now)).toBe('Just now');
    expect(formatActivityTime(now - 4 * 60_000, now)).toBe('4 min ago');
    expect(formatActivityTime(now - 2 * 3_600_000, now)).toBe('2 h ago');
    expect(formatActivityTime(now - 8 * 3_600_000, now)).toMatch(/7/);
  });
});

describe('createActivityId', () => {
  it('is unique and marked as the extension’s', () => {
    const ids = new Set(Array.from({ length: 50 }, () => createActivityId(1)));
    expect(ids.size).toBe(50);
    expect([...ids][0]).toMatch(/^chrome-/);
  });
});
