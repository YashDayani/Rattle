#!/usr/bin/env bash
# One-time setup so released builds keep their Microphone / Accessibility / Input Monitoring permissions across updates.
#
#   scripts/setup-app-signing.sh
#
# Why: macOS ties each permission to the app's code-signing identity. An ad-hoc signature is just a hash of the exact binary, so every
# new build looks like a different app and macOS asks again. Signing every release with the SAME certificate keeps the identity
# ("com.rattle.app signed by this certificate") constant.
#
# This exports the "Rattle Local Signing" identity from your login keychain (creating it first if needed) and stores it as the
# GitHub secrets the release workflow reads: MACOS_CERTIFICATE_P12, MACOS_CERTIFICATE_PASSWORD, MACOS_SIGN_IDENTITY.
# macOS will ask for your login password when the private key is exported.
#
# Keep using this same certificate forever: a different one is a different identity, and everyone is asked once more.
set -euo pipefail
REPO="YashDayani/Rattle"
NAME="Rattle Local Signing"
cd "$(dirname "$0")/.."

command -v gh >/dev/null 2>&1 || { echo "Install the GitHub CLI first:  brew install gh   then   gh auth login" >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Sign in to GitHub first:  gh auth login" >&2; exit 1; }

scripts/setup-signing.sh
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
pass="$(openssl rand -hex 16)"
KC="$HOME/Library/Keychains/login.keychain-db"
# `security export` can only export every identity in the keychain, so it goes to a private temp folder and only the Rattle
# certificate and its matching key are copied into the file that is uploaded. Nothing else ever leaves this machine.
security export -k "$KC" -t identities -f pkcs12 -P "$pass" -o "$tmp/all.p12" >/dev/null
[ -s "$tmp/all.p12" ] || { echo "Could not export the signing identity." >&2; exit 1; }
security find-certificate -c "$NAME" -p "$KC" > "$tmp/cert.pem"
[ "$(grep -c 'BEGIN CERTIFICATE' "$tmp/cert.pem")" = "1" ] || { echo "Expected exactly one certificate named '$NAME' in your login keychain." >&2; exit 1; }
want="$(openssl x509 -in "$tmp/cert.pem" -pubkey -noout)"
legacy=""; openssl pkcs12 -in "$tmp/all.p12" -passin "pass:$pass" -nodes -nocerts >/dev/null 2>&1 || legacy="-legacy"
openssl pkcs12 $legacy -in "$tmp/all.p12" -passin "pass:$pass" -nodes -nocerts 2>/dev/null \
  | awk -v d="$tmp" '/-----BEGIN/{n++; f=sprintf("%s/key%d.pem",d,n)} f{print > f} /-----END/{f=""}'
: > "$tmp/key.pem"
for k in "$tmp"/key[0-9]*.pem; do
  [ -e "$k" ] || continue
  if [ "$(openssl pkey -in "$k" -pubout 2>/dev/null)" = "$want" ]; then cat "$k" > "$tmp/key.pem"; break; fi
done
rm -f "$tmp"/key[0-9]*.pem "$tmp/all.p12"
[ -s "$tmp/key.pem" ] || { echo "Could not find the private key for '$NAME'." >&2; exit 1; }
openssl pkcs12 -export -inkey "$tmp/key.pem" -in "$tmp/cert.pem" -name "$NAME" \
  -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 -passout "pass:$pass" -out "$tmp/id.p12"
rm -f "$tmp/key.pem"
[ "$(openssl pkcs12 $legacy -in "$tmp/id.p12" -passin "pass:$pass" -nokeys 2>/dev/null | grep -c 'BEGIN CERTIFICATE')" = "1" ] \
  || { echo "The file to upload does not contain exactly one certificate; not uploading." >&2; exit 1; }

base64 < "$tmp/id.p12" | tr -d '\n' | gh secret set MACOS_CERTIFICATE_P12 --repo "$REPO"
printf '%s' "$pass" | gh secret set MACOS_CERTIFICATE_PASSWORD --repo "$REPO"
printf '%s' "$NAME" | gh secret set MACOS_SIGN_IDENTITY --repo "$REPO"

echo
echo "Done. Releases are now signed with '$NAME'."
echo "The first update from an older (ad-hoc) install asks for permissions one last time; updates after that keep them."
echo "Back up the certificate: Keychain Access → login → My Certificates → '$NAME' → Export."
