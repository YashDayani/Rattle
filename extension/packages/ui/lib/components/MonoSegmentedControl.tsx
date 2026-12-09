import { cn } from '../utils.js';

type MonoSegmentedControlOption<T extends string> = {
  description?: string;
  label: string;
  value: T;
};

type MonoSegmentedControlProps<T extends string> = {
  'aria-label': string;
  className?: string;
  onChange: (value: T) => void;
  options: readonly MonoSegmentedControlOption<T>[];
  value: T;
};

export const MonoSegmentedControl = <T extends string>({
  'aria-label': ariaLabel,
  className,
  onChange,
  options,
  value,
}: MonoSegmentedControlProps<T>) => (
  <div className={cn('mono-segmented-control', className)} role="radiogroup" aria-label={ariaLabel}>
    {options.map(option => {
      const isSelected = option.value === value;

      return (
        <button
          aria-checked={isSelected}
          className="mono-segmented-control__item"
          key={option.value}
          onClick={() => onChange(option.value)}
          role="radio"
          type="button">
          <span className="mono-segmented-control__label">{option.label}</span>
          {option.description ? (
            <span className="mono-segmented-control__description">{option.description}</span>
          ) : null}
        </button>
      );
    })}
  </div>
);
