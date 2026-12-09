import { linkChip } from '@extension/shared';
import type { MacStatus } from '@extension/shared';

type LinkStatusChipProps = {
  status: MacStatus | null;
  onClick?: () => void;
};

const openMacSettings = () => void chrome.tabs.create({ url: chrome.runtime.getURL('options/index.html#mac') });

/**
 * "● Linked to Mac", "Connecting…" or "Not linked", live from the bridge; the
 * app version is in the tooltip. Opens the Rattle for Mac settings.
 */
export const LinkStatusChip = ({ status, onClick = openMacSettings }: LinkStatusChipProps) => {
  const chip = linkChip(status);
  return (
    <button
      aria-label={`${chip.label}. ${chip.detail} Open Rattle for Mac settings.`}
      className="r-link-chip"
      data-tone={chip.tone}
      onClick={onClick}
      title={chip.detail}
      type="button">
      <span aria-hidden="true" className={`r-dot r-dot--${chip.tone}`} />
      <span aria-live="polite">{chip.label}</span>
    </button>
  );
};
