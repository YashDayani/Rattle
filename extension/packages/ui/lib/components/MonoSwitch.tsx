import { cn } from '../utils.js';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';

type MonoSwitchProps = Omit<ComponentPropsWithoutRef<'input'>, 'type'> & {
  description?: ReactNode;
  label: ReactNode;
  labelClassName?: string;
};

export const MonoSwitch = ({ className, description, label, labelClassName, ...props }: MonoSwitchProps) => (
  <label className={cn('mono-switch', labelClassName)}>
    <span className="mono-switch__copy">
      <span className="mono-switch__label">{label}</span>
      {description ? <span className="mono-switch__description">{description}</span> : null}
    </span>
    <input {...props} className={cn('mono-switch__input', className)} type="checkbox" />
    <span aria-hidden="true" className="mono-switch__track">
      <span className="mono-switch__thumb" />
    </span>
  </label>
);
