// Install wasm32-unknown-unknown for the repository Rust toolchain and matching wasm-bindgen-cli.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { liquidGlassComponents } from '../component.mjs';
import { writeNotices } from './notices.mjs';

const here = import.meta.dirname;
const www = resolve(here, '../../..');
const root = resolve(www, '../..');
const target = resolve(
  process.env.CARGO_TARGET_DIR ?? join(www, 'node_modules/.cache/gpui-preview')
);
const out = join(www, 'public/native-preview/gpui');
const components = liquidGlassComponents();
const cwd = mkdtempSync(join(tmpdir(), 'proto-ui-gpui-'));
try {
  // Start from the repo's dependency versions. Cargo updates only this private workspace's lock.
  copyFileSync(join(root, 'rust-toolchain.toml'), join(cwd, 'rust-toolchain.toml'));
  copyFileSync(join(root, 'native/gpui/Cargo.lock'), join(cwd, 'Cargo.lock'));
  copyFileSync(join(here, 'Cargo.toml'), join(cwd, 'Cargo.toml'));
  const support = join(root, 'packages/compiler/support/gpui');
  cpSync(join(support, 'src'), join(cwd, 'support/src'), { recursive: true });
  copyFileSync(join(support, 'Cargo.toml'), join(cwd, 'support/Cargo.toml'));
  mkdirSync(join(cwd, 'src'));
  copyFileSync(join(here, 'lib.rs'), join(cwd, 'src/lib.rs'));
  copyFileSync(
    join(www, 'src/styles/assets/font/geist/Geist-Variable.ttf'),
    join(cwd, 'src/Geist.ttf')
  );
  for (const [name, component] of Object.entries(components)) {
    const source = emitGpui(component, {
      onWarning: ({ message }) => console.warn(`${name}: ${message}`),
    });
    writeFileSync(join(cwd, 'src', `${name}.rs`), source);
  }

  const triple = 'wasm32-unknown-unknown';
  const release = process.argv.includes('--debug') ? [] : ['--release'];
  const run = (bin, args) => execFileSync(bin, args, { cwd, stdio: 'inherit' });
  run('cargo', ['build', '--target', triple, '--target-dir', target, ...release]);
  const wasm = join(
    target,
    triple,
    release.length ? 'release' : 'debug',
    'proto_ui_gpui_preview.wasm'
  );
  const dist = join(cwd, 'dist');
  run('wasm-bindgen', [
    wasm,
    '--target',
    'web',
    '--out-dir',
    dist,
    '--out-name',
    'preview',
    '--no-typescript',
  ]);
  const module = await WebAssembly.compile(readFileSync(join(dist, 'preview_bg.wasm')));
  if (
    !WebAssembly.Module.exports(module).some(
      (entry) => entry.kind === 'function' && entry.name === 'start'
    )
  )
    throw new Error('Invalid GPUI WebAssembly');
  copyFileSync(join(here, 'index.html'), join(dist, 'index.html'));
  writeNotices(cwd, triple, root, dist);
  writeFileSync(join(dist, 'components.json'), JSON.stringify(Object.keys(components)));
  rmSync(out, { recursive: true, force: true });
  cpSync(dist, out, { recursive: true });
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
