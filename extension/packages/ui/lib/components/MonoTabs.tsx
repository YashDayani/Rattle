import { Icon } from './Icon.js';
import { cn } from '../utils.js';
import { useId, useRef } from 'react';
import type { IconName } from '@extension/shared';
import type { KeyboardEvent, ReactNode } from 'react';

type MonoTab<T extends string> = {
  content: ReactNode;
  label: string;
  value: T;
  icon?: IconName;
};

type MonoTabsProps<T extends string> = {
  'aria-label': string;
  className?: string;
  onChange: (value: T) => void;
  tabs: readonly MonoTab<T>[];
  value: T;
  /** Vertical tabs are the app's sidebar; the panel sits beside them. */
  orientation?: 'horizontal' | 'vertical';
  /** Rendered above the tab list, inside the sidebar when vertical. */
  listHeader?: ReactNode;
  listFooter?: ReactNode;
};

/**
 * Tabs following the APG pattern: roving tabindex, arrow/Home/End navigation and
 * automatic activation, which suits panels that are already rendered locally and
 * cost nothing to switch between.
 *
 * Drawn as the Mac app's sidebar items: the selected tab gets the `selected`
 * fill. Vertical tabs are the app's Settings sidebar (arrow up/down), with an
 * optional header and footer around the list; horizontal tabs suit the narrow
 * side panel (arrow left/right).
 */
export const MonoTabs = <T extends string>({
  'aria-label': ariaLabel,
  className,
  onChange,
  tabs,
  value,
  orientation = 'horizontal',
  listHeader,
  listFooter,
}: MonoTabsProps<T>) => {
  const baseId = useId();
  const tabRefs = useRef(new Map<T, HTMLButtonElement | null>());
  const activeIndex = Math.max(
    tabs.findIndex(tab => tab.value === value),
    0,
  );
  const active = tabs[activeIndex];

  const moveTo = (index: number) => {
    const next = tabs[(index + tabs.length) % tabs.length];

    if (!next) return;

    onChange(next.value);
    tabRefs.current.get(next.value)?.focus();
  };

  // Lives on each tab rather than the tablist: the tabs are what hold focus under
  // a roving tabindex, so the container never receives the key event itself.
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const vertical = orientation === 'vertical';
    const moves: Record<string, number | undefined> = {
      [vertical ? 'ArrowUp' : 'ArrowLeft']: activeIndex - 1,
      [vertical ? 'ArrowDown' : 'ArrowRight']: activeIndex + 1,
      Home: 0,
      End: tabs.length - 1,
    };
    const target = moves[event.key];

    if (target === undefined) return;

    event.preventDefault();
    moveTo(target);
  };

  return (
    <div className={cn('mono-tabs', orientation === 'vertical' && 'mono-tabs--vertical', className)}>
      <div className="mono-tabs__side">
        {listHeader}
        <div aria-label={ariaLabel} aria-orientation={orientation} className="mono-tabs__list" role="tablist">
          {tabs.map(tab => {
            const isActive = tab.value === active?.value;

            return (
              <button
                aria-controls={`${baseId}-panel-${tab.value}`}
                aria-selected={isActive}
                className="mono-tabs__tab"
                id={`${baseId}-tab-${tab.value}`}
                key={tab.value}
                onClick={() => onChange(tab.value)}
                onKeyDown={handleKeyDown}
                ref={node => {
                  tabRefs.current.set(tab.value, node);
                }}
                role="tab"
                tabIndex={isActive ? 0 : -1}
                type="button">
                {tab.icon ? <Icon name={tab.icon} size={orientation === 'vertical' ? 18 : 15} /> : null}
                {tab.label}
              </button>
            );
          })}
        </div>
        {listFooter}
      </div>

      {active ? (
        <div
          aria-labelledby={`${baseId}-tab-${active.value}`}
          className="mono-tabs__panel"
          id={`${baseId}-panel-${active.value}`}
          role="tabpanel">
          {active.content}
        </div>
      ) : null}
    </div>
  );
};
