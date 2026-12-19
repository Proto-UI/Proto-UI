import { describe, expect, it } from 'vitest';
import { createRendererPrimitives, tw, type TemplateStyleHandle } from '@proto.ui/core';
import { serializeTemplate } from '../src/template';

describe('BF-2: gpui-peer template serialization forwards disabled, tabIndex, and nativeControl', () => {
  it('serializes disabled, tabIndex, and native-control nodes cleanly', () => {
    const { el, nativeControl } = createRendererPrimitives();
    const style = tw('btn') as TemplateStyleHandle;

    const buttonTree = serializeTemplate(
      el('button', { style, disabled: true, tabIndex: -1 }, ['Go'])
    );
    expect(buttonTree.template).toEqual({
      kind: 'root',
      children: [
        {
          kind: 'element',
          type: 'button',
          style: { kind: 'tw', tokens: ['btn'] },
          disabled: true,
          tabIndex: -1,
          children: [{ kind: 'text', value: 'Go' }],
        },
      ],
    });

    const nativeTree = serializeTemplate(nativeControl());
    expect(nativeTree.template).toEqual({
      kind: 'root',
      children: [{ kind: 'native-control' }],
    });

    expect(() => serializeTemplate({ ...nativeControl(), disabled: true })).toThrow(
      /nativeControl node must not have children, style, disabled, or tabIndex/
    );
  });
});
