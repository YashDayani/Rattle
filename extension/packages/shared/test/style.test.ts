import { STYLE_GUIDES, styleForHost } from '../lib/style.js';
import { describe, expect, it } from 'vitest';

describe('styleForHost', () => {
  it('places sites the way Rattle for Mac does, subdomains included', () => {
    expect(styleForHost('mail.google.com')).toBe('email');
    expect(styleForHost('acme.slack.com')).toBe('work');
    expect(styleForHost('web.whatsapp.com')).toBe('personal');
    expect(styleForHost('example.com')).toBe('other');
    expect(styleForHost('notslack.com')).toBe('other');
    expect(styleForHost(null)).toBe('other');
  });

  it('shapes every placed style and leaves Other as dictated', () => {
    expect(STYLE_GUIDES.email).toContain('email');
    expect(STYLE_GUIDES.other).toBeNull();
  });
});
