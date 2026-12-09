import { macPromoState, readMacPromo, updateMacPromo } from '../lib/mac-promo.js';
import { describe, expect, it } from 'vitest';
import type { MacStatus } from '../lib/bridge-protocol.js';

const status = (patch: Partial<MacStatus> = {}): MacStatus => ({
  state: 'disconnected',
  enabled: false,
  permitted: false,
  ...patch,
});

const fresh = { linkedOnce: false, dismissed: false };

describe('macPromoState', () => {
  it('offers the download when Chrome finds no Rattle for Mac', () => {
    expect(macPromoState(fresh, status({ enabled: true, permitted: true, hostMissing: true }))).toBe('install');
  });

  it('offers to link when the app is there, or before Chrome can tell', () => {
    expect(macPromoState(fresh, status({ enabled: true, permitted: true }))).toBe('connect');
    expect(macPromoState(fresh, status())).toBe('connect');
  });

  it('hides while linked, for good once linked, and once closed', () => {
    expect(macPromoState(fresh, status({ state: 'connected' }))).toBe('hidden');
    expect(macPromoState({ linkedOnce: true, dismissed: false }, status({ hostMissing: true }))).toBe('hidden');
    expect(macPromoState({ linkedOnce: false, dismissed: true }, status())).toBe('hidden');
  });

  it('shows nothing until both the flags and the status are known', () => {
    expect(macPromoState(null, status())).toBe('hidden');
    expect(macPromoState(fresh, null)).toBe('hidden');
  });
});

describe('promo flags', () => {
  it('reads defaults and keeps earlier flags when one changes', async () => {
    const data: Record<string, unknown> = {};
    const area = {
      get: async (key: string) => ({ [key]: data[key] }),
      set: async (values: Record<string, unknown>) => void Object.assign(data, values),
    } as unknown as Parameters<typeof readMacPromo>[0];

    expect(await readMacPromo(area)).toEqual(fresh);
    await updateMacPromo({ linkedOnce: true }, area);
    await updateMacPromo({ dismissed: true }, area);
    expect(await readMacPromo(area)).toEqual({ linkedOnce: true, dismissed: true });
  });
});
