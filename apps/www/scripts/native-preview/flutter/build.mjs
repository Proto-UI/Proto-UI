import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { root } from '../catalog.mjs';
import { buildPage, planTarget, printSummary, writeFiles } from '../generate.mjs';
import { nativeFonts } from '../styles.mjs';
import { printFlutterDemos } from './print.mjs';

const here = import.meta.dirname;
const out = resolve(here, '../../../public/native-preview/flutter');
const { plan, files, modules, inventory } = await planTarget('flutter', 'dart');
printSummary('flutter', inventory);

if (!process.env.FLUTTER_ROOT) throw new Error('Set FLUTTER_ROOT to the Flutter SDK directory.');
const sdk = resolve(process.env.FLUTTER_ROOT);
const cwd = mkdtempSync(join(tmpdir(), 'pui-flutter-web-'));
function flutter(...args) {
  execFileSync(join(sdk, 'bin/flutter'), ['--suppress-analytics', ...args], {
    cwd,
    stdio: 'inherit',
  });
}

try {
  mkdirSync(join(cwd, 'lib'));
  mkdirSync(join(cwd, 'web'));
  mkdirSync(join(cwd, 'shaders'));
  copyFileSync(join(here, 'pubspec.yaml'), join(cwd, 'pubspec.yaml'));
  copyFileSync(join(here, 'main.dart'), join(cwd, 'lib/main.dart'));
  copyFileSync(join(here, 'host.dart'), join(cwd, 'lib/host.dart'));
  copyFileSync(join(here, 'index.html'), join(cwd, 'web/index.html'));
  copyFileSync(join(here, 'flutter_bootstrap.js.in'), join(cwd, 'web/flutter_bootstrap.js'));
  const fonts = nativeFonts.map(({ family, files }) => {
    const assets = files.map(({ file, weight }) => {
      copyFileSync(file, join(cwd, basename(file)));
      return `        - asset: ${basename(file)}\n${weight ? `          weight: ${weight}\n` : ''}`;
    });
    return `    - family: ${family}\n      fonts:\n${assets.join('')}`;
  });
  // The engine downloads Roboto from another origin when no family has this name.
  fonts.push(fonts[0].replace(/family: .*/, 'family: Roboto'));
  appendFileSync(join(cwd, 'pubspec.yaml'), `  fonts:\n${fonts.join('')}`);
  writeFileSync(
    join(cwd, 'web/licenses.txt'),
    nativeFonts.map(({ family, license }) => `${family}\n${license}`).join('\n\n')
  );
  for (const file of [
    'proto_support.dart',
    'proto_async.dart',
    'proto_glass.dart',
    'proto_optics.dart',
    'proto_layout.dart',
    'proto_style.dart',
  ]) {
    copyFileSync(join(root, 'packages/compiler/support/flutter', file), join(cwd, 'lib', file));
  }
  for (const file of ['proto_glass.frag', 'proto_optics.glsl']) {
    copyFileSync(join(root, 'packages/compiler/support/flutter', file), join(cwd, 'shaders', file));
  }
  writeFiles(join(cwd, 'lib'), { ...files, 'demos.dart': printFlutterDemos(plan, modules) });
  flutter('pub', 'get', ...(process.env.PUI_FLUTTER_OFFLINE ? ['--offline'] : []));
  flutter('build', 'web', '--release', '--wasm', '--no-pub', '--no-web-resources-cdn');

  // The SDK also builds a JavaScript fallback. Only publish the Wasm entrypoint
  // and the two Skwasm variants the Flutter loader can select at startup.
  const dist = join(cwd, 'build/web');
  const selected = join(cwd, 'preview');
  for (const file of [
    'index.html',
    'flutter_bootstrap.js',
    'main.dart.wasm',
    'main.dart.mjs',
    'assets',
    'licenses.txt',
    'canvaskit/skwasm.js',
    'canvaskit/skwasm.wasm',
    'canvaskit/skwasm_heavy.js',
    'canvaskit/skwasm_heavy.wasm',
  ]) {
    const asset = join(dist, file);
    if (file.endsWith('.wasm') && !WebAssembly.validate(readFileSync(asset))) {
      throw new Error('Invalid Flutter WebAssembly module ' + file);
    }
    cpSync(asset, join(selected, file), { recursive: true });
  }
  await buildPage(selected, plan);
  writeFileSync(join(selected, 'demos.json'), JSON.stringify(inventory));
  rmSync(out, { recursive: true, force: true });
  cpSync(selected, out, { recursive: true });
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
