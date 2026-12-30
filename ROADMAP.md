# Roadmap

Versions and scope follow the PRD milestones.

## 0.2.0-rc.1 (M0) - current

Core contract, Node.js adapter, CLI, report v2, DSH plugin, fixture corpus, pack and DSH smoke.

## 0.2.0 (M1)

Property-based tests, expanded redaction coverage, background job tests, English locale, config documentation, reason-code handbook, documentation site, release automation.

## 0.3.0 (M2)

JUnit XML parsing and pytest, Vitest, Jest, and Go adapters; dependency policies; test-infrastructure diff handling; `--also-run` pass-to-pass context; adapter documentation and template.

## 0.4.0 (M3)

Market metadata (`icon.svg`, `index.json`, `plugins.txt`), Simplified Chinese docs, release notes.

## 0.5.0 (M4)

`stark-proof mutate` for test-strength auditing. Mutations never change the P0 verdict; weak tests are reported separately.

## 1.0.0 (M5)

Schema freeze, MCP stdio server (`stark-proof mcp --allow-unattended`), hook examples, DSH Go presentation meta, SARIF export.

Items that need external accounts or maintainers (npm publishing, marketplace listing, branch protection) are tracked separately and cannot be completed from this repository alone.
