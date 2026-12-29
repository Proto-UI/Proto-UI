import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  isNativeComponent,
  nativeTargets,
  type NativeComponent,
  type NativeTarget,
} from './native-targets';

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

// Read the inventory once per build. An older engine without component
// routing would otherwise silently show Toggle on the Button page.
function inventory(target: NativeTarget): NativeComponent[] {
  const dir = resolve('public/native-preview', target);
  if (!['index.html', ...required[target]].every((name) => existsSync(resolve(dir, name))))
    return [];
  try {
    const names: unknown = JSON.parse(readFileSync(resolve(dir, 'components.json'), 'utf8'));
    return Array.isArray(names) ? names.filter(isNativeComponent) : [];
  } catch {
    return [];
  }
}

const built = { gpui: inventory('gpui'), flutter: inventory('flutter') };
export function builtTargetsFor(component: NativeComponent) {
  return nativeTargets.filter((target) => built[target].includes(component));
}
