# Start here

Rattle is a Mac dictation and meeting-notes app. This folder (`brain/`) is its notebook: short notes
that explain how it is built and the rules for changing it, so nobody has to rediscover them.

- **The Mac app** lives at the top of the repository (`Sources/Rattle`). See [[ref-architecture-monorepo]].
- **The Chrome extension** lives in `extension/`. It talks to the app through a "bridge": [[ref-bridge-native-messaging]].
- **Extension ids** (which copy of the extension the app trusts): [[fact-extension-ids]].
- **Shipping**: how CI checks things and how releases go out: [[ref-ci-cd-releases]].
- **Safety rules** for keys, tokens and workflows: [[rule-security]].

Notes in `rules/` are must-follow. Notes in `refs/` explain how things work. Notes in `knowledge/`
are lessons learned. The `map-*.md` files list everything and are generated automatically.
