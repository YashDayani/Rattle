import {
  chordFromEvent,
  cloneDefaultBindings,
  MAX_BINDINGS_PER_ACTION,
  SHORTCUT_ACTION_LABELS,
  shortcutChips,
  validateShortcut,
} from '@extension/shared';
import { MonoButton } from '@extension/ui';
import { useEffect, useState } from 'react';
import type { ShortcutAction, ShortcutBindings } from '@extension/shared';

type ShortcutsEditorProps = {
  bindings: ShortcutBindings;
  chromeShortcut: string | null;
  onChange: (bindings: ShortcutBindings) => void;
  onOpenChromeShortcuts: () => void;
};

type RecordingTarget = { action: ShortcutAction; index: number };

const ROWS: { action: ShortcutAction; description: string }[] = [
  { action: 'pushToTalk', description: 'Hold to say something short' },
  { action: 'handsFree', description: 'Press once to start and again to stop' },
  { action: 'pasteLast', description: 'Paste the last thing you dictated' },
  { action: 'copyLast', description: 'Copy the last thing you dictated' },
  { action: 'cancel', description: 'Dismiss dictation while it is running' },
];

const isMac = (): boolean => /Mac/i.test(navigator.userAgent);

const PencilIcon = () => (
  <svg
    aria-hidden="true"
    fill="none"
    height="15"
    stroke="currentColor"
    strokeWidth="1.6"
    viewBox="0 0 24 24"
    width="15">
    <path d="M4 20h4L19 9l-4-4L4 16v4Z" strokeLinejoin="round" />
    <path d="m13.5 6.5 4 4" />
  </svg>
);

const TrashIcon = () => (
  <svg
    aria-hidden="true"
    fill="none"
    height="15"
    stroke="currentColor"
    strokeWidth="1.6"
    viewBox="0 0 24 24"
    width="15">
    <path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const Chips = ({ shortcut }: { shortcut: string }) => (
  <span className="rattle-shortcut__chips">
    {shortcutChips(shortcut, isMac()).map(chip => (
      <kbd className="rattle-kbd" key={chip}>
        {chip}
      </kbd>
    ))}
  </span>
);

/**
 * Per-action shortcut recorder. A pill goes into a listening state, the next
 * valid chord replaces it, and the result is saved immediately: there is no
 * separate confirm step, so the list always matches what the page will honour.
 */
const ShortcutsEditor = ({ bindings, chromeShortcut, onChange, onOpenChromeShortcuts }: ShortcutsEditorProps) => {
  const [recording, setRecording] = useState<RecordingTarget | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!recording) return;

    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      // Escape backs out of recording; only Cancel may itself be bound to it.
      if (event.code === 'Escape' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (recording.action !== 'cancel') {
          setRecording(null);
          setError('');
          return;
        }
      }

      const chord = chordFromEvent(event);
      if (!chord) return;

      const current = bindings[recording.action];
      const check = validateShortcut(recording.action, chord, bindings, current[recording.index]);

      if (!check.ok) {
        setError(check.reason);
        return;
      }

      const next = [...current];
      next[recording.index] = chord;
      onChange({ ...bindings, [recording.action]: next });
      setRecording(null);
      setError('');
    };

    window.addEventListener('keydown', onKeyDown, true);

    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [bindings, onChange, recording]);

  const startRecording = (action: ShortcutAction, index: number) => {
    setError('');
    setRecording({ action, index });
  };

  const remove = (action: ShortcutAction, index: number) => {
    setRecording(null);
    setError('');
    onChange({ ...bindings, [action]: bindings[action].filter((_, position) => position !== index) });
  };

  const isRecording = (action: ShortcutAction, index: number) =>
    recording?.action === action && recording.index === index;

  return (
    <section className="rattle-shortcuts">
      <div className="r-card">
        {ROWS.map(({ action, description }) => {
          const list = bindings[action];
          const slots = list.length === 0 ? [''] : list;

          return (
            <div className="r-row rattle-shortcut" key={action}>
              <div className="rattle-shortcut__label">
                <span className="r-row__title">{SHORTCUT_ACTION_LABELS[action]}</span>
                <span className="r-row__detail">{description}</span>
              </div>
              <div className="rattle-shortcut__slots">
                {action === 'handsFree' ? (
                  <div className="rattle-shortcut__slot rattle-shortcut__slot--fixed">
                    <span className="rattle-shortcut__hint">Chrome</span>
                    {chromeShortcut ? (
                      <Chips shortcut={chromeShortcut} />
                    ) : (
                      <span className="rattle-shortcut__hint">Not set</span>
                    )}
                    <MonoButton onClick={onOpenChromeShortcuts} size="compact" tone="quiet">
                      Change
                    </MonoButton>
                  </div>
                ) : null}

                {slots.map((shortcut, index) => (
                  <div className="rattle-shortcut__slot-row" key={`${shortcut || 'empty'}-${index}`}>
                    <div
                      className={`rattle-shortcut__slot${isRecording(action, index) ? 'rattle-shortcut__slot--recording' : ''}`}>
                      <button
                        aria-label={`${shortcut ? 'Change' : 'Add'} shortcut for ${SHORTCUT_ACTION_LABELS[action]}`}
                        className="rattle-shortcut__edit"
                        onBlur={() => isRecording(action, index) && setRecording(null)}
                        onClick={() => startRecording(action, index)}
                        type="button">
                        {isRecording(action, index) ? (
                          <span className="rattle-shortcut__hint">Press the new shortcut…</span>
                        ) : shortcut ? (
                          <Chips shortcut={shortcut} />
                        ) : (
                          <span className="rattle-shortcut__hint">Click to add a shortcut</span>
                        )}
                        <PencilIcon />
                      </button>
                      {shortcut ? (
                        <button
                          aria-label={`Remove shortcut for ${SHORTCUT_ACTION_LABELS[action]}`}
                          className="rattle-shortcut__icon"
                          onClick={() => remove(action, index)}
                          type="button">
                          <TrashIcon />
                        </button>
                      ) : null}
                    </div>
                    {index === slots.length - 1 && shortcut && list.length < MAX_BINDINGS_PER_ACTION ? (
                      <button
                        aria-label={`Add another shortcut for ${SHORTCUT_ACTION_LABELS[action]}`}
                        className="rattle-shortcut__add"
                        onClick={() => startRecording(action, list.length)}
                        type="button">
                        +
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <p aria-live="polite" className="rattle-options__status">
        {error ||
          'Page shortcuts work on sites where Rattle has website access. Chrome’s own shortcut works everywhere.'}
      </p>
      <div>
        <MonoButton
          onClick={() => {
            setRecording(null);
            setError('');
            onChange(cloneDefaultBindings());
          }}>
          Reset to defaults
        </MonoButton>
      </div>
    </section>
  );
};

export default ShortcutsEditor;
