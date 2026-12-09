interface OffscreenApi {
  hasDocument(): Promise<boolean>;
  createDocument(options: { url: string; reasons: string[]; justification: string }): Promise<void>;
  closeDocument(): Promise<void>;
}

const offscreenDocument = {
  url: 'offscreen/index.html',
  reasons: ['USER_MEDIA'],
  justification: 'Record microphone audio for speech-to-text transcription.',
};

/** Manages Chrome's one permitted offscreen document and its short idle lease. */
class OffscreenManager {
  #creating: Promise<void> | undefined;
  #closeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly api: OffscreenApi = chrome.offscreen,
    private readonly idleMs = 30_000,
  ) {}

  async ensure(): Promise<void> {
    this.cancelScheduledClose();
    if (this.#creating) return this.#creating;

    this.#creating = (async () => {
      if (!(await this.api.hasDocument())) await this.api.createDocument(offscreenDocument);
    })().finally(() => {
      this.#creating = undefined;
    });

    return this.#creating;
  }

  scheduleClose(): void {
    this.cancelScheduledClose();
    this.#closeTimer = setTimeout(() => {
      void this.close();
    }, this.idleMs);
  }

  cancelScheduledClose(): void {
    if (this.#closeTimer !== undefined) {
      clearTimeout(this.#closeTimer);
      this.#closeTimer = undefined;
    }
  }

  async close(): Promise<void> {
    this.cancelScheduledClose();
    if (await this.api.hasDocument()) await this.api.closeDocument();
  }
}

export { OffscreenManager };
export type { OffscreenApi };
