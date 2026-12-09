import '@src/Popup.css';
import {
  formatElapsed,
  isLinked,
  macDictationCopy,
  sendMessage,
  shortcutChips,
  useMacStatus,
  useNow,
} from '@extension/shared';
import { AppMark, Card, Icon, LinkStatusChip, MonoButton, MonoSegmentedControl } from '@extension/ui';
import { useEffect, useState } from 'react';
import type {
  MacStatus,
  SessionSnapshot,
  SessionState,
  Settings,
  SettingsPatch,
  TranscriptRecord,
} from '@extension/shared';

const initialSession: SessionSnapshot = { state: 'IDLE', tabId: null, frameId: null, startedAt: null };

const stateCopy: Record<SessionState, string> = {
  IDLE: 'Ready when you are',
  ARMING: 'Preparing microphone',
  RECORDING: 'Listening',
  FINALIZING: 'Finishing recording',
  TRANSCRIBING: 'Transcribing',
  CLEANING: 'Polishing text',
  INSERTING: 'Inserting text',
  PERSISTING: 'Saved to history',
  ERROR: 'Dictation needs attention',
  BAD_KEY: 'Groq key needs attention',
  RATE_LIMITED: 'Groq limit reached',
};

const busyStates = new Set<SessionState>(['ARMING', 'FINALIZING', 'TRANSCRIBING', 'CLEANING', 'INSERTING']);
const errorStates = new Set<SessionState>(['ERROR', 'BAD_KEY', 'RATE_LIMITED']);

const openOptions = (hash = '') => void chrome.tabs.create({ url: chrome.runtime.getURL(`options/index.html${hash}`) });

const isMac = () => /Mac/i.test(navigator.userAgent);

/** The Chrome shortcut as key caps, e.g. ⌘ ⇧ U. */
const ShortcutHint = ({ shortcut }: { shortcut: string | null }) =>
  shortcut ? (
    <span aria-label={`Shortcut ${shortcut}`} className="r-popup__keys">
      {shortcutChips(shortcut, isMac()).map(chip => (
        <kbd className="r-kbd" key={chip}>
          {chip}
        </kbd>
      ))}
    </span>
  ) : null;

/** One-time card the first time the link comes up. */
const LinkedIntro = ({ onDismiss }: { onDismiss: () => void }) => (
  <Card aria-label="You’re linked to Rattle for Mac" className="r-popup__intro">
    <div className="r-popup__intro-body">
      <span className="r-popup__intro-icon">
        <Icon name="link" size={15} strokeWidth={2} />
      </span>
      <div className="r-row__copy">
        <p className="r-row__title">You’re linked to Rattle for Mac</p>
        <p className="r-row__detail">
          Dictation from Chrome now runs in the app, with the page you’re on as context. Meetings, notes and Ask use
          your Rattle library.
        </p>
      </div>
    </div>
    <div className="r-popup__intro-actions">
      <MonoButton onClick={() => openOptions('#mac')} size="compact">
        How it works
      </MonoButton>
      <MonoButton onClick={onDismiss} size="compact" tone="primary">
        Got it
      </MonoButton>
    </div>
  </Card>
);

const SITE_ORIGINS = ['http://*/*', 'https://*/*'];

/**
 * Without site access Chrome can't share the page with Rattle for Mac or draw
 * the pill on it, so linked dictation loses both. One click fixes it.
 */
const SiteAccessCard = () => {
  const [granted, setGranted] = useState<boolean | null>(null);
  useEffect(() => {
    void chrome.permissions.contains({ origins: SITE_ORIGINS }).then(setGranted);
  }, []);
  if (granted !== false) return null;
  const allow = async () => {
    const ok = await chrome.permissions.request({ origins: SITE_ORIGINS }).catch(() => false);
    setGranted(ok);
  };
  return (
    <Card aria-label="Allow website access" className="r-popup__intro r-popup__access">
      <div className="r-popup__intro-body">
        <span className="r-popup__intro-icon">
          <Icon name="warn" size={15} strokeWidth={2} />
        </span>
        <div className="r-row__copy">
          <p className="r-row__title">Rattle can’t see this page</p>
          <p className="r-row__detail">
            Allow website access so Rattle for Mac gets the page and field you’re in, and the pill shows here while it
            listens.
          </p>
        </div>
      </div>
      <div className="r-popup__intro-actions">
        <MonoButton onClick={() => void allow()} size="compact" tone="primary">
          Allow website access
        </MonoButton>
      </div>
    </Card>
  );
};

const MeetingCard = ({ status }: { status: MacStatus }) => {
  const meeting = status.meeting;
  const now = useNow(Boolean(meeting?.recording));
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState('');
  if (!meeting?.recording) return null;

  const stop = async () => {
    setStopping(true);
    setError('');
    try {
      const reply = await sendMessage({ t: 'MEETING_STOP' });
      if (!reply.ok) setError(reply.error);
    } finally {
      setStopping(false);
    }
  };

  const people = meeting.participants?.length ?? 0;
  return (
    <Card aria-label="Meeting recording" className="r-popup__meeting">
      <div className="r-row">
        <span aria-hidden="true" className="r-dot r-dot--record" />
        <div className="r-row__copy" style={{ flex: 1 }}>
          <p className="r-row__title r-popup__meeting-title">
            Recording
            {meeting.startedAt ? (
              <span className="r-popup__time">· {formatElapsed(now - meeting.startedAt)}</span>
            ) : null}
          </p>
          <p className="r-row__detail r-popup__truncate">
            {[
              meeting.title,
              people ? `${people} ${people === 1 ? 'participant' : 'participants'}` : 'in Rattle for Mac',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {error ? <p className="r-popup__error">{error}</p> : null}
        </div>
        <MonoButton disabled={stopping} onClick={() => void stop()} size="compact">
          <Icon name="stop" size={12} strokeWidth={2.25} />
          {stopping ? 'Stopping…' : 'Stop'}
        </MonoButton>
      </div>
    </Card>
  );
};

const Popup = () => {
  const [session, setSession] = useState<SessionSnapshot>(initialSession);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [lastTranscript, setLastTranscript] = useState<TranscriptRecord | null>(null);
  const [shortcut, setShortcut] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const mac = useMacStatus();

  const refresh = async () => {
    const [nextSettings, nextSession, history, shortcutConfig] = await Promise.all([
      sendMessage({ t: 'SETTINGS_GET' }),
      sendMessage({ t: 'SESSION_GET' }),
      sendMessage({ t: 'HISTORY_QUERY', q: '', filters: {} }),
      sendMessage({ t: 'SHORTCUT_GET' }).catch(() => null),
    ]);
    let repairedSettings = nextSettings;
    try {
      const microphone = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      if (nextSettings.micGranted && microphone.state !== 'granted') {
        repairedSettings = await sendMessage({ t: 'SETTINGS_UPDATE', patch: { micGranted: false } });
      }
    } catch {
      // Permission query is a repair hint; the explicit options-page grant remains authoritative.
    }
    setSettings(repairedSettings);
    setSession(nextSession);
    setLastTranscript(history.records[0] ?? null);
    setShortcut(shortcutConfig?.shortcut ?? null);
  };

  useEffect(() => {
    void refresh().catch(() => undefined);
    const port = chrome.runtime.connect({ name: 'rattle-session' });
    port.onMessage.addListener((message: unknown) => {
      if ((message as { t?: string }).t === 'SESSION_STATE') {
        const snapshot = (message as { snapshot: SessionSnapshot }).snapshot;
        setSession(snapshot);
        if (snapshot.lastTranscript?.text) {
          setLastTranscript(current =>
            current ? { ...current, finalText: snapshot.lastTranscript?.text ?? current.finalText } : null,
          );
        }
      }
    });
    return () => port.disconnect();
  }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      setSession(await sendMessage({ t: 'SESSION_TOGGLE' }));
    } finally {
      setBusy(false);
    }
  };

  const updateSettings = async (patch: SettingsPatch) =>
    setSettings(await sendMessage({ t: 'SETTINGS_UPDATE', patch }));

  const copyLastTranscript = async () => {
    if (!lastTranscript?.finalText) return;
    await navigator.clipboard.writeText(lastTranscript.finalText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const linked = isLinked(mac.status);
  // Mirrors the background's routing: an idle toggle goes to the Mac app when it is linked and preferred.
  const viaMac = session.state === 'IDLE' && linked && Boolean(settings?.mac.useMacApp);
  const macState = mac.status?.dictation ?? 'idle';
  const macCopy = macDictationCopy(macState);
  const recording = session.state === 'RECORDING';
  const working = busyStates.has(session.state);
  const failed = errorStates.has(session.state);
  const micMissing = Boolean(settings) && !settings?.micGranted && !viaMac;

  const micState = viaMac
    ? macState === 'listening'
      ? 'listening'
      : macState === 'processing'
        ? 'working'
        : 'ready'
    : recording
      ? 'listening'
      : working
        ? 'working'
        : failed
          ? 'error'
          : 'ready';

  const title = viaMac
    ? macState === 'idle'
      ? 'Dictate'
      : macCopy.title
    : session.state === 'IDLE'
      ? 'Dictate'
      : stateCopy[session.state];
  const detail = viaMac
    ? macState === 'listening'
      ? 'Speak now. Press fn on your Mac, or Stop, to finish.'
      : macState === 'processing'
        ? 'Writing into the field you were in.'
        : 'Press fn on your Mac, or the shortcut below.'
    : failed && session.detail
      ? session.detail
      : linked
        ? 'Dictating in Chrome with Groq. Turn on “Dictate with Rattle for Mac” in Settings to use the app.'
        : 'Speak, and it’s typed into the field you’re in.';
  const listening = viaMac ? macState === 'listening' : recording;

  return (
    <main className="r-shell r-popup">
      <header className="r-shell__header">
        <h1 className="r-shell__brand">
          <AppMark size={26} />
          Rattle
        </h1>
        <span className="r-shell__spacer" />
        <LinkStatusChip status={mac.status} />
        <MonoButton aria-label="Settings" iconOnly onClick={() => chrome.runtime.openOptionsPage()} tone="quiet">
          <Icon name="settings" size={17} />
        </MonoButton>
      </header>

      <div className="r-shell__content">
        {linked && settings && !settings.ui.linkedIntroDismissed ? (
          <LinkedIntro onDismiss={() => void updateSettings({ ui: { linkedIntroDismissed: true } })} />
        ) : null}

        {linked ? <SiteAccessCard /> : null}

        {linked && mac.status ? <MeetingCard status={mac.status} /> : null}

        <Card aria-live="polite" className="r-popup__dictate" data-state={micState}>
          <div className="r-popup__dictate-main">
            <button
              aria-label={listening ? 'Stop dictation' : 'Start dictation'}
              className="r-popup__mic"
              disabled={busy || micMissing || (viaMac ? macState === 'processing' : working)}
              onClick={() => void toggle()}
              type="button">
              <Icon name={listening ? 'stop' : 'mic'} size={listening ? 16 : 20} strokeWidth={2} />
            </button>
            <div className="r-popup__dictate-copy">
              <p className="r-popup__dictate-title">
                {failed ? <Icon className="r-popup__warn-icon" name="warn" size={15} strokeWidth={2} /> : null}
                {title}
              </p>
              <p className="r-row__detail">{detail}</p>
            </div>
          </div>
          <div className="r-popup__engine">
            <span className="r-popup__engine-copy">
              <Icon name={viaMac ? 'laptop' : 'globe'} size={13} />
              <span>{viaMac ? 'Runs in Rattle for Mac' : 'Runs in Chrome'}</span>
            </span>
            <ShortcutHint shortcut={shortcut} />
          </div>
          {micMissing ? (
            <p className="r-popup__repair">
              <Icon name="warn" size={14} strokeWidth={2} />
              <span>
                Turn on the microphone in{' '}
                <button className="mono-inline-link" onClick={() => openOptions('#permissions')} type="button">
                  Settings
                </button>{' '}
                first.
              </span>
            </p>
          ) : null}
        </Card>

        <section aria-label="Last dictation in Chrome" className="r-popup__last">
          <div className="r-popup__section-head">
            <p className="r-section-label">Last in Chrome</p>
            {lastTranscript ? (
              <MonoButton onClick={() => void copyLastTranscript()} size="compact" tone="quiet">
                <Icon name={copied ? 'check' : 'copy'} size={13} />
                {copied ? 'Copied' : 'Copy'}
              </MonoButton>
            ) : null}
          </div>
          <p className={lastTranscript ? 'r-popup__last-text' : 'r-popup__last-text r-popup__last-text--empty'}>
            {lastTranscript?.finalText || 'What you dictate in Chrome shows up here.'}
          </p>
        </section>

        {settings ? (
          <details className="r-popup__browser" open={!linked}>
            <summary>
              <span className="r-row__copy">
                <span className="r-row__title">Browser dictation</span>
                <span className="r-row__detail">
                  {linked ? 'Used when Rattle for Mac isn’t linked' : 'Groq Whisper, billed in 10-second steps'}
                </span>
              </span>
              <Icon className="r-popup__chevron" name="chevronDown" size={16} />
            </summary>
            <MonoSegmentedControl
              aria-label="Speech-to-text model"
              onChange={sttModel => void updateSettings({ sttModel })}
              options={[
                { value: 'whisper-large-v3-turbo', label: 'Speed', description: 'Everyday dictation' },
                { value: 'whisper-large-v3', label: 'Accuracy', description: 'Noise and jargon' },
              ]}
              value={settings.sttModel}
            />
          </details>
        ) : null}
      </div>
    </main>
  );
};

export default Popup;
