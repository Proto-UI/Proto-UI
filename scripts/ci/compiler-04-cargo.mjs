// Builds the third-party Cargo dependencies of the generated GPUI consumers before the
// compiler tests run, so the hosted cache holds a complete set and never depends on a
// test result. Nothing compiled from this repository is kept: the consumers still build
// the support crate and their generated Rust themselves.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageName = 'proto-gpui-dependencies';
const [command, candidate, directory] = process.argv.slice(2);
const support = path.resolve(candidate, 'packages/compiler/support/gpui');
const supportManifest = readFileSync(path.join(support, 'Cargo.toml'), 'utf8');
const seedLock = path.resolve(candidate, 'native/gpui/Cargo.lock');
const toolchain = path.resolve(candidate, 'rust-toolchain.toml');

// Every input of these builds: this recipe, both manifests, the compilers, the system
// libraries they link and the Cargo profile.
function key() {
  const version = (program, ...args) =>
    execFileSync(program, args, { cwd: candidate, encoding: 'utf8' });
  const profile = Object.entries(process.env)
    .filter(([name]) =>
      /^(?:CARGO_PROFILE_|CARGO_ENCODED_RUSTFLAGS$|RUSTFLAGS$|ImageOS$)/.test(name)
    )
    .sort();
  const hash = createHash('sha256');
  for (const input of [
    readFileSync(fileURLToPath(import.meta.url)),
    supportManifest,
    readFileSync(seedLock),
    version('rustc', '--version', '--verbose'),
    version('cc', '--version'),
    version('dpkg-query', '--show', 'libc6-dev', 'libssl-dev'),
    JSON.stringify([process.env.CARGO_TARGET_DIR, profile]),
  ])
    hash.update(createHash('sha256').update(input).digest());
  return `compiler-04-cargo-${hash.digest('hex')}`;
}

function build() {
  const gpui = /^gpui = \{ version = "(=[^"]+)"/m.exec(supportManifest);
  assert.ok(gpui, 'The support crate must pin a GPUI release');
  mkdirSync(path.join(directory, 'src'), { recursive: true });
  mkdirSync(path.join(directory, 'tests'));
  // The dependency tables of the consumers: GPUI alone for the library, with
  // `test-support` for its tests.
  writeFileSync(
    path.join(directory, 'Cargo.toml'),
    `[package]
name = "${packageName}"
version = "0.1.0"
edition = "2021"
publish = false

[workspace]
resolver = "2"

[workspace.dependencies]
gpui = { version = "${gpui[1]}", default-features = false }

[dependencies]
gpui.workspace = true
proto-ui-gpui-support = { path = ${JSON.stringify(support)} }

[dev-dependencies]
gpui = { workspace = true, features = ["test-support"] }
serde_json = "1"
`
  );
  writeFileSync(path.join(directory, 'src/lib.rs'), '');
  writeFileSync(path.join(directory, 'tests/native.rs'), '');
  copyFileSync(seedLock, path.join(directory, 'Cargo.lock'));
  copyFileSync(toolchain, path.join(directory, 'rust-toolchain.toml'));
  for (const args of [
    ['test', '--no-run'],
    ['build', '--lib'],
    ['clean', '--package', packageName, '--package', 'proto-ui-gpui-support'],
  ])
    execFileSync('cargo', args, { cwd: directory, stdio: 'inherit' });
}

if (command === 'key') console.log(key());
else if (command === 'build') build();
else throw new Error(`Unknown command: ${command}`);
