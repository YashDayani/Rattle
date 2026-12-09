# Frictionless Dictation UX Implementation Plan

> **For implementation:** execute this plan in the current workspace. Preserve
> unrelated user changes and use focused tests for each behavior.

**Goal:** Make Blurt ready in already-open pages, insert reliably into the
focused field, and provide an actionable, accessible floating control with
honest shortcut and error feedback.

**Architecture:** The service worker will register future content scripts and
imperatively inject the idempotent content runtime into an eligible active tab.
The runtime reports an initial focused target. The worker records only
non-null targets so inactive frames cannot displace the real insertion frame.
The content UI consumes session broadcasts and sends existing session messages
for its button action.

**Tech stack:** TypeScript, Chrome MV3 scripting/runtime APIs, Vitest, existing
Shadow DOM content UI.

---

### Task 1: Make an active eligible tab immediately ready

**Files:**
- Create: `chrome-extension/src/background/content-bootstrap.ts`
- Create: `chrome-extension/src/background/content-bootstrap.test.ts`
- Modify: `chrome-extension/src/background/controller.ts`
- Modify: `pages/content/src/index.ts`

**Steps:**
1. Write a failing test proving the bootstrap injects `content/all.iife.js` and
   `content-ui/all.iife.js` into all frames and returns the injected frame IDs.
2. Add the smallest helper that performs those two Chrome scripting calls.
3. Call it after access is confirmed when dictation is toggled, and after
   registration on startup, install, and permission grants for the active
   eligible tab.
4. Give the content runtime a global idempotency guard and report the already
   focused target once at startup.
5. Run the focused test and controller tests.

### Task 2: Preserve the actual field and route page controls correctly

**Files:**
- Modify: `chrome-extension/src/background/router.test.ts`
- Modify: `chrome-extension/src/background/router.ts`
- Modify: `chrome-extension/src/background/controller.ts`

**Steps:**
1. Write a failing router test for a `SESSION_TOGGLE` sent by a content control
   with no explicit tab ID; it must use the sender tab ID.
2. Update routing accordingly.
3. Pass target data through to the controller and retain only non-null target
   reports; a null report clears the saved target only when it is from that same
   frame.
4. Ensure the session's selected frame updates only when a usable target is
   reported.
5. Run router and controller tests.

### Task 3: Strengthen direct input insertion

**Files:**
- Modify: `pages/content/src/strategies/native-input.ts`
- Modify: `pages/content/src/strategies/native-input.test.ts`
- Modify: `pages/content/src/target-resolver.ts`
- Modify: `pages/content/src/target-resolver.test.ts`

**Steps:**
1. Add a failing behavior test for controlled native fields that expects a
   bubbling input event after selection replacement.
2. Dispatch a real `InputEvent` when available, retaining the standard Event
   fallback for older pages.
3. Broaden safe text-like input handling while continuing to exclude disabled,
   read-only, and non-text controls.
4. Run the content-focused tests.

### Task 4: Replace the passive status pill with a floating control

**Files:**
- Modify: `pages/content-ui/src/indicator.test.ts`
- Modify: `pages/content-ui/src/indicator.ts`
- Modify: `pages/content-ui/src/matches/all/index.tsx`

**Steps:**
1. Write failing state tests that distinguish an actionable idle control from a
   hidden indicator and retain terminal errors over immediate persisting/idle
   broadcasts.
2. Build a persistent top-frame Shadow DOM button with semantic labels,
   pointer-down focus preservation, a shortcut hint, and click actions using
   existing `SESSION_TOGGLE` and `SESSION_CANCEL` messages.
3. Consume both targeted indicators and runtime `SESSION_STATE` broadcasts.
4. Use visual states for recording, processing, success, and error; support
   reduced motion and keep errors readable before returning to idle.
5. Run the content UI tests.

### Task 5: Verify the user journey end to end

**Files:**
- Modify only if verification reveals a narrowly scoped defect.

**Steps:**
1. Run focused tests, then `pnpm test`, `pnpm lint`, `pnpm type-check`, and
   `pnpm build`.
2. Inspect the generated manifest and content bundles.
3. Manually exercise reload/permission-grant readiness, native input and
   selection replacement, contenteditable insertion, iframe focus, shortcut,
   floating start/stop, no-focus guidance, and an intentional setup error.
4. Report the loaded development folder and any browser-only limitations.
