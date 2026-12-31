// Install wasm32-unknown-unknown for the repository Rust toolchain and matching wasm-bindgen-cli.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { root } from '../catalog.mjs';
import { buildPage, planTarget, printSummary, writeFiles } from '../generate.mjs';
import { nativeFonts } from '../styles.mjs';
import { writeNotices } from './notices.mjs';
import { printGpuiDemos } from './print.mjs';

const here = import.meta.dirname;
const www = resolve(here, '../../..');
const target = resolve(
  process.env.CARGO_TARGET_DIR ?? join(www, 'node_modules/.cache/gpui-preview')
);
const out = join(www, 'public/native-preview/gpui');
const { plan, files, modules, inventory } = await planTarget('gpui', 'rs');
printSummary('gpui', inventory);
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
  for (const file of ['lib.rs', 'host.rs']) copyFileSync(join(here, file), join(cwd, 'src', file));
  const fonts = [
    ...readdirSync(join(here, 'fonts')).map((name) => join(here, 'fonts', name)),
    ...nativeFonts.flatMap(({ files }) =>
      files.flatMap(({ file, weight }) => (weight ? file : []))
    ),
  ];
  for (const file of fonts) copyFileSync(file, join(cwd, 'src', basename(file)));
  writeFileSync(
    join(cwd, 'src/fonts.rs'),
    `pub const FONTS: &[&[u8]] = &[${fonts.map((file) => `include_bytes!("${basename(file)}")`).join(', ')}];\n`
  );
  writeFiles(join(cwd, 'src/parts'), {
    ...files,
    // The shared modules name each other and the parts name them, all as `super::`.
    'mod.rs': Object.keys(files)
      .map((file) => `pub mod ${file.slice(0, -'.rs'.length)};\n`)
      .join(''),
  });
  writeFileSync(join(cwd, 'src/demos.rs'), printGpuiDemos(plan, modules));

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
  await buildPage(dist, plan);
  writeFileSync(join(dist, 'demos.json'), JSON.stringify(inventory));
  rmSync(out, { recursive: true, force: true });
  cpSync(dist, out, { recursive: true });
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
