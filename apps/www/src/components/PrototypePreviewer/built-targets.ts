import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { nativeNames, type NativeState, type NativeTarget } from './native-targets';

// Only a complete engine is a choice.
const required: Record<NativeTarget, string[]> = {
  flutter: [
    'flutter_bootstrap.js',
    'main.dart.mjs',
    'main.dart.wasm',
    'canvaskit/skwasm.js',
    'canvaskit/skwasm.wasm',
    'canvaskit/skwasm_heavy.js',
    'canvaskit/skwasm_heavy.wasm',
    'assets/Geist-Variable.ttf',
    'assets/shaders/proto_glass.frag',
  ],
  gpui: ['preview.js', 'preview_bg.wasm'],
};

/** Which demos an engine has, read once for each build of the site. */
function inventory(target: NativeTarget): Record<string, NativeState> | undefined {
  const dir = resolve('public/native-preview', target);
  const files = ['index.html', 'host.js', 'demos.json', ...required[target]];
  if (!files.every((name) => existsSync(resolve(dir, name)))) return undefined;
  return JSON.parse(readFileSync(resolve(dir, 'demos.json'), 'utf8'));
}

const built = { flutter: inventory('flutter'), gpui: inventory('gpui') };

/** What each engine of this build can show of a demo. */
export function nativeTargetsFor(demoId: string): Record<NativeTarget, NativeState> {
  const state = (target: NativeTarget) => {
    const demos = built[target];
    if (!demos) return `This build of the site has no ${nativeNames[target]} engine.`;
    return demos[demoId] ?? `The ${nativeNames[target]} engine was built without this demo.`;
  };
  return { flutter: state('flutter'), gpui: state('gpui') };
}
