import { cn } from '../utils.js';
import { ICONS } from '@extension/shared';
import type { IconName } from '@extension/shared';

type IconProps = {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  /** Leave unset for decorative icons; set it when the icon is the only label. */
  label?: string;
};

/** A Lucide line icon from the shared set, at the app's 1.5–2px stroke. */
export const Icon = ({ name, size = 16, strokeWidth = 1.75, className, label }: IconProps) => (
  <svg
    aria-hidden={label ? undefined : true}
    aria-label={label}
    className={cn('r-icon', className)}
    fill="none"
    focusable="false"
    height={size}
    role={label ? 'img' : undefined}
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={strokeWidth}
    viewBox="0 0 24 24"
    width={size}>
    {ICONS[name].map(([Tag, attrs], index) => (
      <Tag key={index} {...attrs} />
    ))}
  </svg>
);
