import { claimPage } from '@extension/shared';
import { installFloatingIndicator, removeStalePills } from '@src/indicator';

// The runtime lives in every frame to preserve insertion targets. The control
// belongs only to the visible top-level page, so it never duplicates in iframes. After an extension update
// the new copy removes the old version's pill (claimPage) instead of adding a second one.
if (window.top === window) {
  let destroy: (() => void) | undefined;
  if (claimPage('content-ui', () => destroy?.())) {
    removeStalePills();
    destroy = installFloatingIndicator();
  }
}
