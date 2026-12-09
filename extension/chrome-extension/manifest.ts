import { readFileSync } from 'node:fs';
import type { ManifestType } from '@extension/shared';

const packageJson = JSON.parse(readFileSync('./package.json', 'utf8'));

/**
 * @prop default_locale
 * if you want to support multiple languages, you can use the following reference
 * https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Internationalization
 *
 * @prop browser_specific_settings
 * Must be unique to your extension to upload to addons.mozilla.org
 * (you can delete if you only want a chrome extension)
 *
 * Content and content-UI scripts are registered at runtime after the user
 * grants optional website access. This keeps broad site access out of the
 * install prompt alongside microphone access.
 */
const manifest = {
  manifest_version: 3,
  default_locale: 'en',
  name: '__MSG_extensionName__',
  browser_specific_settings: {
    gecko: {
      id: 'example@example.com',
      strict_min_version: '109.0',
    },
  },
  version: packageJson.version,
  // Pins local (unpacked) builds to the id njfgkfbjjmofmcajbdkmkogdlanjjepo. The
  // Chrome Web Store build (pnpm zip:store) drops this key and runs as
  // macfbandfffgldjgfibcbnlpinagjggc. Rattle for Mac allows both ids in its
  // native-messaging host manifest (allowed_origins). This is a public key.
  key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvgfmBjeSf+I+4oqlfKdxd5uNSF29xCXMxK0RHrxCS8Oh5sIUOgd1DfdS2U7dMeBKLPPeXFmP5qiZUQyRiqep2mMz6DKi6DAyqaVyjRE27l/a2+TN84JRzgnTSYpziirx6ZAMCp71coGA0N8/4KBb4zT7et49KawsGh8DaPPBy+sA//4aM7Z3W0FHMQZ+MtxuuOTdRIMKeckM2wfy119C42UB240jma0YuhLYA2V0mMSHQ0g0DBh6qkLz2GHd3hI8Wzk9pb1qKEJ6QAjR6zhtDK9fXbx5KxDtThXNBysJMr9qvDMhKnFlG5VSv4H/KDIH9l4hRqszqKoUkSfa37q8qwIDAQAB',
  description: '__MSG_extensionDescription__',
  host_permissions: ['https://api.groq.com/*'],
  optional_host_permissions: ['http://*/*', 'https://*/*'],
  // activeTab rather than tabs, which would add a "Read your browsing history"
  // install warning. Dictation only needs the current tab's URL, and Chrome
  // exposes it after the shortcut or the popup, and on sites with website access.
  // favicon: the site's icon from Chrome's cache, for the app's Flow Bar (no install warning).
  permissions: ['storage', 'offscreen', 'scripting', 'activeTab', 'sidePanel', 'contextMenus', 'favicon'],
  // Requested from Settings when the user connects Rattle for Mac, so the
  // install prompt carries no "communicate with native applications" warning.
  optional_permissions: ['nativeMessaging'],
  options_page: 'options/index.html',
  background: {
    service_worker: 'background.js',
    type: 'module',
  },
  action: {
    default_popup: 'popup/index.html',
    default_icon: {
      '16': 'icon-16.png',
      '32': 'icon-32.png',
    },
  },
  icons: {
    '16': 'icon-16.png',
    '32': 'icon-32.png',
    '48': 'icon-48.png',
    '128': 'icon-128.png',
  },
  commands: {
    'toggle-dictation': {
      suggested_key: { default: 'Ctrl+Shift+U', mac: 'Command+Shift+U' },
      description: 'Start or stop dictation',
    },
  },
  // Host pages only fetch the Figtree brand font (see ensureBrandFont). Content scripts
  // arrive through chrome.scripting, which needs no web access, so nothing else
  // is exposed for sites to probe. Dev HMR loaders are added in make-manifest-plugin.
  web_accessible_resources: [
    {
      resources: ['fonts/figtree-wght.ttf'],
      matches: ['*://*/*'],
    },
  ],
  side_panel: {
    default_path: 'side-panel/index.html',
  },
} satisfies ManifestType;

export default manifest;
