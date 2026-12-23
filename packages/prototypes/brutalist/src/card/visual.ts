import {
  createContextKey,
  tw,
  type Definition,
  type DerivedHandle,
  type PropHandle,
} from '@proto.ui/core/authoring';

export type BrutalistCardSize = 'default' | 'sm';

const BRUTALIST_CARD_SIZES = ['default', 'sm'] as const;

export const BRUTALIST_CARD_DENSITY = createContextKey<BrutalistCardSize>('brutalist-card-density');

export function setupBrutalistCardRootVisual(def: Definition): {
  readonly size: PropHandle<BrutalistCardSize>;
} {
  const props = def.props.define({
    size: {
      type: 'enum',
      options: BRUTALIST_CARD_SIZES,
      default: 'default',
      empty: 'fallback',
    },
  });
  def.context.provide(BRUTALIST_CARD_DENSITY, (read) => read.get(props.size));
  return { size: props.size };
}

export function setupBrutalistCardPartVisual(def: Definition): {
  readonly size: DerivedHandle<BrutalistCardSize>;
} {
  const inherited = def.context.consumeOptional(BRUTALIST_CARD_DENSITY);
  const size = def.derive<BrutalistCardSize>('brutalistCardPartDensity', (read) => {
    const density = read.get(inherited);
    return density.kind === 'some' ? density.value : 'default';
  });
  return { size };
}

export function brutalistCardHorizontalPadding(
  def: Definition,
  visual: { readonly size: DerivedHandle<BrutalistCardSize> }
): void {
  const { size } = visual;
  def.rule({
    when: (read) => read.get(size) === 'default',
    style: tw('px-6'),
  });
  def.rule({
    when: (read) => read.get(size) === 'sm',
    style: tw('px-4'),
  });
}
