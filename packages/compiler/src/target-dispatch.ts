/** Compiler-owned target emission dispatch and generic target error descriptors. */
import type { ComponentIR, ProtoTarget } from './ir.ts';
import type { ExternBindingDocument } from './targets/extern-bindings.ts';

/** Per-target inputs needed to print one checked component. */
export interface TargetEmitOptions {
  /** Validated per-target extern binding tables. */
  readonly bindings: ExternBindingDocument;
  /** Minimum React release floor, forwarded only to the React target when present. */
  readonly minimumReact?: string | undefined;
  /** Trusted host type mode, forwarded only to TypeScript targets. */
  readonly trustedHostTypes: boolean;
}

/** Public diagnostic fields describing an unexpected target emission failure. */
export interface TargetErrorDescriptor {
  readonly code: string;
  readonly category: string;
  readonly message: string;
}

interface TargetEmitBinding {
  readonly emit: (component: ComponentIR, options: TargetEmitOptions) => Promise<string>;
  /** Descriptor for an external generator executable missing at launch (`ENOENT`). */
  readonly missingGenerator?: TargetErrorDescriptor;
}

// Static imports cannot be used here: per-target lazy-load timing is a preserved contract.
// Loading this module (or the app compile path) must load zero target printers, and emitting
// one target must load only that target's printer. The runtime-selected key indexes this
// single target binding table rather than component or prototype names.
const TARGET_EMIT_BINDINGS: Readonly<Record<ProtoTarget, TargetEmitBinding>> = Object.freeze({
  react: {
    emit: async (component, { bindings, minimumReact, trustedHostTypes }) =>
      (await import('./targets/react.ts')).emitReact(component, {
        bindings: bindings.react,
        trustedHostTypes,
        ...(minimumReact === undefined ? {} : { minimumReact }),
      }),
  },
  gpui: {
    emit: async (component, { bindings }) =>
      (await import('./targets/gpui.ts')).emitGpui(component, {
        bindings: bindings.gpui,
      }),
    missingGenerator: Object.freeze({
      code: 'generator',
      category: 'host-unavailable',
      message:
        'The gpui target runs the Rust generator. Install Cargo or set PROTO_UI_GPUI_GENERATOR to a built generator.',
    }),
  },
  vue2: {
    emit: async (component, { bindings, trustedHostTypes }) =>
      (await import('./targets/vue2.ts')).emitVue2(component, {
        bindings: bindings.vue2,
        trustedHostTypes,
      }),
  },
  vue3: {
    emit: async (component, { bindings, trustedHostTypes }) =>
      (await import('./targets/vue3.ts')).emitVue3(component, {
        bindings: bindings.vue3,
        trustedHostTypes,
      }),
  },
  'web-components': {
    emit: async (component, { bindings, trustedHostTypes }) =>
      (await import('./targets/web-components.ts')).emitWebComponents(component, {
        bindings: bindings['web-components'],
        trustedHostTypes,
      }),
  },
  flutter: {
    emit: async (component, { bindings }) =>
      (await import('./targets/flutter.ts')).emitFlutter(component, {
        bindings: bindings.flutter,
      }),
  },
});

/** Emit one checked component for `target`. Target modules load lazily on first emission. */
export function emitTargetComponent(
  target: ProtoTarget,
  component: ComponentIR,
  options: TargetEmitOptions
): Promise<string> {
  return TARGET_EMIT_BINDINGS[target].emit(component, options);
}

/** Describe an unexpected error thrown while emitting `target` (non-IR-diagnostic failures). */
export function targetErrorDescriptor(target: ProtoTarget, error: unknown): TargetErrorDescriptor {
  const missingGenerator = TARGET_EMIT_BINDINGS[target].missingGenerator;
  const enoent =
    typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
  if (missingGenerator && enoent) {
    return { ...missingGenerator };
  }
  return {
    code: 'internal',
    category: 'internal',
    message: error instanceof Error ? error.message : String(error),
  };
}
