import type { DefHandle, RunHandle } from '@proto.ui/core';
import { SHADCN_STYLE_SCOPE_04, type ShadcnStyleScopeValue04 } from './authoring';
import {
  SHADCN_STYLE_IDS,
  SHADCN_STYLE_SCOPE,
  normalizeShadcnStyle,
  type ShadcnStyleChoice,
  type ShadcnStyleId,
  type ShadcnStyleProps,
} from './context';

// Marker of the 0.4 authoring envelope for non-record Context values.
const CONTEXT_ENVELOPE = '__proto_ui_authoring_context_envelope__';

type ShadcnStylePropsDeclaration = {
  define(spec: {
    styleProfile: {
      type: 'enum';
      options: readonly string[];
      empty: 'fallback';
    };
  }): void;
  setDefaults(defaults: { styleProfile: ShadcnStyleChoice }): void;
};

function declareChoice<Props extends ShadcnStyleProps, Exposes = Record<string, unknown>>(
  def: DefHandle<Props, Exposes>
) {
  (def.props as ShadcnStylePropsDeclaration).define({
    styleProfile: {
      type: 'enum',
      options: [...SHADCN_STYLE_IDS, 'new-york', 'inherit'],
      empty: 'fallback',
    },
  });
  // Only a non-selecting sentinel may default: a concrete default would mask inheritance.
  (def.props as ShadcnStylePropsDeclaration).setDefaults({ styleProfile: 'inherit' });
}

/** Derives paint only. Does not own Base state or mutate host/editor instances. */
export function setupShadcnStyleSelection<
  Props extends ShadcnStyleProps,
  Exposes = Record<string, unknown>,
>(
  def: DefHandle<Props, Exposes>,
  compatibilityStyle: ShadcnStyleId,
  options: { supportedStyles?: readonly ShadcnStyleId[] } = {}
) {
  declareChoice(def);
  const selected = def.state.enum('shadcnStyleSelection', compatibilityStyle, {
    // Keep the public membership list out of each mutable State spec.
    options: [...SHADCN_STYLE_IDS],
  });
  const sync = (run: RunHandle<Props>) => {
    const explicit = normalizeShadcnStyle(run.props.getRaw().styleProfile);
    const inherited04 = (
      run.context.tryRead(SHADCN_STYLE_SCOPE_04 as never) as
        | { value?: ShadcnStyleScopeValue04 }
        | undefined
    )?.value;
    const inherited =
      inherited04 !== undefined
        ? inherited04 === 'inherit'
          ? null
          : inherited04
        : (run.context.tryRead(SHADCN_STYLE_SCOPE)?.style ?? null);
    const next = explicit ?? inherited ?? compatibilityStyle;
    if (options.supportedStyles !== undefined && !options.supportedStyles.includes(next)) {
      throw new Error(`[shadcn-style-scope] Unsupported style for this consumer: ${next}`);
    }
    selected.set(next, 'reason: shadcn style selection');
  };
  def.context.trySubscribe(SHADCN_STYLE_SCOPE, sync);
  def.context.trySubscribe(SHADCN_STYLE_SCOPE_04 as never, sync);
  def.props.watchRaw(['styleProfile'], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  // Existing lifecycle callbacks re-read at actual update boundaries. They do not
  // manufacture an invalidation for arbitrary ancestry-only reparent operations.
  def.lifecycle.onUpdated(sync);
  return selected;
}

/** Nested scope inherits strictly above itself; null preserves each leaf's baseline. */
export function setupShadcnStyleScope<
  Props extends ShadcnStyleProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>) {
  declareChoice(def);
  def.context.provide(SHADCN_STYLE_SCOPE, { style: null });
  def.context.provide(SHADCN_STYLE_SCOPE_04 as never, {
    [CONTEXT_ENVELOPE]: 1,
    value: 'inherit',
  });
  const sync = (run: RunHandle<Props>) => {
    const inherited04 = (
      run.context.tryReadAncestor(SHADCN_STYLE_SCOPE_04 as never) as
        | { value?: ShadcnStyleScopeValue04 }
        | undefined
    )?.value;
    const inherited =
      inherited04 !== undefined
        ? inherited04 === 'inherit'
          ? null
          : inherited04
        : (run.context.tryReadAncestor(SHADCN_STYLE_SCOPE)?.style ?? null);
    const next = normalizeShadcnStyle(run.props.getRaw().styleProfile) ?? inherited;
    const next04: ShadcnStyleScopeValue04 = next ?? 'inherit';
    const current03 = run.context.tryRead(SHADCN_STYLE_SCOPE)?.style ?? null;
    const current04 = (
      run.context.tryRead(SHADCN_STYLE_SCOPE_04 as never) as
        | { value?: ShadcnStyleScopeValue04 }
        | undefined
    )?.value;
    if (current03 !== next || current04 !== next04) {
      run.context.update(SHADCN_STYLE_SCOPE_04 as never, {
        [CONTEXT_ENVELOPE]: 1,
        value: next04,
      });
      run.context.update(SHADCN_STYLE_SCOPE, { style: next });
    }
  };
  // Self reads are required for equality above; ancestor reads are required for inheritance.
  def.context.trySubscribe(SHADCN_STYLE_SCOPE);
  def.context.trySubscribe(SHADCN_STYLE_SCOPE_04 as never);
  def.context.trySubscribeAncestor(SHADCN_STYLE_SCOPE, sync);
  def.context.trySubscribeAncestor(SHADCN_STYLE_SCOPE_04 as never, sync);
  def.props.watchRaw(['styleProfile'], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
}
