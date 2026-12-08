import { describe, expect, it } from 'vitest';
import { assertWireValue } from '@proto.ui/host-protocol';
import { createPeerEventBus } from '../src/bus';
import { serializeTemplate } from '../src/template';

describe('Wave 10A: gpui-peer SVG wire serialization and peer event bus removal', () => {
  it('serializeTemplate omits undefined and null optional SVG props so serialized trees satisfy assertWireValue', () => {
    const svgNode = {
      kind: 'svg-node',
      tag: 'svg',
      props: {
        viewBox: '0 0 24 24',
        stroke: undefined,
        fill: null,
        width: 16,
      },
      children: [
        {
          kind: 'svg-node',
          tag: 'path',
          props: { d: 'M0 0', strokeWidth: undefined },
          children: [],
        },
      ],
    } as any;

    const serialized = serializeTemplate(svgNode);
    expect(() => assertWireValue(serialized.template)).not.toThrow();

    const root = serialized.template as {
      children: Array<{
        props: Record<string, unknown>;
        children: Array<{ props: Record<string, unknown> }>;
      }>;
    };
    expect(root.children[0]!.props).toEqual({ viewBox: '0 0 24 24', width: 16 });
    expect('stroke' in root.children[0]!.props).toBe(false);
    expect(root.children[0]!.children[0]!.props).toEqual({ d: 'M0 0' });
    expect('strokeWidth' in root.children[0]!.children[0]!.props).toBe(false);
  });

  it('createPeerEventBus does not invoke a listener removed earlier during the same dispatch', () => {
    const bus = createPeerEventBus();
    const order: string[] = [];

    const second = () => {
      order.push('second');
    };
    const first = () => {
      order.push('first');
      bus.removeEventListener('click', second);
    };
    const third = () => {
      order.push('third');
    };

    bus.addEventListener('click', first);
    bus.addEventListener('click', second);
    bus.addEventListener('click', third);

    bus.dispatchEvent({ type: 'click' });
    expect(order).toEqual(['first', 'third']);

    // Removing and re-adding the same function during dispatch must not fire the old registration.
    const readdedOrder: string[] = [];
    const target = () => {
      readdedOrder.push('target');
    };
    bus.addEventListener('ping', () => {
      readdedOrder.push('rebind');
      bus.removeEventListener('ping', target);
      bus.addEventListener('ping', target);
    });
    bus.addEventListener('ping', target);
    bus.dispatchEvent({ type: 'ping' });
    expect(readdedOrder).toEqual(['rebind']);
  });
});
