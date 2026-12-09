/**
 * Guards the Chrome Web Store upload (run by `pnpm zip:store` and CI):
 * the store build must not carry a manifest `key`, dev-only HMR scripts, or any
 * .env/private key file, and its version must match package.json.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIST = join(process.cwd(), 'dist');
const manifest = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));
const problems = [];

if ('key' in manifest) problems.push('manifest.json still has a "key"; build with CLI_CEB_STORE=true.');
if (manifest.version !== pkg.version) problems.push(`manifest version ${manifest.version} != package.json ${pkg.version}.`);
if ((manifest.content_scripts ?? []).some(s => (s.js ?? []).includes('refresh.js'))) problems.push('dev HMR refresh script is in the manifest.');

const walk = dir =>
  readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
for (const file of walk(DIST)) {
  if (/(^|\/)\.env(\.|$)|\.(pem|key|p12|crx)$/i.test(file)) problems.push(`secret-looking file in dist: ${file}`);
  if (/\.(js|json|html)$/.test(file)) {
    const text = readFileSync(file, 'utf8');
    if (/gsk_[A-Za-z0-9]{40,}/.test(text)) problems.push(`Groq-key-shaped string in ${file}`);
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) problems.push(`private key in ${file}`);
  }
}

if (problems.length) {
  console.error(`Store build check failed:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Store build OK: version ${manifest.version}, no key, nothing secret-looking in dist/.`);
