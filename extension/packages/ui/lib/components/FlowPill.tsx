import { cn } from '../utils.js';
import type { ReactNode } from 'react';

type FlowPillProps = {
  state: 'rest' | 'listening' | 'processing' | 'message';
  children?: ReactNode;
  className?: string;
};

/** The Mac app's Flow Bar pill, drawn in an extension page to show what the app is doing. */
export const FlowPill = ({ state, children, className }: FlowPillProps) => (
  <span aria-hidden="true" className={cn('r-flow', state === 'rest' && 'r-flow--rest', className)}>
    {state === 'listening' ? (
      <span className="r-flow__wave">
        {Array.from({ length: 7 }, (_, index) => (
          <i key={index} />
        ))}
      </span>
    ) : null}
    {state === 'processing' ? (
      <span className="r-flow__dots">
        <i />
        <i />
        <i />
      </span>
    ) : null}
    {state !== 'rest' ? children : null}
  </span>
);
