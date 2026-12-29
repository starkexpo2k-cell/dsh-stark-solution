# Stark Solution

Stark Solution is a local-first verification plugin for DeepSeek Harness. Its first capability, **StarkProof**, checks whether a selected regression test fails on a base revision and passes on a candidate revision.

The project is being built in milestones. The core is designed to use Node.js and Git only; DSH is an optional host integration. No model API, hosted service, or runtime dependency is required.

## Development

Requirements: Node.js 22 or newer and Git.

```sh
npm test
```

See [docs/development.md](docs/development.md) for the architecture and implementation plan. The project keeps its original Apache-2.0 license.