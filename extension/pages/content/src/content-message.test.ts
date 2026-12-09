import { isInsertTextMessage, isRecordingIndicator, isTargetProbeMessage } from './content-message';
import { describe, expect, it } from 'vitest';

describe('content message guards', () => {
  it('only accepts complete insertion requests', () => {
    expect(isInsertTextMessage({ t: 'INSERT_TEXT', text: 'dictated', trailingSpace: true })).toBe(true);
    expect(isInsertTextMessage({ t: 'INSERT_TEXT', text: 'dictated' })).toBe(false);
  });

  it('recognizes the indicator transition that must capture the target', () => {
    expect(isRecordingIndicator({ t: 'INDICATOR', state: 'RECORDING' })).toBe(true);
    expect(isRecordingIndicator({ t: 'INDICATOR', state: 'TRANSCRIBING' })).toBe(false);
  });

  it('recognizes a target probe from the worker', () => {
    expect(isTargetProbeMessage({ t: 'TARGET_PROBE' })).toBe(true);
    expect(isTargetProbeMessage({ t: 'TARGET_READY' })).toBe(false);
  });
});
