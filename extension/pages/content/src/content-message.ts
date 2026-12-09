import type { Msg } from '@extension/shared';

type InsertTextMessage = Extract<Msg, { t: 'INSERT_TEXT' }>;
type IndicatorMessage = Extract<Msg, { t: 'INDICATOR' }>;
type TargetProbeMessage = Extract<Msg, { t: 'TARGET_PROBE' }>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export const isInsertTextMessage = (message: unknown): message is InsertTextMessage =>
  isRecord(message) &&
  message.t === 'INSERT_TEXT' &&
  typeof message.text === 'string' &&
  typeof message.trailingSpace === 'boolean';

export const isRecordingIndicator = (message: unknown): message is IndicatorMessage =>
  isRecord(message) && message.t === 'INDICATOR' && message.state === 'RECORDING';

export const isTargetProbeMessage = (message: unknown): message is TargetProbeMessage =>
  isRecord(message) && message.t === 'TARGET_PROBE';

export type { IndicatorMessage, InsertTextMessage, TargetProbeMessage };
