import { formatActivityTime, groupActivityByDay, useActivity, useNow } from '@extension/shared';
import { Chip, EmptyState, Icon } from '@extension/ui';
import type { ActivityFeature, ActivityItem, IconName } from '@extension/shared';

const FEATURE_ICONS: Record<ActivityFeature, IconName> = {
  connection: 'link',
  dictation: 'mic',
  meeting: 'meeting',
  note: 'note',
  summary: 'sparkles',
  ask: 'ask',
  brief: 'users',
  followup: 'mail',
};

const ActivityRow = ({ item, now }: { item: ActivityItem; now: number }) => (
  <li className="r-activity__row" data-ok={item.ok}>
    <span className="r-activity__icon">
      <Icon name={item.ok ? FEATURE_ICONS[item.feature] : 'warn'} size={16} />
    </span>
    <div className="r-activity__copy">
      <p className="r-activity__title">{item.title}</p>
      {item.detail || item.site ? (
        <p className="r-activity__detail">{[item.detail, item.site].filter(Boolean).join(' · ')}</p>
      ) : null}
    </div>
    <div className="r-activity__meta">
      <time dateTime={new Date(item.at).toISOString()}>{formatActivityTime(item.at, now)}</time>
      <Chip title={item.source === 'mac' ? 'Ran in Rattle for Mac' : 'Ran in Chrome'} tone="muted">
        {item.source === 'mac' ? 'Mac' : 'Chrome'}
      </Chip>
    </div>
  </li>
);

/**
 * What Rattle did, newest first: the app's own log (`activity.list`, then live
 * `activity` events) next to the extension's, so it is clear which features ran
 * and where.
 */
const ActivityPanel = ({ linked }: { linked: boolean }) => {
  const activity = useActivity(linked);
  const now = useNow(true, 30_000);
  const days = groupActivityByDay(activity.items, now);

  return (
    <div className="r-activity">
      <p className="r-panel__intro">
        What Rattle did for you, in Chrome and in Rattle for Mac.
        {!linked ? ' Link Rattle for Mac to see the app’s side too.' : null}
      </p>
      {activity.macError && linked ? (
        <p className="r-panel__note">
          <Icon name="warn" size={14} strokeWidth={2} /> Couldn’t load Rattle for Mac’s activity: {activity.macError}
        </p>
      ) : null}

      {!activity.loading && days.length === 0 ? (
        <EmptyState icon="activity" title="Nothing yet">
          Dictation, meeting recordings, saved notes, summaries and questions show up here as they happen, with where
          they ran.
        </EmptyState>
      ) : null}

      <div aria-busy={activity.loading} aria-live="polite" className="r-activity__days">
        {days.map(day => (
          <section aria-label={day.label} className="r-activity__day" key={day.day}>
            <h2 className="r-section-label">{day.label}</h2>
            <ul className="r-activity__list">
              {day.items.map(item => (
                <ActivityRow item={item} key={`${item.source}:${item.id}`} now={now} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
};

export { ActivityPanel, FEATURE_ICONS };
