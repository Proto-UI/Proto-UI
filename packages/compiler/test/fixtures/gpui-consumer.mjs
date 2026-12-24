// The Cargo package around generated GPUI sources. The GPUI release comes from the manifest
// of the support crate and the Rust release from rust-toolchain.toml, so neither is stated here.
import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('../../../../', import.meta.url));
export const gpuiSupport = path.join(repository, 'packages/compiler/support/gpui');
const supportManifest = readFileSync(path.join(gpuiSupport, 'Cargo.toml'), 'utf8');
const field = (pattern) => {
  const value = pattern.exec(supportManifest)?.[1];
  assert.ok(value, `The GPUI support manifest must match ${pattern}`);
  return value;
};

export const gpuiVersion = field(/^gpui = \{ version = "=([^"]+)"/m);
export const rustVersion = field(/^rust-version = "([^"]+)"/m);

/**
 * Writes the manifest, the locked dependencies and the toolchain file of a consumer.
 * Cargo and rustup find all three from the working directory.
 */
export function writeGpuiPackage(directory, { name, lib, devDependencies = '' }) {
  writeFileSync(
    path.join(directory, 'Cargo.toml'),
    `[package]
name = "${name}"
version = "0.1.0"
edition = "2021"
rust-version = "${rustVersion}"
publish = false

[lib]
name = "${lib}"

[workspace]

[dependencies]
gpui = { version = "=${gpuiVersion}", default-features = false }
proto-ui-gpui-support = { path = ${JSON.stringify(gpuiSupport)} }

[dev-dependencies]
gpui = { version = "=${gpuiVersion}", default-features = false, features = ["test-support"] }
${devDependencies}`,
    { flag: 'wx' }
  );
  copyFileSync(path.join(repository, 'native/gpui/Cargo.lock'), path.join(directory, 'Cargo.lock'));
  copyFileSync(
    path.join(repository, 'rust-toolchain.toml'),
    path.join(directory, 'rust-toolchain.toml')
  );
}
