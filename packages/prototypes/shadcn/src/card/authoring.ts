import {
  createContextKey,
  tw,
  type Definition,
  type DerivedHandle,
} from '@proto.ui/core/authoring';
import { type ShadcnStyleId } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export type ShadcnCardSize04 = 'default' | 'sm';

/** Portable 0.4 Card density context key bridged alongside 0.3 CARD_DENSITY in CardRoot. */
export const CARD_DENSITY_04 = createContextKey<ShadcnCardSize04>('shadcn-card-density-04');

export function setupCardPartVisual04(def: Definition): {
  readonly style: DerivedHandle<ShadcnStyleId>;
  readonly size: DerivedHandle<ShadcnCardSize04>;
} {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const inherited = def.context.consumeOptional(CARD_DENSITY_04);
  const size = def.derive<ShadcnCardSize04>('cardPartDensity', (read) => {
    const density = read.get(inherited);
    return density.kind === 'some' ? density.value : 'default';
  });
  return { style, size };
}

export function cardHorizontalPadding04(
  def: Definition,
  visual: {
    readonly style: DerivedHandle<ShadcnStyleId>;
    readonly size: DerivedHandle<ShadcnCardSize04>;
  }
): void {
  const { style, size } = visual;
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4',
    style: tw('px-6'),
  });
  def.rule({
    when: (read) => read.get(style) === 'rhea' && read.get(size) === 'default',
    style: tw('px-5'),
  });
  def.rule({
    when: (read) => read.get(style) === 'rhea' && read.get(size) === 'sm',
    style: tw('px-4'),
  });
  def.rule({
    when: (read) => read.get(style) === 'luma' && read.get(size) === 'default',
    style: tw('px-6'),
  });
  def.rule({
    when: (read) => read.get(style) === 'luma' && read.get(size) === 'sm',
    style: tw('px-4'),
  });
}
