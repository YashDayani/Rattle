import { cn } from '../utils.js';
import { formatDuration, formatRelativeTime, getModelLabel } from '../voice-dictation.js';
import type { TranscriptRecord } from '@extension/shared';
import type { ReactNode } from 'react';

type HighlightedTextProps = {
  query: string;
  text: string;
};

type TranscriptCardProps = {
  actions?: ReactNode;
  className?: string;
  query?: string;
  record: TranscriptRecord;
};

/** Marks every case-insensitive occurrence of the live search term. */
const HighlightedText = ({ query, text }: HighlightedTextProps) => {
  const term = query.trim();

  if (!term) return <>{text}</>;

  const sections = text.split(new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'));

  return (
    <>
      {sections.map((section, index) =>
        section.localeCompare(term, undefined, { sensitivity: 'accent' }) === 0 ? (
          <mark key={index}>{section}</mark>
        ) : (
          section
        ),
      )}
    </>
  );
};

/**
 * One saved transcript. Actions are passed in rather than baked in: the side
 * panel can re-insert into the page behind it, which the settings tab cannot.
 */
const TranscriptCard = ({ actions, className, query = '', record }: TranscriptCardProps) => (
  <article className={cn('mono-transcript', className)}>
    <div className="mono-transcript__meta">
      <span>{formatRelativeTime(record.createdAt)}</span>
      <span>{getModelLabel(record.model)}</span>
      <span>{formatDuration(record.durationMs)}</span>
      {record.origin ? <span>{record.origin}</span> : record.app ? <span>{record.app}</span> : null}
      {record.pinned ? <span>Pinned</span> : null}
      {!record.insertedOk ? <span>Copied</span> : null}
    </div>
    <p className="mono-transcript__text">
      <HighlightedText query={query} text={record.finalText} />
    </p>
    {actions ? <div className="mono-transcript__actions">{actions}</div> : null}
  </article>
);

export { HighlightedText, TranscriptCard };
