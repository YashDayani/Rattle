import { Icon } from './Icon.js';
import type { IconName } from '@extension/shared';
import type { ReactNode } from 'react';

type EmptyStateProps = {
  icon: IconName;
  title: string;
  children?: ReactNode;
};

/** Centred empty-list message as the app draws it: muted glyph, serif heading, a hint. */
export const EmptyState = ({ icon, title, children }: EmptyStateProps) => (
  <div className="r-empty">
    <Icon className="r-empty__glyph" name={icon} size={28} strokeWidth={1.5} />
    <p className="r-empty__title">{title}</p>
    {children ? <div className="r-empty__hint">{children}</div> : null}
  </div>
);
