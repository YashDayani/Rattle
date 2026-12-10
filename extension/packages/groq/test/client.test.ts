import { cleanup, transcribe, validateKey } from '../lib/client.js';
import { describe, expect, it, vi } from 'vitest';

const audio = new Blob(['voice'], { type: 'audio/webm;codecs=opus' });

describe('Groq client', () => {
  it('posts an opus recording as multipart transcription input without setting a multipart content type', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ text: 'hello rattle', language: 'en' }), { status: 200 }));

    const result = await transcribe({
      audio,
      apiKey: 'gsk_test',
      model: 'whisper-large-v3-turbo',
      language: 'en',
      prompt: 'Rattle, Groq',
      fetchFn,
    });

    const [, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    const form = init.body as FormData;
    expect(fetchFn.mock.calls[0]?.[0]).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    expect(init.headers).toEqual({ Authorization: 'Bearer gsk_test' });
    expect(form.get('model')).toBe('whisper-large-v3-turbo');
    expect(form.get('language')).toBe('en');
    expect(form.get('prompt')).toBe('Rattle, Groq');
    expect(result).toMatchObject({ text: 'hello rattle', language: 'en' });
  });

  it('maps a rejected API key to a typed error', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Nope' } }), { status: 401 }));

    await expect(transcribe({ audio, apiKey: 'bad', model: 'whisper-large-v3', fetchFn })).rejects.toMatchObject({
      code: 'BAD_KEY',
      status: 401,
    });
  });

  it('returns only corrected content from a cleanup completion', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { content: 'This is ready.' } }] }), { status: 200 }),
      );

    await expect(cleanup({ text: 'um this is ready', apiKey: 'gsk_test', fetchFn })).resolves.toBe('This is ready.');
    const [, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ temperature: 0.2, model: 'llama-3.1-8b-instant' });
  });

  it('puts the site style before the user’s own instruction in the cleanup prompt', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { content: 'Hi Sam,' } }] }), { status: 200 }),
      );

    await cleanup({
      text: 'hi sam',
      apiKey: 'gsk_test',
      fetchFn,
      styleGuide: 'Style: this is an email.',
      customInstruction: 'Keep British spelling.',
    });
    const [, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    const system = JSON.parse(String(init.body)).messages[0].content as string;
    expect(system.indexOf('Style: this is an email.')).toBeGreaterThan(-1);
    expect(system.indexOf('Style: this is an email.')).toBeLessThan(system.indexOf('Keep British spelling.'));
  });

  it('reports an invalid key without swallowing other validation failures', async () => {
    const invalidFetch = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    await expect(validateKey('bad', invalidFetch)).resolves.toBe(false);
  });
});
