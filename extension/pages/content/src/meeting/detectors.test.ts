// @vitest-environment jsdom

import { cleanName, detectorFor, isMeetingHost, readCall } from './detectors.js';
import { afterEach, describe, expect, it } from 'vitest';

const at = (url: string) => {
  const { hostname, pathname } = new URL(url);
  return { hostname, pathname };
};

const fixture = (html: string, title = '') => {
  document.body.innerHTML = html;
  document.title = title;
  return document;
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('detector selection', () => {
  it('only claims meeting hosts and call paths', () => {
    expect(isMeetingHost('meet.google.com')).toBe(true);
    expect(isMeetingHost('us02web.zoom.us')).toBe(true);
    expect(isMeetingHost('teams.live.com')).toBe(true);
    expect(isMeetingHost('notzoom.us.example.com')).toBe(false);
    expect(isMeetingHost('mail.google.com')).toBe(false);

    expect(detectorFor(at('https://meet.google.com/abc-defg-hij'))?.platform).toBe('meet');
    expect(detectorFor(at('https://meet.google.com/landing'))).toBeUndefined();
    expect(detectorFor(at('https://app.zoom.us/wc/123456789/join'))?.platform).toBe('zoom');
    expect(detectorFor(at('https://zoom.us/signin'))).toBeUndefined();
    expect(detectorFor(at('https://teams.microsoft.com/v2/'))?.platform).toBe('teams');
  });
});

describe('Google Meet', () => {
  const url = at('https://meet.google.com/abc-defg-hij');
  const call = `
    <div data-participant-id="spaces/1/devices/1">
      <div class="notranslate">Priya Shah</div>
      <div data-audio-level="3"></div>
    </div>
    <div data-participant-id="spaces/1/devices/2">
      <div data-self-name="You">You</div>
      <div class="notranslate">Sam Lee</div>
      <div data-audio-level="0"></div>
    </div>
    <div role="list" aria-label="Participants">
      <div role="listitem" aria-label="Priya Shah"></div>
      <div role="listitem" aria-label="Jordan Wu (Host)"></div>
    </div>
    <button aria-label="Leave call"></button>`;

  it('sees a call only while the Leave call control is present', () => {
    expect(readCall(fixture('<button aria-label="Join now"></button>'), url)?.inCall).toBe(false);
    expect(readCall(fixture(call, 'Meet - Weekly sync'), url)?.inCall).toBe(true);
  });

  it('reads the title, participants and the active speaker', () => {
    const snapshot = readCall(fixture(call, 'Meet - Weekly sync'), url);

    expect(snapshot?.title).toBe('Weekly sync');
    expect(snapshot?.participants).toEqual(['Priya Shah', 'Jordan Wu', 'Sam Lee']);
    expect(snapshot?.speaking).toEqual(['Priya Shah']);
  });

  it('also accepts the leave control by tooltip and a speaking flag on the tile itself', () => {
    const snapshot = readCall(
      fixture(`
        <div data-participant-id="a" data-is-speaking="true"><span class="notranslate">Ana</span></div>
        <div role="button" data-tooltip="Leave call"></div>`),
      url,
    );
    expect(snapshot).toMatchObject({ inCall: true, speaking: ['Ana'] });
  });
});

describe('Zoom web client', () => {
  const url = at('https://app.zoom.us/wc/123456789/start');

  it('detects the call and reads names from the participants panel and the active speaker frame', () => {
    const snapshot = readCall(
      fixture(
        `
        <div class="speaker-active-container__video-frame">
          <div class="video-avatar__avatar"><span class="video-avatar__avatar-name">Kai Brown</span></div>
        </div>
        <ul><li><span class="participants-item__display-name">Kai Brown</span></li>
            <li><span class="participants-item__display-name">Lena Park (Me)</span></li></ul>
        <button class="footer__leave-btn">Leave</button>`,
        'Zoom Meeting - Zoom',
      ),
      url,
    );

    expect(snapshot).toMatchObject({
      inCall: true,
      platform: 'zoom',
      title: 'Zoom Meeting',
      participants: ['Kai Brown', 'Lena Park'],
      speaking: ['Kai Brown'],
    });
  });

  it('is not in a call on the join screen', () => {
    expect(readCall(fixture('<button>Join</button>'), url)?.inCall).toBe(false);
  });
});

describe('Microsoft Teams', () => {
  const url = at('https://teams.microsoft.com/v2/');

  it('detects the call from the hang-up control and reads roster names and the voice-level outline', () => {
    const snapshot = readCall(
      fixture(
        `
        <div data-tid="participantsInCall-1"><span title="Avery Jones">Avery Jones</span></div>
        <div data-cid="roster-participant"><span title="Noah Kim, Organizer">Noah Kim</span></div>
        <div data-tid="video-tile" data-tid-name="Avery Jones">
          <div data-tid="voice-level-stream-outline"></div>
        </div>
        <div data-tid="video-tile" data-tid-name="Noah Kim"></div>
        <button id="hangup-button" aria-label="Leave (Ctrl+Shift+H)"></button>`,
        '(2) Meeting with Avery | Microsoft Teams',
      ),
      url,
    );

    expect(snapshot).toMatchObject({
      inCall: true,
      platform: 'teams',
      title: 'Meeting with Avery',
      participants: ['Avery Jones', 'Noah Kim'],
      speaking: ['Avery Jones'],
    });
  });

  it('does not mistake "Leave chat" for a call', () => {
    expect(readCall(fixture('<button aria-label="Leave chat"></button>'), url)?.inCall).toBe(false);
  });
});

describe('cleanName', () => {
  it('strips role suffixes and rejects labels that are not people', () => {
    expect(cleanName('  Sam   Lee (You) ')).toBe('Sam Lee');
    expect(cleanName('Noah Kim, Organizer')).toBe('Noah Kim');
    expect(cleanName('Presentation')).toBeNull();
    expect(cleanName('x'.repeat(81))).toBeNull();
  });
});
