import { calculateRms, captureErrorCode, uploadRecording } from './transcribe.js';
import type { CaptureStart } from './transcribe.js';
import type { Msg } from '@extension/shared';

type ActiveCapture = {
  aborted: boolean;
  analyser?: AnalyserNode;
  audioContext?: AudioContext;
  chunks: BlobPart[];
  config: CaptureStart;
  levelTimer?: number;
  recorder: MediaRecorder;
  startedAt: number;
  stream: MediaStream;
};

let activeCapture: ActiveCapture | null = null;
let capturePort: chrome.runtime.Port | null = null;

const getCapturePort = () => {
  if (capturePort) return capturePort;
  capturePort = chrome.runtime.connect({ name: 'rattle-capture' });
  capturePort.onDisconnect.addListener(() => {
    capturePort = null;
  });
  return capturePort;
};

const send = async (message: Msg) => chrome.runtime.sendMessage(message);

const stopTracks = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop());

const disposeLevelMeter = (capture: ActiveCapture) => {
  if (capture.levelTimer !== undefined) window.clearInterval(capture.levelTimer);
  capture.levelTimer = undefined;
  void capture.audioContext?.close().catch(() => undefined);
};

const attachLevelMeter = (capture: ActiveCapture) => {
  try {
    const audioContext = new AudioContext();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    audioContext.createMediaStreamSource(capture.stream).connect(analyser);
    capture.audioContext = audioContext;
    capture.analyser = analyser;
    const samples = new Uint8Array(analyser.fftSize);
    capture.levelTimer = window.setInterval(() => {
      if (!capture.analyser || activeCapture !== capture) return;
      capture.analyser.getByteTimeDomainData(samples);
      try {
        getCapturePort().postMessage({ t: 'CAPTURE_LEVEL', rms: calculateRms(samples) });
      } catch {
        // A worker restart simply drops a visual frame; capture continues safely.
      }
    }, 50);
  } catch {
    // Visual level metering is optional. MediaRecorder remains the source of truth.
  }
};

const completeCapture = async (capture: ActiveCapture) => {
  if (activeCapture !== capture) {
    disposeLevelMeter(capture);
    stopTracks(capture.stream);
    return;
  }
  activeCapture = null;
  disposeLevelMeter(capture);
  stopTracks(capture.stream);
  if (capture.aborted) return;

  try {
    const audio = new Blob(capture.chunks, { type: capture.recorder.mimeType || 'audio/webm' });
    const result = await uploadRecording(audio, capture.config);
    await send({
      t: 'CAPTURE_RESULT',
      text: result.text,
      durationMs: Date.now() - capture.startedAt,
      language: result.language,
    });
  } catch (error) {
    await send({
      t: 'CAPTURE_ERROR',
      code: captureErrorCode(error),
      detail: error instanceof Error ? error.message : undefined,
    });
  }
};

const startCapture = async (config: CaptureStart) => {
  if (activeCapture) await abortCapture();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const options: MediaRecorderOptions = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 32_000 }
      : { mimeType: 'audio/webm', audioBitsPerSecond: 32_000 };
    const recorder = new MediaRecorder(stream, options);
    const capture: ActiveCapture = {
      aborted: false,
      chunks: [],
      config,
      recorder,
      startedAt: Date.now(),
      stream,
    };
    activeCapture = capture;
    recorder.addEventListener('dataavailable', event => {
      if (event.data.size) capture.chunks.push(event.data);
    });
    recorder.addEventListener('stop', () => void completeCapture(capture), { once: true });
    attachLevelMeter(capture);
    recorder.start();
  } catch (error) {
    await send({
      t: 'CAPTURE_ERROR',
      code: 'REQUEST_FAILED',
      detail: error instanceof Error ? `Microphone unavailable: ${error.message}` : 'Microphone unavailable.',
    });
  }
};

const stopCapture = async () => {
  const capture = activeCapture;
  if (capture && capture.recorder.state !== 'inactive') capture.recorder.stop();
};

const abortCapture = async () => {
  const capture = activeCapture;
  if (!capture) return;
  capture.aborted = true;
  disposeLevelMeter(capture);
  if (capture.recorder.state !== 'inactive') capture.recorder.stop();
  else {
    activeCapture = null;
    stopTracks(capture.stream);
  }
};

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const type = (message as { t?: unknown } | null)?.t;
  if (type === 'CAPTURE_START') {
    void startCapture(message as CaptureStart).then(sendResponse);
    return true;
  }
  if (type === 'CAPTURE_STOP') {
    void stopCapture().then(sendResponse);
    return true;
  }
  if (type === 'CAPTURE_ABORT') {
    void abortCapture().then(sendResponse);
    return true;
  }
  return;
});
