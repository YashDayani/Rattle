import '@src/Options.css';
import { MacTab } from './MacTab';
import ShortcutsEditor from './ShortcutsEditor';
import {
  macOwnsDictation,
  macRequest,
  sendMessage,
  useHistorySearch,
  useMacPromo,
  useMacStatus,
} from '@extension/shared';
import { getApiKeyStorage } from '@extension/storage';
import {
  AppMark,
  Card,
  EmptyState,
  maskApiKey,
  MonoButton,
  MonoSegmentedControl,
  MonoSwitch,
  MonoTabs,
  Row,
  HistoryList,
  MacPromoBanner,
  RowAction,
  useConfirm,
} from '@extension/ui';
import { useEffect, useState } from 'react';
import type {
  ApiKeyState,
  IconName,
  MacSettingsTarget,
  Settings,
  SettingsPatch,
  ShortcutConfig,
} from '@extension/shared';
import type { ReactNode } from 'react';

const WEBSITE_ORIGINS = ['http://*/*', 'https://*/*'];

const TAB_VALUES = ['connection', 'permissions', 'shortcuts', 'dictation', 'mac', 'appearance', 'history'] as const;

type TabValue = (typeof TAB_VALUES)[number];

const TAB_META: Record<TabValue, { label: string; icon: IconName; subtitle: string }> = {
  connection: { label: 'Groq key', icon: 'key', subtitle: 'Dictation in Chrome uses your own Groq key.' },
  permissions: { label: 'Permissions', icon: 'shield', subtitle: 'Two one-time Chrome prompts, never a website’s.' },
  shortcuts: { label: 'Shortcuts', icon: 'keyboard', subtitle: 'Keys that work on any page with website access.' },
  dictation: { label: 'Dictation', icon: 'mic', subtitle: 'How Chrome hears and tidies what you say.' },
  mac: {
    label: 'Rattle for Mac',
    icon: 'laptop',
    subtitle: 'Use the app’s dictation, meetings and notes from Chrome.',
  },
  appearance: { label: 'Appearance', icon: 'palette', subtitle: 'For the popup, the side panel and this page.' },
  history: {
    label: 'History',
    icon: 'history',
    subtitle: 'Your dictation, kept in this browser and in sync with Rattle for Mac.',
  },
};

/** One settings pane: the serif title the app's Settings uses, then the content. */
const Pane = ({ tab, banner, children }: { tab: TabValue; banner?: ReactNode; children: ReactNode }) => (
  <div className="r-options__pane">
    {banner}
    <header className="r-options__pane-head">
      <h1 className="r-serif-title">{TAB_META[tab].label}</h1>
      <p className="r-page-subtitle">{TAB_META[tab].subtitle}</p>
    </header>
    {children}
  </div>
);

const isTabValue = (value: string): value is TabValue => TAB_VALUES.includes(value as TabValue);

/** Keeps the open tab addressable, so a reload or a deep link lands where it left off. */
const readTabFromHash = (): TabValue => {
  const hash = window.location.hash.slice(1);

  return isTabValue(hash) ? hash : 'connection';
};

const Options = () => {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [keyState, setKeyState] = useState<ApiKeyState | null>(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [revealKey, setRevealKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState('');
  const [siteAccess, setSiteAccess] = useState(false);
  const [micStatus, setMicStatus] = useState('');
  const [vocabularyInput, setVocabularyInput] = useState('');
  const [shortcutConfig, setShortcutConfig] = useState<ShortcutConfig | null>(null);
  const [tab, setTab] = useState<TabValue>(readTabFromHash);
  const history = useHistorySearch({ enabled: tab === 'history' });
  const mac = useMacStatus();
  const promo = useMacPromo(mac.status);
  const [macBusy, setMacBusy] = useState(false);
  const [macMessage, setMacMessage] = useState('');
  const [openMessage, setOpenMessage] = useState('');
  const confirmation = useConfirm();

  const reload = async () => {
    const [nextSettings, savedKey, hasAccess, shortcut] = await Promise.all([
      sendMessage({ t: 'SETTINGS_GET' }),
      getApiKeyStorage().get(),
      chrome.permissions.contains({ origins: WEBSITE_ORIGINS }),
      sendMessage({ t: 'SHORTCUT_GET' }),
    ]);
    setSettings(nextSettings);
    setKeyState(savedKey);
    setShortcutConfig(shortcut);
    setVocabularyInput(nextSettings.vocabulary.join(', '));
    setSiteAccess(hasAccess);
    document.documentElement.dataset.theme = nextSettings.ui.theme;
  };

  useEffect(() => {
    void reload().catch(error => setKeyStatus(error instanceof Error ? error.message : 'Could not load settings.'));
  }, []);

  useEffect(() => {
    // Only an outside navigation reaches this: selectTab uses replaceState, which
    // deliberately does not fire hashchange, so the two can never loop.
    const syncFromHash = () => setTab(readTabFromHash());

    window.addEventListener('hashchange', syncFromHash);

    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const selectTab = (next: TabValue) => {
    setTab(next);
    // replaceState so flipping tabs never fills the back button with settings steps.
    window.history.replaceState(null, '', `#${next}`);
  };

  const updateSettings = async (patch: SettingsPatch) => {
    const next = await sendMessage({ t: 'SETTINGS_UPDATE', patch });
    setSettings(next);
    document.documentElement.dataset.theme = next.ui.theme;
  };

  const openInMac = async (target: MacSettingsTarget) => {
    setOpenMessage('');
    const reply = await macRequest('app.open', { target });
    if (!reply.ok)
      setOpenMessage(
        reply.code === 'unknown_type'
          ? 'Update Rattle for Mac to open its settings from here.'
          : 'Rattle for Mac didn’t open. Open it from the menu bar.',
      );
  };

  const validateKey = async () => {
    const key = keyDraft.trim() || keyState?.key || '';
    if (!key) {
      setKeyStatus('Enter a Groq API key first.');
      return;
    }
    setKeyStatus('Checking key…');
    try {
      const result = await sendMessage({ t: 'KEY_VALIDATE', key });
      const saved = await getApiKeyStorage().get();
      setKeyState(saved);
      setKeyDraft('');
      setKeyStatus(result.valid ? 'Key validated and saved locally.' : 'Groq rejected this key.');
    } catch (error) {
      setKeyStatus(error instanceof Error ? error.message : 'Could not validate the key.');
    }
  };

  const toggleRevealKey = () => {
    const nextReveal = !revealKey;
    setRevealKey(nextReveal);
    if (nextReveal && !keyDraft && keyState?.key) setKeyDraft(keyState.key);
    if (!nextReveal && keyDraft === keyState?.key) setKeyDraft('');
  };

  const enableMic = async () => {
    setMicStatus('Requesting microphone access…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      await updateSettings({ micGranted: true, onboardedAt: settings?.onboardedAt ?? Date.now() });
      setMicStatus('Microphone enabled for Rattle.');
    } catch (error) {
      await updateSettings({ micGranted: false });
      setMicStatus(error instanceof Error ? error.message : 'Microphone access was not granted.');
    }
  };

  /**
   * Chrome refuses to navigate to a chrome:// URL from a link on an extension
   * page, so the old anchor was inert. tabs.create is the supported hand-off.
   */
  const openShortcutEditor = () => {
    void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  };

  const grantWebsiteAccess = async () => {
    const granted = await chrome.permissions.request({ origins: WEBSITE_ORIGINS });
    setSiteAccess(granted);
  };

  const saveVocabulary = async () => {
    const vocabulary = vocabularyInput
      .split(/[\n,]/)
      .map(word => word.trim())
      .filter(Boolean);
    await updateSettings({ vocabulary });
  };

  const exportHistory = async () => {
    const records = await sendMessage({ t: 'HISTORY_EXPORT' });
    const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `rattle-history-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const clearHistory = async () => {
    const confirmed = await confirmation.ask({
      title: 'Delete all history?',
      description:
        'Every transcript will be removed from this browser and from Rattle for Mac when they sync. This can’t be undone.',
      confirmLabel: 'Delete all',
    });
    if (!confirmed) return;
    await sendMessage({ t: 'HISTORY_MUTATE', op: 'clear' });
    history.refresh();
  };

  const mutateRecord = async (op: 'delete' | 'pin', id: string) => {
    await sendMessage({ t: 'HISTORY_MUTATE', op, id });

    if (op === 'delete') {
      history.removeRecord(id);
      return;
    }

    history.updateRecord(id, { pinned: true });
  };

  const deleteRecord = async (id: string) => {
    const confirmed = await confirmation.ask({
      title: 'Delete this transcript?',
      description: 'It will be removed here and from Rattle for Mac when they sync. This can’t be undone.',
    });
    if (confirmed) await mutateRecord('delete', id);
  };

  /**
   * nativeMessaging is optional so the install prompt stays quiet; Chrome only
   * shows this request from a user gesture, which the Connect click is.
   */
  const connectMac = async () => {
    setMacBusy(true);
    setMacMessage('');
    try {
      const granted = await chrome.permissions.request({ permissions: ['nativeMessaging'] });
      if (!granted) {
        setMacMessage('Chrome needs permission to talk to Rattle for Mac. Click Link and choose Allow.');
        return;
      }
      await updateSettings({ mac: { enabled: true } });
      await mac.connect();
    } catch (error) {
      setMacMessage(error instanceof Error ? error.message : 'Couldn’t link Rattle for Mac.');
    } finally {
      setMacBusy(false);
    }
  };

  const disconnectMac = async () => {
    await updateSettings({ mac: { enabled: false } });
    await mac.refresh();
  };

  if (!settings) return <main className="r-options r-options--loading">Loading Rattle settings…</main>;

  // The Rattle for Mac tab has its own Link controls, so the banner shows everywhere else.
  const promoBanner =
    promo.state !== 'hidden' ? (
      <MacPromoBanner
        busy={macBusy}
        message={macMessage}
        onConnect={() => void connectMac()}
        onDismiss={promo.dismiss}
        state={promo.state}
      />
    ) : null;

  // While the app does the dictating, its model, language, cleanup, styles and dictionary apply, not these.
  const macOwns = macOwnsDictation(settings, mac.status);

  const connectionPanel = (
    <Card className="r-options__card">
      <Row
        detail={
          macOwns
            ? 'Not used while Rattle for Mac does your dictation. Kept for when the app isn’t connected.'
            : 'Stays in this browser’s local storage. Only used when Chrome does the dictating.'
        }
        title="Groq API key"
        trailing={
          <span className={keyState?.status === 'valid' ? 'mono-status mono-status--active' : 'mono-status'}>
            {keyState?.status === 'valid' ? 'Valid' : keyState?.status === 'invalid' ? 'Rejected' : 'Not checked'}
          </span>
        }
      />
      <div className="r-row r-options__key">
        <div className="rattle-key-row">
          <input
            aria-label="Groq API key"
            onChange={event => setKeyDraft(event.target.value)}
            placeholder={maskApiKey(keyState?.key)}
            type={revealKey ? 'text' : 'password'}
            value={keyDraft}
          />
          <MonoButton onClick={toggleRevealKey}>{revealKey ? 'Hide' : 'Reveal'}</MonoButton>
          <MonoButton onClick={() => void validateKey()} tone="primary">
            Validate
          </MonoButton>
        </div>
        <p aria-live="polite" className="rattle-options__status">
          {keyStatus || (keyState?.status === 'valid' ? 'Saved key is valid.' : 'No validated key yet.')}
        </p>
      </div>
    </Card>
  );

  const permissionsPanel = (
    <Card className="r-options__card">
      <Row
        detail={micStatus || (settings.micGranted ? 'Ready for dictation in Chrome' : 'Needed to dictate in Chrome')}
        title="Microphone"
        trailing={
          settings.micGranted ? (
            <>
              <span className="mono-status mono-status--active">On</span>
              <MonoButton onClick={() => void enableMic()} size="compact" tone="quiet">
                Repair
              </MonoButton>
            </>
          ) : (
            <MonoButton onClick={() => void enableMic()} tone="primary">
              Turn on microphone
            </MonoButton>
          )
        }
      />
      <Row
        detail={
          siteAccess
            ? 'On for normal web pages'
            : 'Needed to type into pages, read the field for context, and spot meetings'
        }
        title="Website access"
        trailing={
          siteAccess ? (
            <span className="mono-status mono-status--active">On</span>
          ) : (
            <MonoButton onClick={() => void grantWebsiteAccess()} tone="primary">
              Allow websites
            </MonoButton>
          )
        }
      />
    </Card>
  );

  const shortcutsPanel = shortcutConfig ? (
    <ShortcutsEditor
      bindings={settings.shortcut.bindings}
      chromeShortcut={shortcutConfig.shortcut}
      onChange={bindings => void updateSettings({ shortcut: { bindings } })}
      onOpenChromeShortcuts={openShortcutEditor}
    />
  ) : null;

  const managedPanel = (
    <Card className="r-options__card">
      <Row
        detail="Rattle for Mac is doing your dictation in Chrome, so its speech model, language, cleanup, styles and dictionary apply. These browser settings come back whenever the app isn’t connected."
        title="Managed in Rattle for Mac"
        trailing={<span className="mono-status mono-status--active">Linked</span>}
      />
      <div className="r-row r-options__managed-actions">
        <MonoButton onClick={() => void openInMac('dictation')} tone="primary">
          Open dictation settings
        </MonoButton>
        <MonoButton onClick={() => void openInMac('style')}>Style</MonoButton>
        <MonoButton onClick={() => void openInMac('dictionary')}>Dictionary</MonoButton>
      </div>
      {openMessage ? <p className="r-options__card-note">{openMessage}</p> : null}
    </Card>
  );

  const dictationPanel = macOwns ? (
    managedPanel
  ) : (
    <>
      <Card className="r-options__card">
        <Row detail="Speed suits everyday English; Accuracy copes with noise, accents and jargon." title="Model" />
        <div className="r-row r-options__control-row">
          <MonoSegmentedControl
            aria-label="Speech-to-text model"
            onChange={sttModel => void updateSettings({ sttModel })}
            options={[
              { value: 'whisper-large-v3-turbo', label: 'Speed', description: 'Everyday dictation' },
              { value: 'whisper-large-v3', label: 'Accuracy', description: 'Noise, accents and jargon' },
            ]}
            value={settings.sttModel}
          />
        </div>
        <Row
          detail="Helps Whisper when you mostly speak one language."
          title="Language"
          trailing={
            <select
              aria-label="Language hint"
              className="r-options__select"
              onChange={event => void updateSettings({ language: event.target.value })}
              value={settings.language}>
              <option value="auto">Detect automatically</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
              <option value="de">German</option>
            </select>
          }
        />
        <div className="r-row r-options__stack-row">
          <div className="r-row__copy">
            <label className="r-row__title" htmlFor="rattle-vocabulary">
              Vocabulary
            </label>
            <p className="r-row__detail">Names and terms Whisper should hear correctly, separated by commas.</p>
          </div>
          <textarea
            id="rattle-vocabulary"
            onBlur={() => void saveVocabulary()}
            onChange={event => setVocabularyInput(event.target.value)}
            placeholder="Ahmedabad, Groq, pnpm, colleagues’ names"
            rows={3}
            value={vocabularyInput}
          />
        </div>
      </Card>

      <Card className="r-options__card">
        <Row
          detail="Removes fillers and adds punctuation once you’ve said ten words or more, laid out for the site: emails as emails, chat kept short."
          title="Polish longer transcripts"
          trailing={
            <MonoSwitch
              aria-label="Polish longer transcripts"
              checked={settings.cleanup.enabled}
              label=""
              labelClassName="r-switch-only"
              onChange={event => void updateSettings({ cleanup: { enabled: event.target.checked } })}
            />
          }
        />
        <div className="r-row r-options__stack-row">
          <div className="r-row__copy">
            <label className="r-row__title" htmlFor="rattle-cleanup">
              Cleanup instruction
            </label>
            <p className="r-row__detail">Added to the polish step, for example a spelling preference.</p>
          </div>
          <textarea
            defaultValue={settings.cleanup.customInstruction ?? ''}
            id="rattle-cleanup"
            onBlur={event => void updateSettings({ cleanup: { customInstruction: event.target.value || null } })}
            placeholder="For example: keep British spelling."
            rows={2}
          />
        </div>
        <Row
          detail="Adds one space after the inserted text."
          title="Trailing space"
          trailing={
            <MonoSwitch
              aria-label="Add trailing space"
              checked={settings.insertion.trailingSpace}
              label=""
              labelClassName="r-switch-only"
              onChange={event => void updateSettings({ insertion: { trailingSpace: event.target.checked } })}
            />
          }
        />
      </Card>
    </>
  );

  const macPanel = (
    <MacTab
      busy={macBusy}
      message={macMessage}
      onGrantSiteAccess={() => void grantWebsiteAccess()}
      onLink={() => void connectMac()}
      onUnlink={() => void disconnectMac()}
      onUpdate={patch => void updateSettings(patch)}
      settings={settings}
      siteAccess={siteAccess}
      status={mac.status}
    />
  );

  const appearancePanel = (
    <Card className="r-options__card">
      <Row detail="System follows your Mac’s light or dark appearance." title="Theme" />
      <div className="r-row r-options__control-row">
        <MonoSegmentedControl
          aria-label="Theme"
          onChange={theme => void updateSettings({ ui: { theme } })}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          value={settings.ui.theme}
        />
      </div>
      <Row
        detail="The round dictation button at the bottom right of web pages."
        title="Show the floating button"
        trailing={
          <MonoSwitch
            aria-label="Show the floating button"
            checked={settings.ui.showIndicator}
            label=""
            labelClassName="r-switch-only"
            onChange={event => void updateSettings({ ui: { showIndicator: event.target.checked } })}
          />
        }
      />
    </Card>
  );

  const historyPanel = (
    <section className="rattle-options__history">
      <p className="r-row__detail">
        Transcript text and the site’s hostname only, never page addresses or titles. It stays on this computer: in this
        browser and, when linked, in Rattle for Mac.
      </p>

      <div className="rattle-history__controls">
        <input
          aria-label="Search transcript history"
          className="rattle-history__search"
          onChange={event => history.setQuery(event.target.value)}
          placeholder="Search dictation"
          type="search"
          value={history.query}
        />
        <MonoSwitch
          checked={history.pinnedOnly}
          label="Pinned only"
          onChange={event => history.setPinnedOnly(event.target.checked)}
        />
      </div>

      <div aria-busy={history.loading} aria-live="polite">
        {history.loading ? <p className="mono-transcripts__empty">Searching saved dictation…</p> : null}
        {!history.loading && history.records.length === 0 ? (
          <EmptyState icon="history" title={history.query.trim() ? 'No matches' : 'No dictations yet'}>
            {history.query.trim()
              ? 'No dictation matches that search.'
              : 'Click into any text field and press the shortcut to dictate.'}
          </EmptyState>
        ) : null}
        {history.records.length > 0 ? (
          <HistoryList
            extraActions={record =>
              !record.pinned ? (
                <RowAction icon="pin" label="Pin" onClick={() => void mutateRecord('pin', record.id)} />
              ) : null
            }
            onDelete={record => void deleteRecord(record.id)}
            query={history.query}
            records={history.records}
          />
        ) : null}
      </div>

      <div className="rattle-history__bulk">
        <MonoButton onClick={() => void exportHistory()}>Export JSON</MonoButton>
        <MonoButton onClick={() => void clearHistory()} tone="danger">
          Delete all history
        </MonoButton>
      </div>
    </section>
  );

  const panels: Record<TabValue, ReactNode> = {
    connection: connectionPanel,
    permissions: permissionsPanel,
    shortcuts: shortcutsPanel,
    dictation: dictationPanel,
    mac: macPanel,
    appearance: appearancePanel,
    history: historyPanel,
  };

  return (
    <main className="r-options">
      <MonoTabs
        aria-label="Settings sections"
        className="r-options__tabs"
        listFooter={<p className="r-options__version">Rattle for Chrome v{chrome.runtime.getManifest().version}</p>}
        listHeader={
          <div className="r-options__brand">
            <AppMark size={26} />
            <span>Settings</span>
          </div>
        }
        onChange={selectTab}
        orientation="vertical"
        tabs={TAB_VALUES.map(value => ({
          value,
          label: TAB_META[value].label,
          icon: TAB_META[value].icon,
          content: (
            <Pane banner={value !== 'mac' ? promoBanner : null} tab={value}>
              {panels[value]}
            </Pane>
          ),
        }))}
        value={tab}
      />
      {confirmation.dialog}
    </main>
  );
};

export default Options;
