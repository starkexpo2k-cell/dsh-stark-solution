# Roadmap

Versions and scope follow the PRD milestones. All code, tests, fixtures, workflows, and documentation work that can be done from this repository is implemented for 1.0.0.

## 1.0.0 (M0-M5) - current

- M0: TypeScript ESM core, overlay and hashes, verdict module, report v2 and frozen schema, file output, node:test adapter v2, test-ID selection, blocked/error codes, Node floor, exit codes, worktree cleanup, package root export `./lib/index.js`, demo, 28-fixture corpus F01-F28, full CI matrix.
- M1: property tests, redaction coverage, background jobs, runtime locale loading, CLI config, reason-code handbook, VitePress docs site, Pages workflow, release automation, threat model, troubleshooting, compatibility matrix.
- M2: separate `pytest-junit-v1`, `vitest-json-v1`, `jest-json-v1`, `go-test-json-v1` adapters, exit code 5 and collection errors, dependency policies, infrastructure diff check, `--also-run`, 18-fixture corpus per adapter, adapter template and `new-adapter` script.
- M3: format-1 market index validated with `parseMarketIndex`, runtime locale meta, icon, Chinese docs, release notes configuration.
- M4: hunk-revert and language operator mutants, PRD mutation status vocabulary, Stryker setup and mutation threshold, coverage thresholds, 100% branch gate on verdict.
- M5: schema freeze hash, MCP server, hook scripts and recipes, DSH-Go tool card, SARIF export, repository lock, widened selection provenance, no-network invariant test.

## 0.5.0 (M4) - released

`stark-proof mutate` for test-strength auditing. Mutations never change the P0 verdict; weak tests are reported separately.

## 0.4.0 (M3) - released

Market metadata (`icon.svg`, `index.json`, `plugins.txt`), Simplified Chinese docs, release notes.

## 0.3.0 (M2) - released

JUnit XML parsing and built-in profiles, `{REPORT_FILE}` substitution, custom profile guides, infrastructure config diff detection, `--also-run`.

## 0.2.0 (M1) - released

Property-based tests, redaction coverage, background jobs, English locale, configuration guide, reason-code handbook, docs checks, release automation.

## 0.2.0-rc.1 (M0) - released

Core contract, Node.js adapter, CLI, report v2, DSH plugin, fixture corpus, pack and DSH smoke.

## Pending external actions

These need accounts, repository settings, or maintainers outside this repository and cannot be completed by code changes:

- Publish the package to npm and enable a tag release so provenance, SBOM, and checksums exist on a real release.
- Confirm the deployed GitHub Pages site after the next `main` push that changes `docs/`, `schema/`, or `market/`; Pages is enabled and configured for the workflow.
- Enable private vulnerability reporting, add a second maintainer or organization, and enable the merge queue after moving to an organization. The branch rulesets that require the CI and DSH checks are active.
- Listing in `awesome-dsh-plugin` and the DSH-Go market, and the DSH-Go checklist review.
- Verify live Scorecard score >= 8 and the >= 5 good-first issues after those are created on GitHub.
