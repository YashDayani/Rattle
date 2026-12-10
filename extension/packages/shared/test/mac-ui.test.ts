import { styleFromReply, styleLabel } from '../lib/bridge-protocol.js';
import {
  FEATURE_STATE_LABELS,
  featureState,
  formatElapsed,
  macOwnsDictation,
  isLinked,
  linkChip,
  macDictationCopy,
} from '../lib/mac-ui.js';
import { describe, expect, it } from 'vitest';
import type { MacStatus } from '../lib/bridge-protocol.js';

const status = (patch: Partial<MacStatus> = {}): MacStatus => ({
  state: 'connected',
  enabled: true,
  permitted: true,
  appVersion: '1.2.3',
  ...patch,
});

describe('linkChip', () => {
  it('maps the link to the header chip', () => {
    expect(linkChip(null)).toMatchObject({ tone: 'connecting', label: 'Connecting…' });
    expect(linkChip(status())).toMatchObject({ tone: 'linked', label: 'Linked to Mac' });
    expect(linkChip(status()).detail).toContain('Rattle for Mac 1.2.3');
    expect(linkChip(status({ appVersion: undefined })).label).toBe('Linked to Mac');
    expect(linkChip(status({ state: 'connecting' }))).toMatchObject({ tone: 'connecting', label: 'Connecting…' });
    expect(linkChip(status({ enabled: false }))).toMatchObject({ tone: 'off', label: 'Not linked' });
    expect(linkChip(status({ permitted: false })).tone).toBe('off');
    expect(linkChip(status({ state: 'disconnected', hostMissing: true })).detail).toContain('Open Rattle for Mac once');
    expect(linkChip(status({ state: 'disconnected' })).detail).toContain('isn’t running');
  });

  it('only counts an enabled, permitted, connected link as linked', () => {
    expect(isLinked(status())).toBe(true);
    expect(isLinked(status({ state: 'connecting' }))).toBe(false);
    expect(isLinked(status({ permitted: false }))).toBe(false);
    expect(isLinked(null)).toBe(false);
  });
});

describe('formatElapsed', () => {
  it('formats a recording timer', () => {
    expect(formatElapsed(0)).toBe('00:00');
    expect(formatElapsed(192_400)).toBe('03:12');
    expect(formatElapsed(3_792_000)).toBe('1:03:12');
    expect(formatElapsed(-5_000)).toBe('00:00');
    expect(formatElapsed(Number.NaN)).toBe('00:00');
  });
});

describe('macDictationCopy', () => {
  it('mirrors the app’s dictation state', () => {
    expect(macDictationCopy('listening')).toEqual({ title: 'Listening in Rattle for Mac', action: 'Stop' });
    expect(macDictationCopy('processing').action).toBe('Working…');
    expect(macDictationCopy(undefined).title).toBe('Dictation runs in Rattle for Mac');
  });
});

describe('featureState', () => {
  const ready = { linked: true, siteAccess: true, useMacApp: true, offerMeetingRecording: true };

  it('is active when everything is in place', () => {
    for (const feature of ['context', 'engine', 'meetings', 'speakers', 'briefs', 'followups', 'save', 'ask'] as const)
      expect(featureState(feature, ready)).toBe('active');
  });

  it('says Off first for features with their own switch', () => {
    expect(featureState('engine', { ...ready, useMacApp: false, linked: false })).toBe('off');
    expect(featureState('meetings', { ...ready, offerMeetingRecording: false })).toBe('off');
    expect(featureState('speakers', { ...ready, offerMeetingRecording: false })).toBe('off');
    expect(featureState('context', { ...ready, useMacApp: false })).toBe('active');
  });

  it('then needs the app, then website access, then an AI model', () => {
    expect(featureState('save', { ...ready, linked: false })).toBe('needs-mac');
    expect(featureState('context', { ...ready, siteAccess: false })).toBe('needs-site-access');
    expect(featureState('ask', { ...ready, siteAccess: false })).toBe('active');
    expect(featureState('briefs', { ...ready, aiMissing: true })).toBe('needs-ai');
    expect(featureState('context', { ...ready, aiMissing: true })).toBe('active');
    expect(FEATURE_STATE_LABELS['needs-ai']).toBe('Needs an AI model in Rattle');
  });
});

describe('style labels', () => {
  it('reads the Style from the context reply and names it', () => {
    expect(styleFromReply({ style: 'email' })).toBe('email');
    expect(styleFromReply({ style: 'nonsense' })).toBeUndefined();
    expect(styleFromReply(undefined)).toBeUndefined();
    expect(styleLabel('email')).toBe('Email style');
    expect(styleLabel('work')).toBe('Work style');
    expect(styleLabel('personal')).toBe('Personal style');
    expect(styleLabel('other')).toBeUndefined();
    expect(styleLabel(undefined)).toBeUndefined();
  });
});

describe('macOwnsDictation', () => {
  const linked = { state: 'connected', enabled: true, permitted: true } as const;
  const settings = (useMacApp: boolean, enabled = true) => ({
    mac: { enabled, useMacApp, offerMeetingRecording: true },
  });

  it('hands the text settings to the app only while it is linked and preferred', () => {
    expect(macOwnsDictation(settings(true), linked)).toBe(true);
    expect(macOwnsDictation(settings(false), linked)).toBe(false);
    expect(macOwnsDictation(settings(true, false), linked)).toBe(false);
    expect(macOwnsDictation(settings(true), { ...linked, state: 'disconnected' })).toBe(false);
    expect(macOwnsDictation(settings(true), null)).toBe(false);
    expect(macOwnsDictation(null, linked)).toBe(false);
  });
});
