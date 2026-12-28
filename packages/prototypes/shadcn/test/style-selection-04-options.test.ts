import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { styleScope04 } from '../src/style-scope';
import { setupShadcnStyleSelection04 } from '../src/style-scope/authoring';
import type { ShadcnStyleId } from '../src/style-scope/ids';
import { styleContains } from '../../test-utils/style';

const makeCanary = (
  name: string,
  compatibilityStyle: ShadcnStyleId,
  supportedStyles?: readonly ShadcnStyleId[]
) =>
  definePrototype({
    name,
    setup(def) {
      const style = setupShadcnStyleSelection04(
        def,
        compatibilityStyle,
        supportedStyles ? { supportedStyles } : {}
      );
      def.rule({ when: (read) => read.get(style) === 'new-york-v4', style: tw('rounded-sm') });
      def.rule({ when: (read) => read.get(style) === 'nova', style: tw('rounded-md') });
      def.rule({ when: (read) => read.get(style) === 'rhea', style: tw('rounded-2xl') });
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });

const restricted = makeCanary('shadcn-style-selection-04-restricted', 'new-york-v4', [
  'new-york-v4',
  'nova',
]);
const unsupportedBaseline = makeCanary('shadcn-style-selection-04-unsupported-baseline', 'rhea', [
  'nova',
]);
const unrestricted = makeCanary('shadcn-style-selection-04-unrestricted', 'new-york-v4');

for (const prototype of [styleScope04, restricted, unsupportedBaseline, unrestricted]) {
  if (!customElements.get(prototype.name)) AdaptToWebComponent(prototype as any);
}

const flush = async () => {
  for (let index = 0; index < 8; index++) await Promise.resolve();
};

const mount = (
  prototype: { name: string },
  props: Record<string, unknown> = {},
  parent: Element = document.body
) => {
  const element = document.createElement(prototype.name);
  setElementProps(element, props);
  parent.append(element);
  return element;
};

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('Shadcn 0.4 style selection supportedStyles', () => {
  it('accepts the compatibility baseline, explicit choices and the new-york alias', async () => {
    const element = mount(restricted);
    await flush();
    expect(styleContains(element, 'rounded-sm')).toBe(true);
    setElementProps(element, { styleProfile: 'nova' });
    await flush();
    expect(styleContains(element, 'rounded-md')).toBe(true);
    setElementProps(element, { styleProfile: 'new-york' });
    await flush();
    expect(styleContains(element, 'rounded-sm')).toBe(true);
  });

  it('accepts supported inherited scope and lets explicit selection override it', async () => {
    const scope = mount(styleScope04, { styleProfile: 'nova' });
    const child = mount(restricted, {}, scope);
    await flush();
    expect(styleContains(child, 'rounded-md')).toBe(true);
    setElementProps(child, { styleProfile: 'new-york-v4' });
    await flush();
    expect(styleContains(child, 'rounded-sm')).toBe(true);
    setElementProps(child, { styleProfile: 'inherit' });
    await flush();
    expect(styleContains(child, 'rounded-md')).toBe(true);
  });

  it('rejects a valid enum style outside the whitelist on mount and update', async () => {
    expect(() => mount(restricted, { styleProfile: 'rhea' })).toThrow('rhea');
    const element = mount(restricted, { styleProfile: 'nova' });
    await flush();
    expect(() => setElementProps(element, { styleProfile: 'rhea' })).toThrow('rhea');
  });

  it('rejects an unsupported inherited scope style', async () => {
    const scope = mount(styleScope04, { styleProfile: 'rhea' });
    await flush();
    expect(() => mount(restricted, {}, scope)).toThrow('rhea');
  });

  it('rejects a compatibility baseline outside the whitelist', () => {
    expect(() => mount(unsupportedBaseline)).toThrow('rhea');
  });

  it('keeps every canonical style available when supportedStyles is omitted', async () => {
    const element = mount(unrestricted, { styleProfile: 'rhea' });
    await flush();
    expect(styleContains(element, 'rounded-2xl')).toBe(true);
  });
});
