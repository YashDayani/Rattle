import type { DictationState, MacStatus } from './bridge-protocol.js';
import type { Settings } from './domain.js';

type LinkTone = 'linked' | 'connecting' | 'off';

interface LinkChip {
  tone: LinkTone;
  /** Short: fits the popup header. */
  label: string;
  /** One sentence for a tooltip or a settings row. */
  detail: string;
}

/** Whether the extension is talking to the app right now. */
const isLinked = (status: MacStatus | null | undefined): boolean =>
  Boolean(status?.enabled && status.permitted && status.state === 'connected');

/**
 * Rattle for Mac does the dictating started in Chrome (linked, and "Use Rattle for Mac" on), so the app's speech,
 * cleanup, style and dictionary settings apply and the browser's own copies are set aside.
 */
const macOwnsDictation = (
  settings: Pick<Settings, 'mac'> | null | undefined,
  status: MacStatus | null | undefined,
): boolean => Boolean(settings?.mac.enabled && settings.mac.useMacApp && isLinked(status));

/** The link-status chip in the popup and side panel headers. */
const linkChip = (status: MacStatus | null | undefined): LinkChip => {
  if (!status) return { tone: 'connecting', label: 'Connecting…', detail: 'Checking for Rattle for Mac.' };
  if (!status.enabled || !status.permitted) {
    return { tone: 'off', label: 'Not linked', detail: 'Link Rattle for Mac in Settings to use it from Chrome.' };
  }
  switch (status.state) {
    case 'connected':
      return {
        tone: 'linked',
        label: 'Linked to Mac',
        detail: status.appVersion
          ? `Linked to Rattle for Mac ${status.appVersion}. Dictation, meetings and notes go through the app.`
          : 'Linked to Rattle for Mac. Dictation, meetings and notes go through the app.',
      };
    case 'connecting':
      return { tone: 'connecting', label: 'Connecting…', detail: 'Reaching Rattle for Mac.' };
    default:
      return {
        tone: 'off',
        label: 'Not linked',
        detail: status.hostMissing
          ? 'Open Rattle for Mac once so it can register with Chrome.'
          : 'Rattle for Mac isn’t running. Open it to link again.',
      };
  }
};

/** "03:12", or "1:03:12" past an hour. Negative or missing input reads as zero. */
const formatElapsed = (ms: number): string => {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
};

/** What the popup's dictation card says while it mirrors the app. */
const macDictationCopy = (state: DictationState | undefined): { title: string; action: string } => {
  switch (state) {
    case 'listening':
      return { title: 'Listening in Rattle for Mac', action: 'Stop' };
    case 'processing':
      return { title: 'Rattle for Mac is writing', action: 'Working…' };
    default:
      return { title: 'Dictation runs in Rattle for Mac', action: 'Start dictation' };
  }
};

type FeatureId = 'context' | 'engine' | 'meetings' | 'speakers' | 'briefs' | 'followups' | 'save' | 'ask';

type FeatureState = 'active' | 'needs-site-access' | 'needs-mac' | 'needs-ai' | 'off';

interface FeatureInputs {
  linked: boolean;
  siteAccess: boolean;
  useMacApp: boolean;
  offerMeetingRecording: boolean;
  /** The app answered an AI request with `no_ai` since the link came up. */
  aiMissing?: boolean;
}

const FEATURE_STATE_LABELS: Record<FeatureState, string> = {
  active: 'Active',
  'needs-site-access': 'Needs website access',
  'needs-mac': 'Needs Rattle for Mac',
  'needs-ai': 'Needs an AI model in Rattle',
  off: 'Off',
};

/** Features that wait on the app's AI model, and so can report `needs-ai`. */
const AI_FEATURES: ReadonlySet<FeatureId> = new Set<FeatureId>(['briefs', 'followups', 'ask']);

/**
 * The live status chip on each "How it works" card. Order matters: a setting
 * that is off says Off before anything else, then the link, then the page
 * access the feature needs, then the app's AI model where that is known.
 */
const featureState = (feature: FeatureId, input: FeatureInputs): FeatureState => {
  if (feature === 'engine' && !input.useMacApp) return 'off';
  if ((feature === 'meetings' || feature === 'speakers') && !input.offerMeetingRecording) return 'off';
  if (!input.linked) return 'needs-mac';
  if ((feature === 'context' || feature === 'meetings' || feature === 'speakers') && !input.siteAccess) {
    return 'needs-site-access';
  }
  if (AI_FEATURES.has(feature) && input.aiMissing) return 'needs-ai';
  return 'active';
};

export { FEATURE_STATE_LABELS, featureState, formatElapsed, isLinked, linkChip, macDictationCopy, macOwnsDictation };
export type { FeatureId, FeatureInputs, FeatureState, LinkChip, LinkTone };
