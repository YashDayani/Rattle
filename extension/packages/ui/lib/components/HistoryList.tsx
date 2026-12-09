import { Icon } from './Icon.js';
import { HighlightedText } from './TranscriptCard.js';
import { useState } from 'react';
import type { TranscriptRecord } from '@extension/shared';
import type { ReactNode } from 'react';

type HistoryListProps = {
  records: TranscriptRecord[];
  query?: string;
  /** Extra icon buttons before Copy and Delete, e.g. Re-insert or Pin. */
  extraActions?: (record: TranscriptRecord) => ReactNode;
  onDelete: (record: TranscriptRecord) => void;
  now?: number;
};

const DAY_MS = 86_400_000;

const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0);

/** "TODAY", "YESTERDAY", "MONDAY, DEC 8": the Mac app's day headings. */
const dayLabel = (time: number, now: number): string => {
  const day = startOfDay(time);
  const today = startOfDay(now);
  if (day === today) return 'TODAY';
  if (day === startOfDay(today - DAY_MS / 2)) return 'YESTERDAY';
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
    .format(time)
    .toUpperCase();
};

/** Records grouped by day in list order (newest first). */
const groupByDay = (records: TranscriptRecord[], now: number): [string, TranscriptRecord[]][] => {
  const groups: [string, TranscriptRecord[]][] = [];
  for (const record of records) {
    const label = dayLabel(record.createdAt, now);
    const last = groups.at(-1);
    if (last?.[0] === label) last[1].push(record);
    else groups.push([label, [record]]);
  }
  return groups;
};

const formatTime = (time: number): string =>
  new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(time);

/** A quiet icon button for a row's top-right corner. */
const RowAction = ({
  label,
  icon,
  onClick,
  tone,
}: {
  label: string;
  icon: Parameters<typeof Icon>[0]['name'];
  onClick: () => void;
  tone?: 'danger';
}) => (
  <button
    aria-label={label}
    className={
      tone === 'danger' ? 'mono-history-row__action mono-history-row__action--danger' : 'mono-history-row__action'
    }
    onClick={onClick}
    title={label}
    type="button">
    <Icon name={icon} size={16} />
  </button>
);

const HistoryRow = ({
  record,
  query,
  extraActions,
  onDelete,
}: {
  record: TranscriptRecord;
  query: string;
  extraActions?: (record: TranscriptRecord) => ReactNode;
  onDelete: (record: TranscriptRecord) => void;
}) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(record.finalText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_200);
  };
  const where = record.origin ?? record.app;

  return (
    <article className="mono-history-row">
      <time className="mono-history-row__time" dateTime={new Date(record.createdAt).toISOString()}>
        {formatTime(record.createdAt)}
      </time>
      <div className="mono-history-row__body">
        <p className="mono-history-row__text">
          <HighlightedText query={query} text={record.finalText} />
        </p>
        {where || record.pinned ? (
          <div className="mono-history-row__chips">
            {where ? (
              <span className="mono-history-chip" title={record.origin ? record.origin : `Dictated into ${record.app}`}>
                <Icon name={record.origin ? 'globe' : 'laptop'} size={12} />
                {where}
              </span>
            ) : null}
            {record.pinned ? (
              <span className="mono-history-chip">
                <Icon name="pin" size={12} />
                Pinned
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="mono-history-row__actions">
        {extraActions?.(record)}
        <RowAction icon={copied ? 'check' : 'copy'} label={copied ? 'Copied' : 'Copy'} onClick={() => void copy()} />
        <RowAction icon="trash" label="Delete" onClick={() => onDelete(record)} tone="danger" />
      </div>
    </article>
  );
};

/**
 * Dictation history laid out like the Mac app's: day headings, a card per day,
 * the time on the left, and the row's actions in its top-right corner on hover.
 */
const HistoryList = ({ records, query = '', extraActions, onDelete, now = Date.now() }: HistoryListProps) => (
  <div className="mono-history">
    {groupByDay(records, now).map(([label, items]) => (
      <section aria-label={label} className="mono-history__day" key={label}>
        <h2 className="mono-history__heading">{label}</h2>
        <div className="mono-history__card">
          {items.map(record => (
            <HistoryRow extraActions={extraActions} key={record.id} onDelete={onDelete} query={query} record={record} />
          ))}
        </div>
      </section>
    ))}
  </div>
);

export { dayLabel, groupByDay, HistoryList, RowAction };
