import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { shadcnCardRoot } from '../src/card';
import { shadcnSelectRoot, shadcnSelectTrigger } from '../src/select';
import { styleContains } from '../../test-utils/style';

for (const prototype of [shadcnCardRoot, shadcnSelectRoot, shadcnSelectTrigger]) {
  if (!customElements.get(prototype.name)) AdaptToWebComponent(prototype as any);
}

const flush = async () => {
  for (let index = 0; index < 4; index++) await Promise.resolve();
};

afterEach(() => document.body.replaceChildren());

describe('Shadcn 0.4 to 0.3 style scope bridge', () => {
  const tree = (
    cardProps: Record<string, unknown> = {},
    selectProps: Record<string, unknown> = {}
  ) => {
    const card = document.createElement(shadcnCardRoot.name) as any;
    const select = document.createElement(shadcnSelectRoot.name) as any;
    const trigger = document.createElement(shadcnSelectTrigger.name) as any;
    setElementProps(card, cardProps);
    setElementProps(select, selectProps);
    select.append(trigger);
    card.append(select);
    document.body.append(card);
    return { card, select, trigger };
  };

  it('inherits luma from a 0.4 Card root in a 0.3 Select root', async () => {
    const { trigger } = tree({ styleProfile: 'luma' });
    await flush();
    expect(styleContains(trigger, 'rounded-[var(--pui-radius-3xl)]')).toBe(true);
  });

  it('tracks live 0.4 ancestor changes', async () => {
    const { card, trigger } = tree({ styleProfile: 'luma' });
    await flush();
    expect(styleContains(trigger, 'rounded-[var(--pui-radius-3xl)]')).toBe(true);
    setElementProps(card, { styleProfile: 'new-york-v4' });
    await flush();
    expect(styleContains(trigger, 'rounded-md')).toBe(true);
    setElementProps(card, { styleProfile: 'luma' });
    await flush();
    expect(styleContains(trigger, 'rounded-[var(--pui-radius-3xl)]')).toBe(true);
  });

  it('lets an explicit 0.3 profile override and inherit resume', async () => {
    const { select, trigger } = tree({ styleProfile: 'luma' }, { styleProfile: 'nova' });
    await flush();
    expect(styleContains(trigger, 'rounded-lg')).toBe(true);
    expect(styleContains(trigger, 'rounded-[var(--pui-radius-3xl)]')).toBe(false);
    setElementProps(select, { styleProfile: 'inherit' });
    await flush();
    expect(styleContains(trigger, 'rounded-[var(--pui-radius-3xl)]')).toBe(true);
  });
});
