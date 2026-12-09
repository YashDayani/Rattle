import { cn } from '../utils.js';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';

type CardProps = ComponentPropsWithoutRef<'section'>;

type RowProps = {
  title: ReactNode;
  detail?: ReactNode;
  /** Controls on the right: a switch, a dropdown, a button. */
  trailing?: ReactNode;
  leading?: ReactNode;
  className?: string;
  children?: ReactNode;
};

/** The app's Card: a 16px-radius block in the card colour; rows inside are divided by inset lines. */
export const Card = ({ className, ...props }: CardProps) => <section {...props} className={cn('r-card', className)} />;

/** The app's SettingRow: 15 medium title, 15 muted detail, a control on the right. */
export const Row = ({ title, detail, trailing, leading, className, children }: RowProps) => (
  <div className={cn('r-row', className)}>
    {leading}
    <div className="r-row__copy" style={{ flex: 1 }}>
      <div className="r-row__title">{title}</div>
      {detail ? <div className="r-row__detail">{detail}</div> : null}
      {children}
    </div>
    {trailing ? <div className="r-row__trailing">{trailing}</div> : null}
  </div>
);
