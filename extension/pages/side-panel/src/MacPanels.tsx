import { buildGmailComposeUrl, formatElapsed, isLinked, macRequest, sendMessage, useNow } from '@extension/shared';
import { Card, Chip, EmptyState, Icon, MonoButton, MonoSwitch } from '@extension/ui';
import { useEffect, useState } from 'react';
import type { BridgeResult, MacStatus, MeetingState, PageText } from '@extension/shared';

const openMacSettings = () => void chrome.tabs.create({ url: chrome.runtime.getURL('options/index.html#mac') });

const NotConnected = ({ feature }: { feature: string }) => (
  <div className="r-panel__empty">
    <EmptyState icon="laptop" title="Needs Rattle for Mac">
      <p>{feature}</p>
      <MonoButton onClick={openMacSettings} size="compact" tone="primary">
        Link Rattle for Mac
      </MonoButton>
    </EmptyState>
  </div>
);

const AskPanel = ({ status }: { status: MacStatus | null }) => {
  const [question, setQuestion] = useState('');
  const [includePage, setIncludePage] = useState(true);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!isLinked(status)) {
    return (
      <NotConnected feature="Ask questions answered from your Rattle notes and meetings, with this page as context." />
    );
  }

  const ask = async () => {
    const trimmed = question.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    setAnswer('');
    try {
      let page: PageText | undefined;
      if (includePage) {
        const reply = await sendMessage({ t: 'ACTIVE_PAGE_GET' });
        if (!reply.ok) {
          setError(reply.error);
          return;
        }
        page = reply.result;
      }
      const reply = await macRequest('ask', page ? { question: trimmed, page } : { question: trimmed });
      if (reply.ok) setAnswer(reply.result.answer);
      else setError(reply.code === 'no_ai' ? 'Set up an AI model in Rattle for Mac to ask questions.' : reply.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="r-mac"
      onSubmit={event => {
        event.preventDefault();
        void ask();
      }}>
      <p className="r-panel__intro">Answers come from your Rattle notes and meetings, in Rattle for Mac.</p>
      <label className="r-mac__field">
        <span className="mono-visually-hidden">Question</span>
        <textarea
          onChange={event => setQuestion(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void ask();
          }}
          placeholder="What did we decide about the launch date?"
          rows={3}
          value={question}
        />
      </label>
      <div className="r-mac__ask-row">
        <MonoSwitch
          checked={includePage}
          label="Include this page"
          onChange={event => setIncludePage(event.target.checked)}
        />
        <MonoButton disabled={busy || !question.trim()} tone="primary" type="submit">
          {busy ? 'Asking…' : 'Ask'}
        </MonoButton>
      </div>
      <div aria-live="polite" className="r-mac__result">
        {busy ? (
          <p className="r-mac__thinking">
            <span aria-hidden="true" className="r-flow r-flow--inline">
              <span className="r-flow__dots">
                <i />
                <i />
                <i />
              </span>
            </span>
            Rattle for Mac is reading your notes…
          </p>
        ) : null}
        {error ? (
          <p className="r-mac__error">
            <Icon name="warn" size={14} strokeWidth={2} />
            {error}
          </p>
        ) : null}
        {answer ? (
          <Card className="r-mac__answer">
            <div className="r-mac__answer-head">
              <Icon name="sparkles" size={14} />
              <span>Answer</span>
              <Chip tone="muted">Mac</Chip>
            </div>
            <p>{answer}</p>
          </Card>
        ) : null}
      </div>
    </form>
  );
};

const MeetingPanel = ({ status }: { status: MacStatus | null }) => {
  const [meeting, setMeeting] = useState<MeetingState | null>(null);
  const [brief, setBrief] = useState<BridgeResult<'people.brief'> | null>(null);
  const [busy, setBusy] = useState<'brief' | 'followup' | 'stop' | null>(null);
  const [error, setError] = useState('');
  const connected = isLinked(status);
  const now = useNow(Boolean(meeting?.recording));

  useEffect(() => {
    if (!connected) return;
    void macRequest('meeting.status', {}).then(reply => {
      if (reply.ok) setMeeting(reply.result);
    });
  }, [connected]);

  // meeting.state events reach the page through the status broadcast.
  useEffect(() => {
    if (status?.meeting) setMeeting(status.meeting);
  }, [status?.meeting]);

  if (!connected) {
    return (
      <NotConnected feature="Record Meet, Zoom and Teams calls, get briefs on who you’re meeting, and draft follow-ups." />
    );
  }

  const participants = meeting?.participants ?? [];

  const run = async (kind: 'brief' | 'followup' | 'stop', task: () => Promise<string | null>) => {
    setBusy(kind);
    setError('');
    try {
      const failure = await task();
      if (failure) setError(failure);
    } finally {
      setBusy(null);
    }
  };

  const briefMe = () =>
    run('brief', async () => {
      const reply = await macRequest('people.brief', { names: participants });
      if (reply.ok) setBrief(reply.result);
      return reply.ok ? null : reply.code === 'no_ai' ? 'Set up an AI model in Rattle for Mac first.' : reply.error;
    });

  const draftFollowUp = () =>
    run('followup', async () => {
      const reply = await macRequest('followup.draft', meeting?.id ? { meetingId: meeting.id } : {});
      if (!reply.ok) return reply.code === 'no_ai' ? 'Set up an AI model in Rattle for Mac first.' : reply.error;
      await chrome.tabs.create({
        url: buildGmailComposeUrl({ subject: reply.result.subject, body: reply.result.body }),
      });
      return null;
    });

  const stop = () =>
    run('stop', async () => {
      const reply = await sendMessage({ t: 'MEETING_STOP' });
      if (reply.ok) setMeeting(current => (current ? { ...current, recording: false } : current));
      return reply.ok ? null : reply.error;
    });

  return (
    <div className="r-mac">
      <Card className="r-mac__meeting" data-recording={Boolean(meeting?.recording)}>
        <div className="r-row">
          {meeting?.recording ? (
            <span aria-hidden="true" className="r-dot r-dot--record" />
          ) : (
            <Icon className="r-mac__meeting-icon" name="meeting" size={18} />
          )}
          <div className="r-row__copy" style={{ flex: 1 }}>
            <p className="r-row__title r-mac__meeting-title">
              <span>{meeting?.recording ? meeting.title || 'Recording a meeting' : 'No meeting recording'}</span>
              {meeting?.recording && meeting.startedAt ? (
                <span className="r-mac__time">{formatElapsed(now - meeting.startedAt)}</span>
              ) : null}
            </p>
            <p className="r-row__detail">
              {meeting?.recording
                ? `Recording in Rattle for Mac${participants.length ? ` · ${participants.length} on the call` : ''}`
                : 'Join a Meet, Zoom or Teams call and Rattle offers to record it.'}
            </p>
          </div>
          {meeting?.recording ? (
            <MonoButton disabled={busy !== null} onClick={() => void stop()} size="compact">
              <Icon name="stop" size={12} strokeWidth={2.25} />
              {busy === 'stop' ? 'Stopping…' : 'Stop'}
            </MonoButton>
          ) : null}
        </div>
      </Card>

      <section className="r-mac__section">
        <h2 className="r-section-label">Participants</h2>
        {participants.length ? (
          <ul className="r-mac__people">
            {participants.map(name => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        ) : (
          <p className="r-mac__muted">Names appear here once a call is up.</p>
        )}
      </section>

      <div className="r-mac__actions">
        <MonoButton disabled={busy !== null || !participants.length} onClick={() => void briefMe()}>
          <Icon name="users" size={15} />
          {busy === 'brief' ? 'Preparing brief…' : 'Brief me'}
        </MonoButton>
        <MonoButton disabled={busy !== null} onClick={() => void draftFollowUp()}>
          <Icon name="mail" size={15} />
          {busy === 'followup' ? 'Drafting…' : 'Draft follow-up email'}
        </MonoButton>
      </div>

      <div aria-live="polite">
        {error ? (
          <p className="r-mac__error">
            <Icon name="warn" size={14} strokeWidth={2} />
            {error}
          </p>
        ) : null}
        {brief ? (
          <section className="r-mac__section">
            {brief.brief ? (
              <Card className="r-mac__answer">
                <p>{brief.brief}</p>
              </Card>
            ) : null}
            {brief.people.map(person => (
              <article className="r-mac__person" key={person.name}>
                <h3>{person.name}</h3>
                {person.meetings.length ? (
                  <ul>
                    {person.meetings.map(item => (
                      <li key={item.id}>
                        <strong>{item.title}</strong> <span className="r-mac__muted">{item.date}</span>
                        {item.snippet ? <p>{item.snippet}</p> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="r-mac__muted">No past meetings.</p>
                )}
              </article>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
};

export { AskPanel, MeetingPanel };
