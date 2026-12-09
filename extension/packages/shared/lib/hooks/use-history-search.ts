import { sendMessage } from '../messages.js';
import { useEffect, useMemo, useState } from 'react';
import type { HistoryFilters, TranscriptRecord } from '../domain.js';

type DateRange = 'all' | 'today' | 'week';

type ModelFilter = 'all' | TranscriptRecord['model'];

type HistorySearchOptions = {
  /** Skips querying while false, so a tab that is never opened costs nothing. */
  enabled?: boolean;
};

type HistorySearch = {
  dateRange: DateRange;
  loading: boolean;
  model: ModelFilter;
  pinnedOnly: boolean;
  query: string;
  records: TranscriptRecord[];
  refresh: () => void;
  removeRecord: (id: string) => void;
  setDateRange: (value: DateRange) => void;
  setModel: (value: ModelFilter) => void;
  setPinnedOnly: (value: boolean) => void;
  setQuery: (value: string) => void;
  updateRecord: (id: string, patch: Partial<TranscriptRecord>) => void;
};

const WEEK_MS = 604_800_000;

const SEARCH_DEBOUNCE_MS = 150;

/**
 * Debounced transcript search against the background history store, shared by
 * the side panel and the settings History tab so the two cannot drift.
 *
 * Mutations are applied locally as well as sent, which keeps a delete or a pin
 * from costing a full round trip and re-render of the list.
 */
export const useHistorySearch = ({ enabled = true }: HistorySearchOptions = {}): HistorySearch => {
  const [query, setQuery] = useState('');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [model, setModel] = useState<ModelFilter>('all');
  const [dateRange, setDateRange] = useState<DateRange>('all');
  const [records, setRecords] = useState<TranscriptRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);

  const filters = useMemo<HistoryFilters>(() => {
    const now = Date.now();

    return {
      pinned: pinnedOnly || undefined,
      models: model === 'all' ? undefined : [model],
      dateFrom:
        dateRange === 'today'
          ? new Date(new Date(now).setHours(0, 0, 0, 0)).getTime()
          : dateRange === 'week'
            ? now - WEEK_MS
            : undefined,
    };
  }, [dateRange, model, pinnedOnly]);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    const timer = window.setTimeout(() => {
      void (async () => {
        setLoading(true);
        try {
          const result = await sendMessage({ t: 'HISTORY_QUERY', q: query, filters });
          // A slower earlier query must not overwrite a newer one's results.
          if (!cancelled) setRecords(result.records);
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, filters, query, reloadToken]);

  // A sync with Rattle for Mac added, changed or removed records: reload the list.
  useEffect(() => {
    if (!enabled) return;
    const runtime = globalThis.chrome?.runtime;
    if (!runtime?.onMessage) return;
    const listener = (message: unknown) => {
      if (typeof message === 'object' && message !== null && (message as { t?: unknown }).t === 'HISTORY_CHANGED')
        setReloadToken(token => token + 1);
    };
    runtime.onMessage.addListener(listener);
    return () => runtime.onMessage.removeListener(listener);
  }, [enabled]);

  return {
    dateRange,
    loading,
    model,
    pinnedOnly,
    query,
    records,
    refresh: () => setReloadToken(token => token + 1),
    removeRecord: (id: string) => setRecords(current => current.filter(record => record.id !== id)),
    setDateRange,
    setModel,
    setPinnedOnly,
    setQuery,
    updateRecord: (id: string, patch: Partial<TranscriptRecord>) =>
      setRecords(current => current.map(record => (record.id === id ? { ...record, ...patch } : record))),
  };
};

export type { DateRange, HistorySearch, HistorySearchOptions, ModelFilter };
