---
kind: decision
status: active
date: 2026-12-24
---

# GPUI comes from crates.io

**Decision:** Proto UI depends on the released crates `gpui` and `gpui_platform`, both at exactly `0.3.0`. This replaces the pin of 2026-10-06, a git revision of the Zed editor's repository (`62e5991dd0f0`).

## Scope & Limits

- Covers the support crate of the compiler, the generated consumers in its tests and the native workspace in `native/gpui`.
- Older records keep their revision and their results.

## Why

- **The same types.** Cargo treats a git revision and a release as two different crates. An app that runs `cargo add gpui` could not pass its `Window` to our support crate.
- **We can publish.** crates.io refuses a crate with a git dependency.
- **The source moved.** GPUI now has its own repository, [zed-industries/gpui](https://github.com/zed-industries/gpui). Release `0.3.0` is its commit `531fd5df2f7f`.
- **An exact version.** GPUI is before 1.0, and a release can break its API. We take each one on purpose, for both crates together.

## What it costs

GPUI supports only the latest stable Rust. `0.3.0` needs 1.100, for `str::trim_prefix`. Our packages state that in `rust-version`.

## Where it is stated

| Fact | Place | Readers |
| --- | --- | --- |
| GPUI release | `packages/compiler/support/gpui/Cargo.toml` | generated consumers, CI scripts |
| GPUI release for the Adapter | `native/gpui/Cargo.toml`, checked against the support crate | the native workspace |
| Rust release we build with | `rust-toolchain.toml` | rustup, workflows, generated consumers |
