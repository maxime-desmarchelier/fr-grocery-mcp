# Releasing

Releases use [release-please](https://github.com/googleapis/release-please), Conventional Commits and SemVer. The
artifact is a **private** container image, `ghcr.io/maxime-desmarchelier/fr-grocery-mcp:X.Y.Z`. Nothing is published to
npm or to the MCP Registry any more: their last version is 0.1.1, and `"private": true` blocks `npm publish`.

## One-time setup

The `Release` workflow needs a `RELEASE_PLEASE_TOKEN` secret so that CI runs on release PRs: a fine-grained personal
access token restricted to this repository with **Contents: read and write** and **Pull requests: read and write**. The
image is pushed with the workflow's own token.

## Normal release flow

1. Merge work to `main` through normal PRs. Use `feat:` for a user-facing feature, `fix:` for a correction and `!` or
   `BREAKING CHANGE:` for an incompatible MCP contract change. Documentation, tests and chores do not create releases.
2. release-please opens or updates a release PR with the next version, `CHANGELOG.md`, `package.json`,
   `package-lock.json`, `.release-please-manifest.json` and `SERVER_VERSION`.
3. Merge the release PR. release-please creates `vX.Y.Z` and the GitHub Release; the same workflow runs all checks, then
   builds, smoke tests and pushes the image.

The workflow never runs the live tests or `doctor`: retailer availability must not block an unrelated release.

## SemVer policy

SemVer applies to the public MCP tools, their input/output schemas and the installation/runtime requirements:

- **PATCH**: parser and retailer corrections, bug fixes and compatible behavior corrections;
- **MINOR**: a retailer, tool or optional output field added compatibly;
- **MAJOR**: removing or renaming a tool or field, incompatible schema changes, or another incompatible public contract
  change. Before `1.0.0`, breaking changes bump MINOR and must be called out prominently in the notes;
- no release for documentation, tests, refactoring without user impact, CI or repository tooling alone.

`1.0.0` means that the tool schemas, cart behavior and installation are considered stable; it is not tied to a number of
supported retailers.

## Retrying a publication

Run the **Release** workflow manually with `tag` set to `vX.Y.Z`. The tag and all version files must match. Do not
move a release tag.

For a failed release-please run, fix the underlying issue and rerun the workflow without a tag. For an incorrect
release PR, close it and remove its `autorelease: pending` label before rerunning release-please.
