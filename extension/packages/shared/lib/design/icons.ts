/**
 * Lucide line icons (ISC licence, lucide.dev), as plain element data so the
 * React pages and the DOM-built in-page UI draw the same glyphs. All share
 * Lucide's 24×24 grid, `fill="none"`, round caps and joins; stroke width is set
 * by the caller (1.5–2, as in the Mac app).
 */

type IconNode = readonly (readonly [tag: 'path' | 'circle' | 'rect' | 'line', attrs: Record<string, string>])[];

const p = (d: string) => ['path', { d }] as const;
const circle = (cx: string, cy: string, r: string, extra: Record<string, string> = {}) =>
  ['circle', { cx, cy, r, ...extra }] as const;

const ICONS = {
  /** The Rattle logo: five symmetric sound bars, in the Mac app icon's 21:44:67 proportions. */
  rattle: [p('M3 10v4'), p('M7.5 6.5v11'), p('M12 3v18'), p('M16.5 6.5v11'), p('M21 10v4')],
  mic: [p('M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z'), p('M19 10v2a7 7 0 0 1-14 0v-2'), p('M12 19v3')],
  meeting: [circle('12', '12', '10'), circle('12', '12', '1')],
  note: [
    p('M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z'),
    p('M14 2v4a2 2 0 0 0 2 2h4'),
    p('M10 9H8'),
    p('M16 13H8'),
    p('M16 17H8'),
  ],
  sparkles: [
    p(
      'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z',
    ),
    p('M20 3v4'),
    p('M22 5h-4'),
    p('M4 17v2'),
    p('M5 18H3'),
  ],
  ask: [p('M7.9 20A9 9 0 1 0 4 16.1L2 22Z'), p('M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3'), p('M12 17h.01')],
  users: [
    p('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'),
    circle('9', '7', '4'),
    p('M22 21v-2a4 4 0 0 0-3-3.87'),
    p('M16 3.13a4 4 0 0 1 0 7.75'),
  ],
  mail: [
    ['rect', { width: '20', height: '16', x: '2', y: '4', rx: '2' }],
    p('m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7'),
  ],
  link: [
    p('M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71'),
    p('M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'),
  ],
  unlink: [
    p('m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71'),
    p('m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71'),
    p('M8 2v3'),
    p('M2 8h3'),
    p('M16 19v3'),
    p('M19 16h3'),
  ],
  laptop: [
    p('M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16'),
  ],
  browser: [['rect', { x: '2', y: '4', width: '20', height: '16', rx: '2' }], p('M10 4v4'), p('M2 8h20'), p('M6 4v4')],
  globe: [circle('12', '12', '10'), p('M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20'), p('M2 12h20')],
  warn: [p('m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3'), p('M12 9v4'), p('M12 17h.01')],
  check: [p('M20 6 9 17l-5-5')],
  x: [p('M18 6 6 18'), p('m6 6 12 12')],
  settings: [
    p(
      'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
    ),
    circle('12', '12', '3'),
  ],
  stop: [['rect', { width: '14', height: '14', x: '5', y: '5', rx: '2' }]],
  activity: [
    p(
      'M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2',
    ),
  ],
  history: [p('M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8'), p('M3 3v5h5'), p('M12 7v5l4 2')],
  chevronRight: [p('m9 18 6-6-6-6')],
  chevronDown: [p('m6 9 6 6 6-6')],
  arrowRight: [p('M5 12h14'), p('m12 5 7 7-7 7')],
  arrowLeft: [p('m12 19-7-7 7-7'), p('M19 12H5')],
  keyboard: [
    p('M10 8h.01'),
    p('M12 12h.01'),
    p('M14 8h.01'),
    p('M16 12h.01'),
    p('M18 8h.01'),
    p('M6 8h.01'),
    p('M7 16h10'),
    p('M8 12h.01'),
    ['rect', { width: '20', height: '16', x: '2', y: '4', rx: '2' }],
  ],
  shield: [
    p(
      'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
    ),
    p('m9 12 2 2 4-4'),
  ],
  key: [
    p(
      'M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z',
    ),
    circle('16.5', '7.5', '.5', { fill: 'currentColor' }),
  ],
  palette: [
    circle('13.5', '6.5', '.5', { fill: 'currentColor' }),
    circle('17.5', '10.5', '.5', { fill: 'currentColor' }),
    circle('8.5', '7.5', '.5', { fill: 'currentColor' }),
    circle('6.5', '12.5', '.5', { fill: 'currentColor' }),
    p(
      'M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z',
    ),
  ],
  bookmark: [p('m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z'), p('M12 7v6'), p('M15 10H9')],
  audioLines: [p('M2 10v3'), p('M6 6v11'), p('M10 3v18'), p('M14 8v7'), p('M18 5v13'), p('M22 10v3')],
  search: [circle('11', '11', '8'), p('m21 21-4.3-4.3')],
  info: [circle('12', '12', '10'), p('M12 16v-4'), p('M12 8h.01')],
  copy: [
    ['rect', { width: '14', height: '14', x: '8', y: '8', rx: '2', ry: '2' }],
    p('M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'),
  ],
  trash: [
    p('M3 6h18'),
    p('M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6'),
    p('M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2'),
    p('M10 11v6'),
    p('M14 11v6'),
  ],
  pin: [
    p('M12 17v5'),
    p(
      'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
    ),
  ],
  /** Re-insert into the page: Lucide corner-down-left. */
  insert: [p('M20 4v7a4 4 0 0 1-4 4H4'), p('m9 10-5 5 5 5')],
  wand: [
    p(
      'm21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72',
    ),
    p('m14 7 3 3'),
    p('M5 6v4'),
    p('M19 14v4'),
    p('M10 2v2'),
    p('M7 8H3'),
    p('M21 16h-4'),
    p('M11 3H9'),
  ],
} satisfies Record<string, IconNode>;

type IconName = keyof typeof ICONS;

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Builds an icon with DOM calls, never innerHTML: the in-page UI runs inside
 * pages that may enforce Trusted Types.
 */
const createIconElement = (doc: Document, name: IconName, size = 16, strokeWidth = 1.75): SVGSVGElement => {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24',
    width: String(size),
    height: String(size),
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': String(strokeWidth),
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  }))
    svg.setAttribute(key, value);
  for (const [tag, attrs] of ICONS[name] as IconNode) {
    const child = doc.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) child.setAttribute(key, value);
    svg.append(child);
  }
  return svg;
};

export { createIconElement, ICONS };
export type { IconName, IconNode };
