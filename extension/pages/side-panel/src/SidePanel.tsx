import '@src/SidePanel.css';
import { ActivityPanel } from './ActivityPanel';
import { AskPanel, MeetingPanel } from './MacPanels';
import { isLinked, linkMacApp, sendMessage, useHistorySearch, useMacPromo, useMacStatus } from '@extension/shared';
import {
  AppMark,
  EmptyState,
  HistoryList,
  MacPromoBanner,
  Icon,
  LinkStatusChip,
  MonoButton,
  MonoSwitch,
  MonoTabs,
  RowAction,
  useConfirm,
} from '@extension/ui';
import { useState } from 'react';
import type { DateRange, ModelFilter } from '@extension/shared';

type PanelTab = 'history' | 'ask' | 'meeting' | 'activity';

const PANEL_TABS: readonly PanelTab[] = ['history', 'ask', 'meeting', 'activity'];

/** `side-panel/index.html#activity` opens straight on a tab (the capture script uses it too). */
const initialTab = (): PanelTab => {
  const hash = window.location.hash.slice(1);
  return (PANEL_TABS as readonly string[]).includes(hash) ? (hash as PanelTab) : 'history';
};

const SidePanel = () => {
  const [tab, setTab] = useState<PanelTab>(initialTab);
  const history = useHistorySearch({ enabled: tab === 'history' });
  const mac = useMacStatus();
  const confirmation = useConfirm();
  const linked = isLinked(mac.status);
  const promo = useMacPromo(mac.status);
  const [linking, setLinking] = useState(false);
  const [linkMessage, setLinkMessage] = useState('');

  const linkMac = async () => {
    setLinking(true);
    setLinkMessage('');
    try {
      const result = await linkMacApp();
      if (result.error) setLinkMessage(result.error);
      await mac.refresh();
    } catch (error) {
      setLinkMessage(error instanceof Error ? error.message : 'Couldn’t link Rattle for Mac.');
    } finally {
      setLinking(false);
    }
  };

  const mutate = async (op: 'delete' | 'pin', id: string) => {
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
      description: linked
        ? 'It will be removed here and from Rattle for Mac. This can’t be undone.'
        : 'It will be removed here, and from Rattle for Mac the next time they sync. This can’t be undone.',
    });
    if (confirmed) await mutate('delete', id);
  };

  const reinsert = async (id: string) => {
    await sendMessage({ t: 'REINSERT', id });
  };

  const selectTab = (next: PanelTab) => {
    setTab(next);
    window.history.replaceState(null, '', `#${next}`);
  };

  const historyPanel = (
    <div className="r-panel__history">
      {promo.state !== 'hidden' ? (
        <MacPromoBanner
          busy={linking}
          compact
          message={linkMessage}
          onConnect={() => void linkMac()}
          onDismiss={promo.dismiss}
          state={promo.state}
        />
      ) : null}
      <p className="r-panel__intro">
        {linked
          ? 'One history with Rattle for Mac: dictation from Chrome and the app, kept in sync.'
          : 'Saved in this browser. It syncs with Rattle for Mac when the app is linked.'}
      </p>
      <div className="r-panel__search">
        <Icon className="r-panel__search-icon" name="search" size={15} />
        <input
          aria-label="Search transcript history"
          onChange={event => history.setQuery(event.target.value)}
          placeholder="Search dictation"
          type="search"
          value={history.query}
        />
      </div>

      <div className="r-panel__filters">
        <label>
          <span className="mono-visually-hidden">Model</span>
          <select onChange={event => history.setModel(event.target.value as ModelFilter)} value={history.model}>
            <option value="all">All models</option>
            <option value="whisper-large-v3-turbo">Speed</option>
            <option value="whisper-large-v3">Accuracy</option>
            <option value="mac">Rattle for Mac</option>
          </select>
        </label>
        <label>
          <span className="mono-visually-hidden">Date</span>
          <select onChange={event => history.setDateRange(event.target.value as DateRange)} value={history.dateRange}>
            <option value="all">All time</option>
            <option value="today">Today</option>
            <option value="week">Last 7 days</option>
          </select>
        </label>
        <MonoSwitch
          checked={history.pinnedOnly}
          label="Pinned"
          onChange={event => history.setPinnedOnly(event.target.checked)}
        />
      </div>

      <section className="r-panel__list" aria-busy={history.loading} aria-live="polite">
        {history.loading ? <p className="mono-transcripts__empty">Searching saved dictation…</p> : null}
        {!history.loading && history.records.length === 0 ? (
          <EmptyState icon="history" title={history.query.trim() ? 'No matches' : 'No dictations yet'}>
            {history.query.trim()
              ? 'Try another word, or clear the filters.'
              : 'Click into any text field and press the shortcut to dictate.'}
          </EmptyState>
        ) : null}
        {history.records.length > 0 ? (
          <HistoryList
            extraActions={record => (
              <>
                <RowAction icon="insert" label="Re-insert into the page" onClick={() => void reinsert(record.id)} />
                {!record.pinned ? (
                  <RowAction icon="pin" label="Pin" onClick={() => void mutate('pin', record.id)} />
                ) : null}
              </>
            )}
            onDelete={record => void deleteRecord(record.id)}
            query={history.query}
            records={history.records}
          />
        ) : null}
      </section>
    </div>
  );

  return (
    <main className="r-shell r-panel">
      <header className="r-shell__header">
        <AppMark size={26} />
        <h1 className="r-shell__brand">Rattle</h1>
        <span className="r-shell__spacer" />
        <LinkStatusChip status={mac.status} />
        <MonoButton aria-label="Settings" iconOnly onClick={() => chrome.runtime.openOptionsPage()} tone="quiet">
          <Icon name="settings" size={17} />
        </MonoButton>
      </header>

      <div className="r-shell__content">
        <MonoTabs
          aria-label="Side panel sections"
          onChange={selectTab}
          tabs={[
            { value: 'history', label: 'History', icon: 'history', content: historyPanel },
            { value: 'ask', label: 'Ask', icon: 'ask', content: <AskPanel status={mac.status} /> },
            { value: 'meeting', label: 'Meeting', icon: 'meeting', content: <MeetingPanel status={mac.status} /> },
            { value: 'activity', label: 'Activity', icon: 'activity', content: <ActivityPanel linked={linked} /> },
          ]}
          value={tab}
        />
      </div>
      {confirmation.dialog}
    </main>
  );
};

export default SidePanel;
