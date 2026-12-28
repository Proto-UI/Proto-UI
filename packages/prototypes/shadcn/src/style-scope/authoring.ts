import {
  createContextKey,
  tw,
  type Definition,
  type DerivedHandle,
} from '@proto.ui/core/authoring';
import { type ShadcnStyleId } from './ids';

export type ShadcnStyleScopeValue04 = ShadcnStyleId | 'inherit';

/** Portable 0.4 style-scope context key; 'inherit' preserves each leaf's baseline. */
export const SHADCN_STYLE_SCOPE_04 =
  createContextKey<ShadcnStyleScopeValue04>('shadcn-style-scope-04');

const SHADCN_STYLE_CHOICES = [
  'vega',
  'nova',
  'maia',
  'lyra',
  'mira',
  'luma',
  'sera',
  'rhea',
  'new-york-v4',
  'new-york',
  'inherit',
] as const;

/** Portable 0.4 style selection: explicit prop -> nearest scope -> compatibility baseline. */
export function setupShadcnStyleSelection04(
  def: Definition,
  compatibilityStyle: ShadcnStyleId,
  options?: { supportedStyles?: readonly ShadcnStyleId[] }
): DerivedHandle<ShadcnStyleId> {
  const props = def.props.define({
    styleProfile: {
      type: 'enum',
      options: SHADCN_STYLE_CHOICES,
      default: 'inherit',
    },
  });
  const inherited = def.context.consumeOptional(SHADCN_STYLE_SCOPE_04);
  const style = def.derive<ShadcnStyleId>('shadcnStyleSelection', (read) => {
    const explicit = read.get(props.styleProfile);
    if (explicit === 'new-york') return 'new-york-v4';
    if (explicit !== 'inherit') return explicit;
    const scope = read.get(inherited);
    if (scope.kind === 'some' && scope.value !== 'inherit') return scope.value;
    return compatibilityStyle;
  });
  const supported = options?.supportedStyles;
  // The compiler requires a boolean condition; a present allowlist is the opt-in.
  if (supported as unknown as boolean) {
    return def.derive<ShadcnStyleId>('s', (read) => {
      const selected = read.get(style);
      if (
        (supported as unknown as { includes(style: ShadcnStyleId): boolean }).includes(selected)
      ) {
        return selected;
      }
      throw new Error(selected);
    });
  }
  return style;
}

/** One paint rule per profile, after the caller's shared rules. Returns the selected profile. */
export function setupShadcnProfilePaint04(
  def: Definition,
  recipes: readonly (readonly [ShadcnStyleId, string])[],
  compatibilityStyle: ShadcnStyleId
): DerivedHandle<ShadcnStyleId> {
  const style = setupShadcnStyleSelection04(def, compatibilityStyle);
  for (let i = 0; i < recipes.length; i++) {
    const profile = recipes[i]![0];
    const tokens = recipes[i]![1];
    def.rule({ when: (read) => read.get(style) === profile, style: tw(tokens) });
  }
  return style;
}

/** Portable 0.4 style scope provider: explicit prop -> nearest ancestor scope -> 'inherit'. */
export function setupShadcnStyleScope04(def: Definition): DerivedHandle<ShadcnStyleScopeValue04> {
  const props = def.props.define({
    styleProfile: {
      type: 'enum',
      options: SHADCN_STYLE_CHOICES,
      empty: 'fallback',
      default: 'inherit',
    },
  });
  const inherited = def.context.consumeOptional(SHADCN_STYLE_SCOPE_04);
  const resolved = def.derive<ShadcnStyleScopeValue04>('shadcnStyleScope', (read) => {
    const explicit = read.get(props.styleProfile);
    if (explicit === 'new-york') return 'new-york-v4';
    if (explicit !== 'inherit') return explicit;
    const scope = read.get(inherited);
    return scope.kind === 'some' ? scope.value : 'inherit';
  });
  def.context.provide(SHADCN_STYLE_SCOPE_04, (read) => read.get(resolved));
  return resolved;
}
