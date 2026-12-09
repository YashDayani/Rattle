import { installFloatingIndicator } from '@src/indicator';

type ContentUiGlobal = typeof globalThis & { __rattleFloatingControlInstalled?: boolean };

const contentUiGlobal = globalThis as ContentUiGlobal;

// The runtime lives in every frame to preserve insertion targets. The control
// belongs only to the visible top-level page, so it never duplicates in iframes.
if (window.top === window && !contentUiGlobal.__rattleFloatingControlInstalled) {
  contentUiGlobal.__rattleFloatingControlInstalled = true;
  installFloatingIndicator();
}
