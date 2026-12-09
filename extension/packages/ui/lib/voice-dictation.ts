type DictationModel = 'whisper-large-v3' | 'whisper-large-v3-turbo' | 'mac';

type TranscriptListItem = {
  id: string;
  createdAt: number;
  finalText: string;
  model: DictationModel;
  pinned: boolean;
  origin?: string | null;
  durationMs?: number;
  insertedOk?: boolean;
};

type TranscriptFilters = {
  query: string;
  pinnedOnly: boolean;
  model: DictationModel | 'all';
  dateRange: 'all' | 'today' | 'week';
};

const getRangeStart = (dateRange: TranscriptFilters['dateRange'], now: number): number | null => {
  if (dateRange === 'all') return null;

  if (dateRange === 'week') return now - 7 * 24 * 60 * 60 * 1_000;

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  return startOfToday.getTime();
};

export const filterTranscripts = <T extends TranscriptListItem>(
  transcripts: readonly T[],
  filters: TranscriptFilters,
  now = Date.now(),
): T[] => {
  const query = filters.query.trim().toLocaleLowerCase();
  const rangeStart = getRangeStart(filters.dateRange, now);

  return transcripts.filter(transcript => {
    const hasMatchingText = !query || transcript.finalText.toLocaleLowerCase().includes(query);
    const hasMatchingPin = !filters.pinnedOnly || transcript.pinned;
    const hasMatchingModel = filters.model === 'all' || transcript.model === filters.model;
    const isInDateRange = rangeStart === null || transcript.createdAt >= rangeStart;

    return hasMatchingText && hasMatchingPin && hasMatchingModel && isInDateRange;
  });
};

export const maskApiKey = (apiKey: string | null | undefined): string => {
  if (!apiKey) return 'No API key saved';

  if (apiKey.length <= 8) return '••••••••';

  return `${apiKey.slice(0, 4)}••••••••${apiKey.slice(-4)}`;
};

export const formatRelativeTime = (timestamp: number, now = Date.now()): string => {
  const elapsedSeconds = Math.max(0, Math.floor((now - timestamp) / 1_000));

  if (elapsedSeconds < 60) return 'Just now';
  if (elapsedSeconds < 60 * 60) return `${Math.floor(elapsedSeconds / 60)}m ago`;
  if (elapsedSeconds < 24 * 60 * 60) return `${Math.floor(elapsedSeconds / 3_600)}h ago`;
  if (elapsedSeconds < 7 * 24 * 60 * 60) return `${Math.floor(elapsedSeconds / 86_400)}d ago`;

  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(timestamp);
};

export const formatDuration = (durationMs?: number): string => {
  if (!durationMs) return '—';

  const seconds = Math.max(1, Math.round(durationMs / 1_000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

export const getModelLabel = (model: DictationModel): 'Speed' | 'Accuracy' | 'Rattle for Mac' =>
  model === 'mac' ? 'Rattle for Mac' : model === 'whisper-large-v3-turbo' ? 'Speed' : 'Accuracy';

export type { DictationModel, TranscriptFilters, TranscriptListItem };
