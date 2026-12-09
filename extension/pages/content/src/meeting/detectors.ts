import type { MeetingPlatform } from '@extension/shared';

/**
 * Call detection for meeting web clients, kept as data so a vendor's markup
 * change is a one-line fix. Selectors lean on roles, aria-labels, ids and
 * data-* test hooks, which change far less often than generated class names.
 * Everything here is best effort: a miss means no prompt, never a broken page.
 */

/** Where a name is read from, relative to the matched element. */
type NameSource =
  | { from: 'aria-label' }
  | { from: 'attr'; name: string }
  | { from: 'text'; selector?: string }
  | { from: 'title'; selector: string };

interface NameRule {
  /** Elements that each stand for one participant. */
  selector: string;
  /** Tried in order; the first non-empty, plausible name wins. */
  names: NameSource[];
}

interface MeetingDetector {
  platform: Exclude<MeetingPlatform, 'other'>;
  matchesHost: (hostname: string) => boolean;
  /** The URL path must match for a call to count (e.g. the Meet code, Zoom's /wc/). */
  path?: RegExp;
  /** Any of these present means the call UI is up. */
  leaveSelectors: string[];
  /** Buttons whose aria-label (or text) matches this also mean the call UI is up. */
  leaveLabel: RegExp;
  participants: NameRule[];
  /** Participant tiles, and the markers inside (or on) a tile that mean "talking now". */
  speakingTiles: NameRule[];
  speakingMarkers: string[];
  title: (doc: Document) => string | undefined;
}

interface CallSnapshot {
  inCall: boolean;
  platform: MeetingDetector['platform'];
  title?: string;
  participants: string[];
  speaking: string[];
}

const MAX_PARTICIPANTS = 200;
const MAX_NAME_LENGTH = 80;

/** Labels that sit where names do but are not people. */
const NOT_A_NAME =
  /^(you|me|presentation|presenting|more options|mute|unmute|pin|unpin|participants?|people|everyone|chat|host|co-host|guest)$/i;

const cleanName = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const name = raw
    .replace(/\s+/g, ' ')
    // "Sam Lee (You)", "Sam Lee (Host)", "Sam Lee, Organizer"
    .replace(/\s*\((you|host|co-host|guest|me|organi[sz]er|presenter|external)\)\s*$/i, '')
    .replace(/,\s*(organi[sz]er|presenter|host)$/i, '')
    .trim();
  if (!name || name.length > MAX_NAME_LENGTH || NOT_A_NAME.test(name)) return null;
  return name;
};

const readName = (element: Element, sources: NameSource[]): string | null => {
  for (const source of sources) {
    let raw: string | null | undefined;
    switch (source.from) {
      case 'aria-label':
        raw = element.getAttribute('aria-label');
        break;
      case 'attr':
        raw = element.getAttribute(source.name);
        break;
      case 'text':
        raw = (source.selector ? element.querySelector(source.selector) : element)?.textContent;
        break;
      case 'title':
        raw = element.querySelector(source.selector)?.getAttribute('title');
        break;
    }
    const name = cleanName(raw);
    if (name) return name;
  }
  return null;
};

const safeQueryAll = (root: ParentNode, selector: string): Element[] => {
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    // A selector the engine rejects must not take detection down with it.
    return [];
  }
};

const safeMatches = (element: Element, selector: string): boolean => {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
};

const collectNames = (doc: Document, rules: NameRule[]): string[] => {
  const seen = new Map<string, string>();
  for (const rule of rules) {
    for (const element of safeQueryAll(doc, rule.selector)) {
      const name = readName(element, rule.names);
      if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
      if (seen.size >= MAX_PARTICIPANTS) return [...seen.values()];
    }
  }
  return [...seen.values()];
};

const isSpeakingTile = (tile: Element, markers: string[]) =>
  markers.some(marker => safeMatches(tile, marker) || safeQueryAll(tile, marker).length > 0);

const hasLeaveControl = (doc: Document, detector: MeetingDetector): boolean => {
  if (detector.leaveSelectors.some(selector => safeQueryAll(doc, selector).length > 0)) return true;
  return safeQueryAll(doc, 'button, [role="button"]').some(button => {
    const label = button.getAttribute('aria-label') ?? button.getAttribute('data-tooltip') ?? button.textContent ?? '';
    return detector.leaveLabel.test(label.trim());
  });
};

/** Drops a vendor prefix or suffix from the tab title ("Meet - Weekly sync" → "Weekly sync"). */
const titleWithout = (doc: Document, pattern: RegExp): string | undefined => {
  const title = doc.title.replace(pattern, '').trim();
  return title || undefined;
};

const MEET_CODE = /^\/[a-z]{3,4}-[a-z]{4}-[a-z]{3,4}(?:\/|$)/i;

const DETECTORS: readonly MeetingDetector[] = [
  {
    platform: 'meet',
    matchesHost: host => host === 'meet.google.com',
    path: MEET_CODE,
    leaveSelectors: ['[aria-label="Leave call"]', '[data-tooltip="Leave call"]'],
    leaveLabel: /^leave call\b/i,
    participants: [
      // People panel rows carry the participant's name as their aria-label.
      { selector: '[role="list"][aria-label="Participants"] [role="listitem"]', names: [{ from: 'aria-label' }] },
      // Video tiles: data-participant-id is a long-standing test hook; the name
      // is the tile's untranslated label, or data-self-name on your own tile.
      {
        selector: '[data-participant-id]',
        names: [
          { from: 'text', selector: '[data-self-name]' },
          { from: 'text', selector: '.notranslate' },
        ],
      },
    ],
    speakingTiles: [
      {
        selector: '[data-participant-id]',
        names: [
          { from: 'text', selector: '[data-self-name]' },
          { from: 'text', selector: '.notranslate' },
        ],
      },
    ],
    // Guesses to verify in a live call: Meet animates an audio-level element on
    // the speaking tile and has used these hooks for it at various times.
    speakingMarkers: [
      '[data-is-speaking="true"]',
      '[data-speaking="true"]',
      '[data-audio-level]:not([data-audio-level="0"])',
      '[aria-label$=" is speaking"]',
    ],
    title: doc => titleWithout(doc, /^(google\s+)?meet\s*[-–—:]\s*|\s*[-–—]\s*google meet$/i),
  },
  {
    platform: 'zoom',
    matchesHost: host => host === 'zoom.us' || host.endsWith('.zoom.us'),
    path: /^\/wc\//i,
    leaveSelectors: ['.footer__leave-btn', 'button[aria-label="Leave"]', '[data-testid="leave-button"]'],
    leaveLabel: /^leave( meeting)?$/i,
    participants: [
      { selector: '.participants-item__display-name', names: [{ from: 'text' }] },
      { selector: '[aria-label*="participant" i] [role="listitem"]', names: [{ from: 'aria-label' }] },
      { selector: '.video-avatar__avatar-name', names: [{ from: 'text' }] },
    ],
    speakingTiles: [
      {
        selector: '.speaker-active-container__video-frame',
        names: [{ from: 'text', selector: '.video-avatar__avatar-name' }],
      },
      { selector: '.video-avatar__avatar', names: [{ from: 'text', selector: '.video-avatar__avatar-name' }] },
    ],
    speakingMarkers: [
      '.speaker-active-container__video-frame',
      '[class*="avatar--speaking"]',
      '[class*="active-speaker"]',
    ],
    title: doc => titleWithout(doc, /\s*[-–—|]\s*zoom$|^zoom\s*[-–—|]\s*/i),
  },
  {
    platform: 'teams',
    matchesHost: host => host === 'teams.microsoft.com' || host === 'teams.live.com',
    leaveSelectors: ['#hangup-button', '[data-tid="hangup-main-btn"]', '[data-tid="call-hangup"]'],
    // "Leave", "Leave (Ctrl+Shift+H)", "Hang up": not "Leave chat" or "Leave team".
    leaveLabel: /^(leave|hang up)(\s*\(|$)/i,
    participants: [
      {
        selector: '[data-tid^="participantsInCall-"]',
        names: [{ from: 'title', selector: '[title]' }, { from: 'text' }],
      },
      {
        selector: '[data-cid="roster-participant"]',
        names: [{ from: 'title', selector: 'span[title]' }, { from: 'text' }],
      },
      {
        selector: '[data-tid="video-tile"], [data-stream-type]',
        names: [{ from: 'attr', name: 'data-tid-name' }, { from: 'aria-label' }],
      },
    ],
    speakingTiles: [
      {
        selector: '[data-tid="video-tile"], [data-stream-type]',
        names: [{ from: 'attr', name: 'data-tid-name' }, { from: 'aria-label' }],
      },
    ],
    // Teams draws a "voice level" outline around the speaking tile.
    speakingMarkers: ['[data-tid="voice-level-stream-outline"]:not([hidden])', '[data-is-speaking="true"]'],
    title: doc => titleWithout(doc, /^\(\d+\)\s*|\s*\|\s*microsoft teams.*$/gi),
  },
];

const detectorFor = (location: Pick<Location, 'hostname' | 'pathname'>): MeetingDetector | undefined =>
  DETECTORS.find(
    detector => detector.matchesHost(location.hostname) && (!detector.path || detector.path.test(location.pathname)),
  );

/** True on any page a detector could ever fire on, so other sites skip the watcher entirely. */
const isMeetingHost = (hostname: string): boolean => DETECTORS.some(detector => detector.matchesHost(hostname));

const readCall = (doc: Document, location: Pick<Location, 'hostname' | 'pathname'>): CallSnapshot | null => {
  const detector = detectorFor(location);
  if (!detector) return null;
  const inCall = hasLeaveControl(doc, detector);
  if (!inCall) return { inCall, platform: detector.platform, participants: [], speaking: [] };

  const speaking = new Set<string>();
  for (const rule of detector.speakingTiles) {
    for (const tile of safeQueryAll(doc, rule.selector)) {
      if (!isSpeakingTile(tile, detector.speakingMarkers)) continue;
      const name = readName(tile, rule.names);
      if (name) speaking.add(name);
    }
  }

  return {
    inCall,
    platform: detector.platform,
    title: detector.title(doc),
    participants: collectNames(doc, detector.participants),
    speaking: [...speaking],
  };
};

export { cleanName, DETECTORS, detectorFor, isMeetingHost, readCall };
export type { CallSnapshot, MeetingDetector, NameRule, NameSource };
