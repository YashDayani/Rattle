/**
 * The Rattle logo: five symmetric sound bars on an ink tile, drawn with the same proportions as the
 * Mac app's icon (and the extension's toolbar icons, see scripts/make-icons.py).
 */
const BARS: Array<[x: number, height: number]> = [
  [21.2, 21],
  [35.6, 44],
  [50, 67],
  [64.4, 44],
  [78.8, 21],
];
const BAR_WIDTH = 8;

export const AppMark = ({ size = 28 }: { size?: number }) => (
  <span
    aria-hidden="true"
    className="r-app-mark"
    style={{ width: size, height: size, borderRadius: Math.round(size * 0.225) }}>
    <svg width={size} height={size} viewBox="0 0 100 100" fill="currentColor">
      {BARS.map(([x, h]) => (
        <rect key={x} x={x - BAR_WIDTH / 2} y={50 - h / 2} width={BAR_WIDTH} height={h} rx={BAR_WIDTH / 2} />
      ))}
    </svg>
  </span>
);
