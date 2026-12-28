import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { nativeTargets, type NativeTarget } from './native-targets';

// Only static builds with a complete local engine expose a native choice.
const required: Record<NativeTarget, string[]> = {
  flutter: [
    'flutter_bootstrap.js',
    'main.dart.mjs',
    'main.dart.wasm',
    'canvaskit/skwasm.js',
    'canvaskit/skwasm.wasm',
    'canvaskit/skwasm_heavy.js',
    'canvaskit/skwasm_heavy.wasm',
    'assets/Roboto-Bold.ttf',
    'assets/shaders/proto_glass.frag',
  ],
  gpui: ['preview.js', 'preview_bg.wasm'],
};

export const builtTargets = nativeTargets.filter((target) =>
  ['index.html', ...required[target]].every((name) =>
    existsSync(resolve('public/native-preview', target, name))
  )
);
