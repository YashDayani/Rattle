import { cn } from '../utils.js';
import type { ComponentPropsWithoutRef } from 'react';

type ChipProps = ComponentPropsWithoutRef<'span'> & {
  tone?: 'default' | 'muted' | 'success' | 'warn';
};

/** The app's small "Built-in" label: button fill, 4px radius. */
export const Chip = ({ className, tone = 'default', ...props }: ChipProps) => (
  <span {...props} className={cn('r-chip', tone !== 'default' && `r-chip--${tone}`, className)} />
);
