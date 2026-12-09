import type { CSSProperties } from 'react';

interface ILoadingSpinnerProps {
  size?: number;
}

export const LoadingSpinner = ({ size }: ILoadingSpinnerProps) => (
  <div className="mono-loading-spinner">
    <span
      aria-label="Loading"
      className="mono-loading-spinner__ring"
      role="status"
      style={{ '--spinner-size': `${size ?? 36}px` } as CSSProperties}
    />
  </div>
);
