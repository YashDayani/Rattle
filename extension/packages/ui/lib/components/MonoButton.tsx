import { cn } from '../utils.js';
import type { ComponentPropsWithoutRef } from 'react';

type MonoButtonProps = ComponentPropsWithoutRef<'button'> & {
  size?: 'compact' | 'default' | 'large';
  tone?: 'primary' | 'secondary' | 'quiet' | 'danger';
  /** A square button holding only an icon; give it an aria-label. */
  iconOnly?: boolean;
};

export const MonoButton = ({
  className,
  iconOnly = false,
  size = 'default',
  tone = 'secondary',
  type = 'button',
  ...props
}: MonoButtonProps) => (
  <button
    {...props}
    type={type}
    className={cn(
      'mono-button',
      `mono-button--${tone}`,
      `mono-button--${size}`,
      iconOnly && 'mono-button--icon',
      className,
    )}
  />
);
