import { designTokensCss } from './tokens.js';
import { BRAND_FONT_STACK } from '../utils/brand-font.js';

/**
 * The in-page UI (dictation pill, meeting prompt and badge, toasts) borrows the
 * Mac app's Flow Bar (FlowBar.swift): a black capsule with a 1px #30302f edge
 * that lights to #5b5b59, white glyphs, thin white capsule bars while
 * listening, three stepping dots while working, and short white messages.
 * Each surface renders in its own closed shadow root with this stylesheet.
 */
const FLOW_BAR_CSS = `
${designTokensCss(':host')}
:host { all: initial; }
* { box-sizing: border-box; }
.flow { align-items:center; background:var(--flow-fill); border:1px solid var(--flow-edge); border-radius:999px; box-shadow:0 2px 16px rgba(0,0,0,.28); color:var(--flow-ink); display:inline-flex; font:500 12px/1 ${BRAND_FONT_STACK}; gap:8px; height:34px; letter-spacing:0; padding:0 14px; transition:background var(--motion-quick), border-color var(--motion-quick), padding var(--motion-standard), gap var(--motion-standard); white-space:nowrap; }
button.flow { appearance:none; cursor:pointer; margin:0; }
button.flow:hover, .flow--lit { background:var(--flow-edge); border-color:var(--flow-edge-lit); }
button.flow:active { transform:scale(.97); }
button.flow:focus-visible, .flow-btn:focus-visible { outline:2px solid #fff; outline-offset:2px; }
.flow-icon { display:block; flex-shrink:0; }
.wave { align-items:center; display:flex; gap:2.5px; height:22px; }
.wave i { background:#fff; border-radius:999px; display:block; height:4px; transition:height 80ms ease-out; width:2.5px; }
.wave--auto i { animation:flow-wave 1.2s ease-in-out infinite; }
.wave--auto i:nth-child(2n) { animation-delay:-.4s; }
.wave--auto i:nth-child(3n) { animation-delay:-.8s; }
.wave--auto i:nth-child(5n) { animation-delay:-.2s; }
.dots { align-items:center; display:flex; gap:5px; height:22px; }
.dots i { animation:flow-dot .9s steps(1, end) infinite; background:#fff; border-radius:50%; display:block; height:5px; opacity:.35; width:5px; }
.dots i:nth-child(2) { animation-delay:.3s; }
.dots i:nth-child(3) { animation-delay:.6s; }
.rec-dot { animation:flow-pulse 1.6s ease-in-out infinite; background:var(--record); border-radius:50%; display:block; flex-shrink:0; height:9px; width:9px; }
.label { overflow:hidden; text-overflow:ellipsis; }
.muted { color:rgba(255,255,255,.62); }
.time { font-variant-numeric:tabular-nums; }
.warn { color:#f5a04a; }
.flow-btn { appearance:none; background:var(--flow-edge); border:0; border-radius:999px; color:#fff; cursor:pointer; font:600 11.5px/1 ${BRAND_FONT_STACK}; height:24px; padding:0 11px; transition:background var(--motion-quick); }
.flow-btn:hover { background:var(--flow-edge-lit); }
.flow-btn--primary { background:#fff; color:#000; }
.flow-btn--primary:hover { background:#e9e8e1; }
.sr-only { border:0; clip:rect(0 0 0 0); height:1px; margin:-1px; overflow:hidden; padding:0; position:absolute; white-space:nowrap; width:1px; }
@keyframes flow-wave { 0%, 100% { height:4px; } 50% { height:16px; } }
@keyframes flow-dot { 0% { opacity:1; } 33.3% { opacity:.35; } }
@keyframes flow-pulse { 50% { opacity:.4; } }
@media (prefers-reduced-motion: reduce) {
  .flow, .wave i, .flow-btn { transition:none; }
  .wave--auto i, .dots i, .rec-dot { animation:none; }
  .dots i:first-child { opacity:1; }
}
`;

const appendBars = (doc: Document, parent: HTMLElement, count: number): HTMLElement[] =>
  Array.from({ length: count }, () => {
    const bar = doc.createElement('i');
    parent.append(bar);
    return bar;
  });

/** Thin white capsule bars. `auto` animates them for a source with no levels (the Mac app). */
const createWave = (doc: Document, count = 9, auto = false): { element: HTMLSpanElement; bars: HTMLElement[] } => {
  const element = doc.createElement('span');
  element.className = auto ? 'wave wave--auto' : 'wave';
  element.setAttribute('aria-hidden', 'true');
  return { element, bars: appendBars(doc, element, count) };
};

/** The three stepping dots of the processing state. */
const createDots = (doc: Document): HTMLSpanElement => {
  const element = doc.createElement('span');
  element.className = 'dots';
  element.setAttribute('aria-hidden', 'true');
  appendBars(doc, element, 3);
  return element;
};

/** Bar height for a 0..1 level, as the app draws it (4pt plus up to 18pt). */
const waveBarHeight = (level: number): number => 4 + Math.max(0, Math.min(1, level)) * 18;

export { createDots, createWave, FLOW_BAR_CSS, waveBarHeight };
