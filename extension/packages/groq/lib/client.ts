import type { GroqErrorCode, SttModel, TranscriptResult } from '@extension/shared';

const API_ROOT = 'https://api.groq.com/openai/v1';

type GroqFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

interface QuotaSnapshot {
  remainingRequests?: number;
  remainingTokens?: number;
  remainingAudioSeconds?: number;
}

interface TranscribeArgs {
  audio: Blob;
  model: SttModel;
  apiKey: string;
  language?: string;
  prompt?: string;
  signal?: AbortSignal;
  fetchFn?: GroqFetch;
}

interface CleanupArgs {
  text: string;
  apiKey: string;
  model?: string;
  customInstruction?: string | null;
  /** How the text should read where it is going (an email, a chat), from `STYLE_GUIDES`. */
  styleGuide?: string | null;
  signal?: AbortSignal;
  fetchFn?: GroqFetch;
}

class GroqApiError extends Error {
  constructor(
    public readonly code: GroqErrorCode,
    public readonly status: number,
    message: string,
    public readonly quota?: QuotaSnapshot,
  ) {
    super(message);
    this.name = 'GroqApiError';
  }
}

const asNumber = (value: string | null): number | undefined => {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const quotaFrom = (headers: Headers): QuotaSnapshot => ({
  remainingRequests: asNumber(headers.get('x-ratelimit-remaining-requests')),
  remainingTokens: asNumber(headers.get('x-ratelimit-remaining-tokens')),
  remainingAudioSeconds:
    asNumber(headers.get('x-ratelimit-remaining-audio-seconds')) ??
    asNumber(headers.get('x-ratelimit-remaining-audio')),
});

const errorCodeFor = (status: number): GroqErrorCode => {
  if (status === 401 || status === 403) return 'BAD_KEY';
  if (status === 413) return 'AUDIO_TOO_LARGE';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 498) return 'FLEX_CAPACITY';
  if (status >= 500) return 'SERVER_ERROR';
  return 'REQUEST_FAILED';
};

const messageFrom = async (response: Response): Promise<string> => {
  try {
    const body = (await response.json()) as { error?: { message?: unknown }; message?: unknown };
    const message = body.error?.message ?? body.message;
    if (typeof message === 'string' && message.trim()) return message;
  } catch {
    // The platform sometimes sends an empty or non-JSON body for proxy errors.
  }
  return `Groq request failed with status ${response.status}.`;
};

const throwForResponse = async (response: Response): Promise<never> => {
  throw new GroqApiError(
    errorCodeFor(response.status),
    response.status,
    await messageFrom(response),
    quotaFrom(response.headers),
  );
};

const request = async (fetchFn: GroqFetch, input: RequestInfo | URL, init: RequestInit): Promise<Response> => {
  try {
    const response = await fetchFn(input, init);
    if (!response.ok) await throwForResponse(response);
    return response;
  } catch (error) {
    if (error instanceof GroqApiError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new GroqApiError('NETWORK_ERROR', 0, 'Could not reach Groq. Check your connection and try again.');
  }
};

const authenticatedHeaders = (apiKey: string): HeadersInit => ({ Authorization: `Bearer ${apiKey.trim()}` });

export const transcribe = async (args: TranscribeArgs): Promise<TranscriptResult & { quota: QuotaSnapshot }> => {
  const form = new FormData();
  form.append('file', args.audio, 'audio.webm');
  form.append('model', args.model);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  if (args.language && args.language !== 'auto') form.append('language', args.language);
  if (args.prompt?.trim()) form.append('prompt', args.prompt.trim());

  const response = await request(args.fetchFn ?? fetch, `${API_ROOT}/audio/transcriptions`, {
    method: 'POST',
    headers: authenticatedHeaders(args.apiKey),
    body: form,
    signal: args.signal,
  });
  const body = (await response.json()) as { text?: unknown; language?: unknown };
  if (typeof body.text !== 'string') {
    throw new GroqApiError(
      'REQUEST_FAILED',
      response.status,
      'Groq returned a transcription without text.',
      quotaFrom(response.headers),
    );
  }

  return {
    text: body.text.trim(),
    language: typeof body.language === 'string' ? body.language : null,
    quota: quotaFrom(response.headers),
  };
};

export const cleanup = async (args: CleanupArgs): Promise<string> => {
  const wordCount = args.text.trim().split(/\s+/).filter(Boolean).length;
  const system = [
    "Return only the corrected dictated text. Preserve meaning and the speaker's wording.",
    'Remove fillers and false starts, add punctuation and paragraph breaks when useful.',
    'Do not add a preamble, explanation, quotation marks, or new information.',
    args.styleGuide?.trim(),
    args.customInstruction?.trim(),
  ]
    .filter(Boolean)
    .join('\n');
  const body = {
    model: args.model ?? 'llama-3.1-8b-instant',
    temperature: 0.2,
    max_tokens: Math.min(4096, Math.max(16, wordCount * 2)),
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: args.text },
    ],
  };
  const response = await request(args.fetchFn ?? fetch, `${API_ROOT}/chat/completions`, {
    method: 'POST',
    headers: { ...authenticatedHeaders(args.apiKey), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: args.signal,
  });
  const result = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
  const content = result.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new GroqApiError(
      'REQUEST_FAILED',
      response.status,
      'Groq returned an empty cleanup response.',
      quotaFrom(response.headers),
    );
  }
  return content.trim();
};

export const validateKey = async (apiKey: string, fetchFn: GroqFetch = fetch): Promise<boolean> => {
  const response = await fetchFn(`${API_ROOT}/models`, { headers: authenticatedHeaders(apiKey) });
  if (response.status === 401 || response.status === 403) return false;
  if (!response.ok) await throwForResponse(response);
  return true;
};

export { GroqApiError };
export type { CleanupArgs, GroqFetch, QuotaSnapshot, TranscribeArgs };
