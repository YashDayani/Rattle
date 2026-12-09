import { GroqApiError, transcribe } from '@extension/groq';
import type { GroqErrorCode, Msg, TranscriptResult } from '@extension/shared';

export type CaptureStart = Extract<Msg, { t: 'CAPTURE_START' }>;

/** Converts Web Audio's 8-bit waveform bytes to a 0–1 RMS level. */
export const calculateRms = (samples: Uint8Array): number => {
  if (!samples.length) return 0;
  const sum = samples.reduce((total, sample) => {
    const normalized = (sample - 128) / 128;
    return total + normalized * normalized;
  }, 0);
  return Math.sqrt(sum / samples.length);
};

export const uploadRecording = async (
  audio: Blob,
  capture: CaptureStart,
  signal?: AbortSignal,
): Promise<TranscriptResult> =>
  transcribe({
    audio,
    apiKey: capture.apiKey,
    model: capture.model,
    language: capture.language,
    prompt: capture.prompt,
    signal,
  });

export const captureErrorCode = (error: unknown): GroqErrorCode =>
  error instanceof GroqApiError ? error.code : 'NETWORK_ERROR';
