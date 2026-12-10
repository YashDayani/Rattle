import type { StyleCategory } from './bridge-protocol.js';

/**
 * Which kind of place a website is, for Chrome's own dictation. Mirrors `StyleCategory.forHost` in Rattle for Mac
 * (BridgeRouter.swift): keep the two lists in step, so a site gets the same style whichever side dictates.
 */
const STYLE_SITES: Record<Exclude<StyleCategory, 'other'>, readonly string[]> = {
  email: [
    'mail.google.com',
    'outlook.live.com',
    'outlook.office.com',
    'outlook.office365.com',
    'mail.yahoo.com',
    'app.fastmail.com',
    'mail.proton.me',
    'app.hey.com',
    'mail.superhuman.com',
  ],
  personal: ['web.whatsapp.com', 'messenger.com', 'discord.com', 'web.telegram.org', 'instagram.com', 'signal.org'],
  work: [
    'slack.com',
    'teams.microsoft.com',
    'teams.live.com',
    'linear.app',
    'notion.so',
    'github.com',
    'gitlab.com',
    'atlassian.net',
    'asana.com',
    'basecamp.com',
    '3.basecamp.com',
    'clickup.com',
    'linkedin.com',
    'figma.com',
    'docs.google.com',
    'chat.google.com',
    'zoom.us',
  ],
};

const styleForHost = (host: string | null | undefined): StyleCategory => {
  const h = (host ?? '').toLowerCase();
  const on = (domains: readonly string[]) => domains.some(d => h === d || h.endsWith(`.${d}`));
  if (on(STYLE_SITES.email)) return 'email';
  if (on(STYLE_SITES.personal)) return 'personal';
  if (on(STYLE_SITES.work)) return 'work';
  return 'other';
};

/** Same wording as `StyleCategory.aiGuide` in Rattle for Mac. Other gets none: there is nothing to shape it toward. */
const STYLE_GUIDES: Readonly<Record<StyleCategory, string | null>> = {
  email:
    'Style: this is an email. If the text is a whole message, lay it out as one: a greeting on its own line if the speaker addressed someone, short paragraphs, and a sign-off line only if the speaker said one. Never invent names, facts, a subject or a signature.',
  work: 'Style: this is a work chat message. Keep it clear and direct, in short paragraphs; use a short list only if the speaker listed several items. No greeting or sign-off unless the speaker said one.',
  personal:
    'Style: this is a personal chat message. Keep it short and natural, the way the speaker said it. Do not add a greeting, a sign-off or formality.',
  other: null,
};

export { STYLE_GUIDES, styleForHost };
