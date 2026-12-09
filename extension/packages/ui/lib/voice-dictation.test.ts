import { filterTranscripts, maskApiKey } from './voice-dictation';
import { describe, expect, it } from 'vitest';

const now = new Date('2026-09-10T12:00:00.000Z').getTime();

describe('filterTranscripts', () => {
  it('keeps only pinned matching transcripts when search and pinned filters are combined', () => {
    const transcripts = [
      {
        id: '1',
        createdAt: now - 1_000,
        finalText: 'Interview notes from the design review',
        model: 'whisper-large-v3-turbo' as const,
        pinned: true,
      },
      {
        id: '2',
        createdAt: now - 2_000,
        finalText: 'Interview follow-up for the research team',
        model: 'whisper-large-v3' as const,
        pinned: false,
      },
      {
        id: '3',
        createdAt: now - 3_000,
        finalText: 'Sprint planning notes',
        model: 'whisper-large-v3' as const,
        pinned: true,
      },
    ];

    expect(
      filterTranscripts(transcripts, {
        query: 'INTERVIEW',
        pinnedOnly: true,
        model: 'all',
        dateRange: 'all',
      }),
    ).toEqual([transcripts[0]]);
  });

  it('excludes records outside the selected date range', () => {
    const transcripts = [
      {
        id: 'today',
        createdAt: now - 60 * 60 * 1_000,
        finalText: 'Today’s standup notes',
        model: 'whisper-large-v3-turbo' as const,
        pinned: false,
      },
      {
        id: 'last-week',
        createdAt: now - 8 * 24 * 60 * 60 * 1_000,
        finalText: 'Last week’s follow-up',
        model: 'whisper-large-v3-turbo' as const,
        pinned: false,
      },
    ];

    expect(
      filterTranscripts(transcripts, { query: '', pinnedOnly: false, model: 'all', dateRange: 'today' }, now).map(
        transcript => transcript.id,
      ),
    ).toEqual(['today']);
  });
});

describe('maskApiKey', () => {
  it('keeps the Groq prefix and final four characters without exposing the middle of a saved key', () => {
    expect(maskApiKey('gsk_1234567890abcdef')).toBe('gsk_••••••••cdef');
  });

  it('returns the setup prompt when no key is saved', () => {
    expect(maskApiKey(null)).toBe('No API key saved');
  });
});
