import { describeMacStatus, FEATURE_STATE_LABELS, featureState, isLinked, linkChip } from '@extension/shared';
import { Card, Chip, Icon, MonoButton, MonoSwitch, Row } from '@extension/ui';
import type { FeatureId, FeatureState, IconName, MacStatus, Settings, SettingsPatch } from '@extension/shared';

type MacTabProps = {
  settings: Settings;
  status: MacStatus | null;
  siteAccess: boolean;
  busy: boolean;
  message: string;
  onLink: () => void;
  onUnlink: () => void;
  onGrantSiteAccess: () => void;
  onUpdate: (patch: SettingsPatch) => void;
};

type FeatureGroup = 'Dictation' | 'Meetings' | 'Notes and answers';

type Feature = {
  id: FeatureId;
  group: FeatureGroup;
  icon: IconName;
  title: string;
  description: string;
  tryIt: string;
};

const FEATURES: readonly Feature[] = [
  {
    id: 'context',
    group: 'Dictation',
    icon: 'wand',
    title: 'Context-aware dictation',
    description: 'Picks the Style for the site you’re on: Email in Gmail, Work in Slack.',
    tryIt: 'Open a Gmail reply and press fn.',
  },
  {
    id: 'engine',
    group: 'Dictation',
    icon: 'mic',
    title: 'One dictation engine',
    description: 'The shortcut and popup dictate through the app, so Style, dictionary and history match.',
    tryIt: 'Click into a text field and press ⌘⇧U.',
  },
  {
    id: 'meetings',
    group: 'Meetings',
    icon: 'meeting',
    title: 'Meeting detection',
    description: 'On Google Meet, Zoom and Teams, offers to record the call.',
    tryIt: 'Join a Google Meet call.',
  },
  {
    id: 'speakers',
    group: 'Meetings',
    icon: 'users',
    title: 'Speaker names',
    description: 'Transcripts name who was talking, not “Others”.',
    tryIt: 'Record a Meet call, then open its transcript.',
  },
  {
    id: 'briefs',
    group: 'Meetings',
    icon: 'note',
    title: 'People briefs',
    description: 'What you last discussed with everyone on the call.',
    tryIt: 'In a call, open the side panel’s Meeting tab.',
  },
  {
    id: 'followups',
    group: 'Meetings',
    icon: 'mail',
    title: 'Follow-up emails',
    description: 'A follow-up drafted from the notes, opened in Gmail.',
    tryIt: 'After a call, choose Draft follow-up email.',
  },
  {
    id: 'save',
    group: 'Notes and answers',
    icon: 'bookmark',
    title: 'Save from the web',
    description: 'Save a selection, or a summary of the page, as a Rattle note.',
    tryIt: 'Select text, right-click, Save selection to Rattle.',
  },
  {
    id: 'ask',
    group: 'Notes and answers',
    icon: 'ask',
    title: 'Ask Rattle',
    description: 'Answers from your notes and meetings, with this page as context.',
    tryIt: 'Open the side panel and choose Ask.',
  },
];

const GROUPS: readonly FeatureGroup[] = ['Dictation', 'Meetings', 'Notes and answers'];

const STATE_TONE: Record<FeatureState, 'success' | 'warn' | 'muted'> = {
  active: 'success',
  'needs-site-access': 'warn',
  'needs-mac': 'muted',
  'needs-ai': 'warn',
  off: 'muted',
};

const StatusChip = ({ state }: { state: FeatureState }) => (
  <Chip className="r-feature__status" tone={STATE_TONE[state]}>
    {state === 'active' ? <span aria-hidden="true" className="r-dot r-dot--linked" /> : null}
    {FEATURE_STATE_LABELS[state]}
  </Chip>
);

const SIDES = [
  {
    icon: 'browser' as IconName,
    title: 'In Chrome',
    points: ['Sees the page and field you’re in', 'Spots Meet, Zoom and Teams calls', 'Knows who’s speaking'],
  },
  {
    icon: 'audioLines' as IconName,
    title: 'In Rattle for Mac',
    points: ['Listens and writes', 'Records and summarizes meetings', 'Keeps your notes and history'],
  },
];

/** What each side does, joined by the live link between them. */
const Diagram = ({ linked, tone }: { linked: boolean; tone: string }) => (
  <div aria-label="How Chrome and Rattle for Mac work together" className="r-how" data-linked={linked}>
    {SIDES.map((side, index) => (
      <Card className="r-how__side" key={side.title}>
        <span className={index === 1 ? 'r-how__glyph r-how__glyph--app' : 'r-how__glyph'}>
          <Icon name={side.icon} size={18} strokeWidth={index === 1 ? 2 : undefined} />
        </span>
        <p className="r-how__title">{side.title}</p>
        <ul className="r-how__points">
          {side.points.map(point => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </Card>
    ))}
    <span className="r-how__link" data-tone={tone}>
      <Icon name={linked ? 'link' : 'unlink'} size={15} />
      <span aria-hidden="true" className={`r-dot r-dot--${tone}`} />
    </span>
  </div>
);

const MacTab = ({
  settings,
  status,
  siteAccess,
  busy,
  message,
  onLink,
  onUnlink,
  onGrantSiteAccess,
  onUpdate,
}: MacTabProps) => {
  const linked = isLinked(status);
  const chip = linkChip(status);
  const inputs = {
    linked,
    siteAccess,
    useMacApp: settings.mac.useMacApp,
    offerMeetingRecording: settings.mac.offerMeetingRecording,
    aiMissing: status?.aiMissing,
  };
  const states = Object.fromEntries(FEATURES.map(feature => [feature.id, featureState(feature.id, inputs)])) as Record<
    FeatureId,
    FeatureState
  >;
  const needSiteAccess = Object.values(states).filter(state => state === 'needs-site-access').length;

  return (
    <>
      <Card aria-label="Link" className="r-options__card">
        <Row
          detail={<span aria-live="polite">{linked ? chip.detail : describeMacStatus(status)}</span>}
          leading={
            <span className="r-options__row-glyph">
              <Icon name={linked ? 'link' : 'unlink'} size={18} />
            </span>
          }
          title={
            <span className="r-options__link-title">
              {chip.label}
              {status?.state === 'connecting' ? null : (
                <span aria-hidden="true" className={`r-dot r-dot--${chip.tone}`} />
              )}
            </span>
          }
          trailing={
            settings.mac.enabled && status?.permitted ? (
              <MonoButton onClick={onUnlink}>Unlink</MonoButton>
            ) : (
              <MonoButton disabled={busy} onClick={onLink} tone="primary">
                {busy || status?.state === 'connecting' ? 'Linking…' : 'Link Rattle for Mac'}
              </MonoButton>
            )
          }
        />
        {settings.mac.enabled && status?.permitted && !linked && status.state !== 'connecting' ? (
          <Row
            detail="Rattle tries a few times, then waits. Open Rattle for Mac, then try again."
            title="Not reaching the app"
            trailing={<MonoButton onClick={onLink}>Try again</MonoButton>}
          />
        ) : null}
        {message ? <p className="r-options__card-note">{message}</p> : null}
      </Card>

      <Card aria-label="Rattle for Mac settings" className="r-options__card">
        <Row
          detail="When the app is linked, the shortcut and the popup dictate there. Otherwise Chrome records with Groq."
          title="Dictate with Rattle for Mac"
          trailing={
            <MonoSwitch
              aria-label="Dictate with Rattle for Mac"
              checked={settings.mac.useMacApp}
              label=""
              labelClassName="r-switch-only"
              onChange={event => onUpdate({ mac: { useMacApp: event.target.checked } })}
            />
          }
        />
        <Row
          detail="On Google Meet, Zoom and Teams, ask whether to record the call in Rattle for Mac."
          title="Offer to record meetings"
          trailing={
            <MonoSwitch
              aria-label="Offer to record meetings"
              checked={settings.mac.offerMeetingRecording}
              label=""
              labelClassName="r-switch-only"
              onChange={event => onUpdate({ mac: { offerMeetingRecording: event.target.checked } })}
            />
          }
        />
      </Card>

      <section className="r-options__group">
        <div className="r-options__group-head">
          <h2 className="r-options__group-title">How it works</h2>
          <p className="r-row__detail">They talk over a private link on this Mac. Nothing goes through a server.</p>
        </div>
        <Diagram linked={linked} tone={chip.tone} />
      </section>

      <section className="r-options__group">
        <div className="r-options__group-head">
          <h2 className="r-options__group-title">Features</h2>
          <p className="r-row__detail">Each one shows whether it’s working right now.</p>
        </div>
        {needSiteAccess > 0 ? (
          <Card className="r-features__notice">
            <Row
              detail="Chrome needs to read the page for context, meetings and speaker names."
              leading={
                <span className="r-options__row-glyph r-features__notice-glyph">
                  <Icon name="warn" size={17} />
                </span>
              }
              title={`${needSiteAccess} ${needSiteAccess === 1 ? 'feature needs' : 'features need'} website access`}
              trailing={
                <MonoButton onClick={onGrantSiteAccess} tone="primary">
                  Allow website access
                </MonoButton>
              }
            />
          </Card>
        ) : null}
        {GROUPS.map(group => (
          <div className="r-features__group" key={group}>
            <p className="r-section-label">{group}</p>
            <Card className="r-features">
              {FEATURES.filter(feature => feature.group === group).map(feature => {
                const state = states[feature.id];
                return (
                  <div className="r-feature" data-state={state} key={feature.id}>
                    <span className="r-feature__glyph">
                      <Icon name={feature.icon} size={17} />
                    </span>
                    <div className="r-feature__copy">
                      <p className="r-feature__title">{feature.title}</p>
                      <p className="r-feature__description">{feature.description}</p>
                      <p className="r-feature__try">Try: {feature.tryIt}</p>
                    </div>
                    <StatusChip state={state} />
                  </div>
                );
              })}
            </Card>
          </div>
        ))}
      </section>
    </>
  );
};

export { FEATURES, MacTab };
