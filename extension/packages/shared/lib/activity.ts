import type { ActivityEntry } from './bridge-protocol.js';

/** Where an activity happened: in Rattle for Mac, or in the extension itself. */
type ActivitySource = 'mac' | 'chrome';

interface ActivityItem extends ActivityEntry {
  source: ActivitySource;
}

interface ActivityDay {
  /** "Today", "Yesterday", or a short date. */
  label: string;
  /** Local midnight of the day, for keys. */
  day: number;
  items: ActivityItem[];
}

/** How many of its own entries the extension keeps, matching the app's 200. */
const ACTIVITY_LOG_LIMIT = 200;

const DAY_MS = 86_400_000;

let counter = 0;

/** A unique id for an extension-side entry; never collides with the app's ids. */
const createActivityId = (now: number = Date.now()): string =>
  `chrome-${now.toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const newestFirst = (a: ActivityEntry, b: ActivityEntry) => b.at - a.at || (a.id < b.id ? 1 : -1);

/** Adds an entry to a stored log, newest first, keeping at most `limit`. */
const appendActivity = <T extends ActivityEntry>(log: readonly T[], entry: T, limit = ACTIVITY_LOG_LIMIT): T[] =>
  [entry, ...log.filter(item => item.id !== entry.id)].sort(newestFirst).slice(0, limit);

/**
 * One timeline from the app's entries and the extension's own: tagged with their
 * source, de-duplicated by id (a live event can repeat an entry `activity.list`
 * already returned), newest first.
 */
const mergeActivity = (
  mac: readonly ActivityEntry[],
  chrome: readonly ActivityEntry[],
  limit = ACTIVITY_LOG_LIMIT * 2,
): ActivityItem[] => {
  const byId = new Map<string, ActivityItem>();
  for (const entry of chrome) byId.set(`chrome:${entry.id}`, { ...entry, source: 'chrome' });
  for (const entry of mac) byId.set(`mac:${entry.id}`, { ...entry, source: 'mac' });
  return [...byId.values()].sort(newestFirst).slice(0, limit);
};

const startOfDay = (at: number): number => {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

const dayLabel = (day: number, now: number): string => {
  const today = startOfDay(now);
  if (day === today) return 'Today';
  // Days are compared by midnight, so a DST change still lands on "Yesterday".
  if (day === startOfDay(today - DAY_MS / 2)) return 'Yesterday';
  const sameYear = new Date(day).getFullYear() === new Date(now).getFullYear();
  return new Date(day).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
};

/** Groups a newest-first timeline by local day, as the app's history does. */
const groupActivityByDay = (items: readonly ActivityItem[], now: number = Date.now()): ActivityDay[] => {
  const days: ActivityDay[] = [];
  for (const item of items) {
    const day = startOfDay(item.at);
    let group = days.at(-1);
    if (!group || group.day !== day) {
      group = { day, label: dayLabel(day, now), items: [] };
      days.push(group);
    }
    group.items.push(item);
  }
  return days;
};

/** "Just now", "4 min ago", "2 h ago", then a time of day; activity rows sit under a day heading. */
const formatActivityTime = (at: number, now: number = Date.now()): string => {
  const elapsed = Math.max(0, now - at);
  if (elapsed < 45_000) return 'Just now';
  if (elapsed < 3_600_000) return `${Math.max(1, Math.round(elapsed / 60_000))} min ago`;
  if (elapsed < 6 * 3_600_000) return `${Math.round(elapsed / 3_600_000)} h ago`;
  return new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

export {
  ACTIVITY_LOG_LIMIT,
  appendActivity,
  createActivityId,
  formatActivityTime,
  groupActivityByDay,
  mergeActivity,
  startOfDay,
};
export type { ActivityDay, ActivityItem, ActivitySource };
