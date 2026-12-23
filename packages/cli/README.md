# @proto.ui/cli

Proto UI command-line tool for workspace initialization, component facade generation, and style preset CSS output.

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

```bash
npm install @proto.ui/cli@0.4.0-alpha.0
```

## Usage

Run commands from an existing application project:

```bash
# Initialize ./proto-ui/ config and style presets
npx @proto.ui/cli init

# Add a component facade for a host (react, vue, vue2, wc)
npx @proto.ui/cli add react shadcn-button

# Generate style preset CSS (shadcn or brutalist)
npx @proto.ui/cli shadcn --styles-dir ./src/styles
npx @proto.ui/cli brutalist --styles-dir ./src/styles

# Scan custom prototype sources and emit finite CSS rules
npx @proto.ui/cli tokens --input ./proto-ui/prototypes --out ./src/styles/proto-ui-tokens.generated.css
```

## Generated facade emission contract

All TypeScript (`.ts`) and JavaScript (`.js`) source written by `proto-ui add` — per-host facades, their component exports and replaceable-default-part presets, and the root `index` entry — is constructed as TypeScript ASTs and printed through the canonical TypeScript printer under the draft 0.4 emission contract, [C-COMPILER-FOUNDATION-0001](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml), that also governs the 0.4 compiler's generated programs. Style preset CSS and generated style tokens are stylesheet output and are not source-emission targets of this contract.

The npm package name is unchanged: the legacy CLI remains installed as `@proto.ui/cli` (providing the `proto-ui` binary) and follows the release train's exact package version, with no additional package or dependency required. The TypeScript printer uses the CLI's existing `typescript` dependency.

Generated facades are generated source. Do not edit them by hand; regenerate them with `proto-ui add` when components or configuration change. Because their emission is governed by that contract, canonical printer formatting (such as string quoting, indentation, and statement layout produced by the TypeScript printer) can change across contract-governed releases even when the exported bindings and runtime behavior stay the same, so consumers should depend on the exported API rather than exact source formatting.

## Required package versions

`proto-ui add` installs official Adapter and Prototype packages matching the CLI's exact release version. Before installing or writing facades, it validates existing `@proto.ui/*` declarations (dependencies, devDependencies, peerDependencies, optionalDependencies) and fails without modifying the project on version mismatches or conflicting declarations. Use `--no-install` to generate facades before running your package manager.

## Authored hook state selectors

Static style-token collection inspects authored `definePrototype` / `defineAsHook` definitions without executing user code. It tracks declared state handles, local aliases, synchronous helper calls, and Node conditional exports to emit finite CSS selectors for lowered rules while conservatively leaving dynamic or unproved reads unresolved.

## Opt-in Shadow style companion

Pass `--shadow-out <file.js>` to `proto-ui shadcn`, `proto-ui brutalist`, or `proto-ui tokens` to emit a companion ESM module (`.js` + `.d.ts`) exporting `protoShadowStyleArtifact` for the Web Component Adapter's split Shadow DOM profile:

```bash
proto-ui shadcn --styles-dir ./src/styles \
  --shadow-out ./src/styles/proto-ui-shadow-style.generated.js
```

```js
import { protoShadowStyleArtifact } from './styles/proto-ui-shadow-style.generated.js';
```

Paths passed to `--shadow-out` are resolved relative to the current working directory. Regenerate document CSS and the shadow companion together whenever tokens change.

## Internal Structure

- `src/commands/` — CLI subcommands (`init`, `add`, `help`)
- `src/config/` — `proto-ui/config.json` loading and validation
- `src/generated/` — precomputed preset token manifests
- `src/registry/` — adapter and component registry definitions
- `src/services/` — package installation, facade codegen, and static CSS token lowering
- `src/utils/` — argument parsing and filesystem helpers

## License

MIT
