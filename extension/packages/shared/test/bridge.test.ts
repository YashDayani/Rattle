import {
  bridgeTimeoutFor,
  capPageText,
  hostMissingError,
  isBridgeEvent,
  isBridgeReply,
} from '../lib/bridge-protocol.js';
import { buildGmailComposeUrl } from '../lib/gmail.js';
import { macRequest } from '../lib/messages.js';
import { describe, expect, it } from 'vitest';

describe('buildGmailComposeUrl', () => {
  it('builds the full-screen compose URL with percent-encoded subject and body', () => {
    const url = buildGmailComposeUrl({
      subject: 'Follow-up: Q3 plan & next steps',
      body: 'Hi all,\n\nThanks — 2+2 = 4?\nBest',
    });

    expect(url).toBe(
      'https://mail.google.com/mail/?view=cm&fs=1&su=Follow-up%3A%20Q3%20plan%20%26%20next%20steps' +
        '&body=Hi%20all%2C%0A%0AThanks%20%E2%80%94%202%2B2%20%3D%204%3F%0ABest',
    );
    const parsed = new URL(url);
    expect(parsed.searchParams.get('su')).toBe('Follow-up: Q3 plan & next steps');
    expect(parsed.searchParams.get('body')).toBe('Hi all,\n\nThanks — 2+2 = 4?\nBest');
  });

  it('adds recipients when given', () => {
    expect(
      new URL(buildGmailComposeUrl({ subject: 's', body: 'b', to: ['a@x.test', 'b@x.test'] })).searchParams.get('to'),
    ).toBe('a@x.test,b@x.test');
  });
});

describe('bridge protocol helpers', () => {
  it('gives AI-backed requests the long timeout', () => {
    expect(bridgeTimeoutFor('meeting.status')).toBe(15_000);
    expect(bridgeTimeoutFor('ask')).toBe(90_000);
    expect(bridgeTimeoutFor('page.summarize')).toBe(90_000);
    expect(bridgeTimeoutFor('people.brief')).toBe(90_000);
    expect(bridgeTimeoutFor('followup.draft')).toBe(90_000);
  });

  it('tells replies from events', () => {
    expect(isBridgeReply({ id: '1', ok: true, result: {} })).toBe(true);
    expect(isBridgeReply({ event: 'context.request' })).toBe(false);
    expect(isBridgeEvent({ event: 'meeting.state', recording: false })).toBe(true);
    expect(isBridgeEvent({ event: 'meeting.state' })).toBe(false);
    expect(
      isBridgeEvent({ event: 'activity', entry: { id: 'a', at: 1, feature: 'note', title: 'Saved', ok: true } }),
    ).toBe(true);
    expect(isBridgeEvent({ event: 'activity', entry: { id: 'a', at: 1, feature: 'nope', title: 'x', ok: true } })).toBe(
      false,
    );
    expect(isBridgeEvent({ event: 'activity' })).toBe(false);
    expect(isBridgeEvent({ event: 'made.up' })).toBe(false);
  });

  it('recognises Chrome’s missing-host error', () => {
    expect(hostMissingError('Specified native messaging host not found.')).toBe(true);
    expect(hostMissingError('Native host has exited.')).toBe(false);
  });

  it('caps page text after collapsing whitespace', () => {
    expect(capPageText('  a \t b\n\n\n  c ')).toBe('a b\n\nc');
    expect(capPageText('x'.repeat(31_000))).toHaveLength(30_000);
  });
});

describe('macRequest', () => {
  it('wraps a bridge request for the background and passes its reply through', async () => {
    let received: unknown;
    const reply = await macRequest(
      'ask',
      { question: 'What changed?' },
      {
        sendMessage: async message => {
          received = message;
          return { ok: true, result: { answer: 'Nothing.' } };
        },
      },
    );

    expect(received).toEqual({ t: 'MAC_REQUEST', request: { type: 'ask', params: { question: 'What changed?' } } });
    expect(reply).toEqual({ ok: true, result: { answer: 'Nothing.' } });
  });

  it('turns a router error into a failed reply', async () => {
    const reply = await macRequest('meeting.status', {}, { sendMessage: async () => ({ error: 'Unsupported' }) });
    expect(reply).toEqual({ ok: false, error: 'Unsupported', code: 'failed' });
  });
});
