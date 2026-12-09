import { calculateRms } from './transcribe.js';
import { describe, expect, it } from 'vitest';

describe('calculateRms', () => {
  it('reports silence at zero and normalizes waveform amplitude', () => {
    expect(calculateRms(new Uint8Array([128, 128, 128]))).toBe(0);
    expect(calculateRms(new Uint8Array([0, 255]))).toBeCloseTo(1, 2);
  });
});
