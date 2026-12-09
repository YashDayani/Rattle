import { sendMessage } from './messages.js';
import type { MacStatus } from './bridge-protocol.js';

/** Where Rattle for Mac is downloaded from. */
const MAC_DOWNLOAD_URL = 'https://github.com/YashDayani/Rattle/releases/latest';

const MAC_PROMO_STORAGE_KEY = 'rattle.macPromo';

interface MacPromoFlags {
  /** The extension has linked to the app at least once. The banner never shows again after that. */
  linkedOnce: boolean;
  /** The user closed the banner. */
  dismissed: boolean;
}

/**
 * - `install`: Chrome found no Rattle for Mac on this machine: offer the download.
 * - `connect`: the app is there (or we can't tell yet, before nativeMessaging is
 *   granted): offer to link. Linking is also how an unknown state gets resolved.
 * - `hidden`: linked now, linked once before, or closed.
 */
type MacPromoState = 'hidden' | 'install' | 'connect';

const macPromoState = (flags: MacPromoFlags | null, status: MacStatus | null): MacPromoState => {
  if (!flags || !status) return 'hidden';
  if (flags.linkedOnce || flags.dismissed || status.state === 'connected') return 'hidden';
  return status.hostMissing ? 'install' : 'connect';
};

type PromoArea = Pick<chrome.storage.StorageArea, 'get' | 'set'>;

const localArea = (): PromoArea | undefined => globalThis.chrome?.storage?.local;

const readMacPromo = async (area: PromoArea | undefined = localArea()): Promise<MacPromoFlags> => {
  const raw = area ? ((await area.get(MAC_PROMO_STORAGE_KEY))[MAC_PROMO_STORAGE_KEY] as Partial<MacPromoFlags>) : {};
  return { linkedOnce: raw?.linkedOnce === true, dismissed: raw?.dismissed === true };
};

const updateMacPromo = async (
  patch: Partial<MacPromoFlags>,
  area: PromoArea | undefined = localArea(),
): Promise<MacPromoFlags> => {
  const next = { ...(await readMacPromo(area)), ...patch };
  await area?.set({ [MAC_PROMO_STORAGE_KEY]: next });
  return next;
};

/**
 * Links Rattle for Mac from a click: asks for nativeMessaging (Chrome only shows
 * that prompt from a user gesture), turns the link on, and connects.
 */
const linkMacApp = async (): Promise<{ status?: MacStatus; error?: string }> => {
  const granted = await chrome.permissions.request({ permissions: ['nativeMessaging'] }).catch(() => false);
  if (!granted) return { error: 'Chrome needs permission to talk to Rattle for Mac. Click Link and choose Allow.' };
  await sendMessage({ t: 'SETTINGS_UPDATE', patch: { mac: { enabled: true } } });
  return { status: await sendMessage({ t: 'MAC_CONNECT' }) };
};

export { linkMacApp, MAC_DOWNLOAD_URL, MAC_PROMO_STORAGE_KEY, macPromoState, readMacPromo, updateMacPromo };
export type { MacPromoFlags, MacPromoState };
