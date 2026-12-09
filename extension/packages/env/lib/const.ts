export const IS_DEV = process.env['CLI_CEB_DEV'] === 'true';
export const IS_PROD = !IS_DEV;
export const IS_FIREFOX = process.env['CLI_CEB_FIREFOX'] === 'true';
/** A build for the Chrome Web Store: no manifest `key` (the store refuses it and assigns the id itself). */
export const IS_STORE = process.env['CLI_CEB_STORE'] === 'true';
export const IS_CI = process.env['CEB_CI'] === 'true';
