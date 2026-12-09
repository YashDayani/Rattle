import { Icon } from './Icon.js';
import { MAC_DOWNLOAD_URL } from '@extension/shared';
import type { MacPromoState } from '@extension/shared';

type MacPromoBannerProps = {
  state: Exclude<MacPromoState, 'hidden'>;
  onConnect: () => void;
  onDismiss: () => void;
  busy?: boolean;
  message?: string;
  /** The narrow side panel: the button wraps under the text. */
  compact?: boolean;
};

/**
 * A slim strip pointing to Rattle for Mac: download it when Chrome can't find it,
 * link it when it is there. Drawn like the Mac app's banner (warm paper, soft
 * peach and sky glow, serif headline, ink button) so both sides promote each other the same way.
 */
const MacPromoBanner = ({
  state,
  onConnect,
  onDismiss,
  busy = false,
  message,
  compact = false,
}: MacPromoBannerProps) => {
  const install = state === 'install';
  return (
    <section aria-label="Rattle for Mac" className={compact ? 'r-promo r-promo--compact' : 'r-promo'}>
      <div aria-hidden="true" className="r-promo__glow" />
      <div className="r-promo__text">
        <h2 className="r-promo__title">
          {install ? (
            <>
              Rattle, <em>on your Mac</em>
            </>
          ) : (
            <>
              Link <em>Rattle for Mac</em>
            </>
          )}
        </h2>
        <p className="r-promo__body">
          {message ||
            (install
              ? 'Dictate into any app, record meetings, and share history with Chrome.'
              : 'Link it once to share history, Styles and meetings.')}
        </p>
      </div>
      {install ? (
        <a className="r-promo__button" href={MAC_DOWNLOAD_URL} rel="noreferrer" target="_blank">
          Download for Mac
        </a>
      ) : (
        <button className="r-promo__button" disabled={busy} onClick={onConnect} type="button">
          {busy ? 'Linking…' : 'Link'}
        </button>
      )}
      <button aria-label="Hide this" className="r-promo__close" onClick={onDismiss} title="Hide this" type="button">
        <Icon name="x" size={13} />
      </button>
    </section>
  );
};

export { MacPromoBanner };
