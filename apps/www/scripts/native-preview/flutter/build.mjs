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
import { liquidGlassComponents } from '../component.mjs';
import { THEME } from '../../../../../packages/prototypes/liquid-glass/src/theme.ts';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';

const here = import.meta.dirname;
const root = resolve(here, '../../../../..');
const out = resolve(here, '../../../public/native-preview/flutter');
const components = liquidGlassComponents();

if (!process.env.FLUTTER_ROOT) throw new Error('Set FLUTTER_ROOT to the Flutter SDK directory.');
const sdk = resolve(process.env.FLUTTER_ROOT);
const fonts = join(sdk, 'bin/cache/artifacts/material_fonts');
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
  copyFileSync(join(here, 'index.html'), join(cwd, 'web/index.html'));
  copyFileSync(join(here, 'flutter_bootstrap.js.in'), join(cwd, 'web/flutter_bootstrap.js'));
  copyFileSync(join(fonts, 'Roboto-Bold.ttf'), join(cwd, 'Roboto-Bold.ttf'));
  copyFileSync(join(fonts, 'Roboto_LICENSE.txt'), join(cwd, 'web/Roboto_LICENSE.txt'));
  for (const file of [
    'proto_support.dart',
    'proto_async.dart',
    'proto_glass.dart',
    'proto_optics.dart',
  ]) {
    copyFileSync(join(root, 'packages/compiler/support/flutter', file), join(cwd, 'lib', file));
  }
  for (const file of ['proto_glass.frag', 'proto_optics.glsl']) {
    copyFileSync(join(root, 'packages/compiler/support/flutter', file), join(cwd, 'shaders', file));
  }
  for (const [name, component] of Object.entries(components)) {
    const dart = emitFlutter(component, { support: 'proto_support.dart' });
    writeFileSync(join(cwd, `lib/liquid_glass_${name}.dart`), dart);
  }
  flutter('pub', 'get', ...(process.env.PUI_FLUTTER_OFFLINE ? ['--offline'] : []));
  const palette = JSON.stringify(
    [THEME.light, THEME.dark],
    [
      'secondary',
      'primary',
      'primary-strong',
      'primary-foreground',
      'strong-foreground',
      'secondary-foreground',
      'ring',
    ]
  );
  flutter(
    'build',
    'web',
    '--release',
    '--wasm',
    '--no-pub',
    '--no-web-resources-cdn',
    '--dart-define=PALETTE=' + palette
  );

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
    'Roboto_LICENSE.txt',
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
  writeFileSync(join(selected, 'components.json'), JSON.stringify(Object.keys(components)));
  rmSync(out, { recursive: true, force: true });
  cpSync(selected, out, { recursive: true });
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
