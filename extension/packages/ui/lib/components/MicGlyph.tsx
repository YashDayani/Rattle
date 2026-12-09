type MicGlyphProps = {
  className?: string;
  size?: number;
};

export const MicGlyph = ({ className, size = 34 }: MicGlyphProps) => (
  <svg aria-hidden="true" className={className} fill="none" height={size} viewBox="0 0 24 24" width={size}>
    <rect height="11" rx="4" stroke="currentColor" strokeWidth="1.75" width="8" x="8" y="2.5" />
    <path d="M5.5 11.25a6.5 6.5 0 0 0 13 0M12 17.75v3.75M8.75 21.5h6.5" stroke="currentColor" strokeWidth="1.75" />
  </svg>
);
