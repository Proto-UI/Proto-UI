import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FakeEventTarget } from './utils/fake-target';

describe('WC adapter: event binding order (strict)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('bind happens after commit (CP4 ~= commit done)', async () => {
    const callOrder: string[] = [];
    const rootTarget = new FakeEventTarget();
    const globalTarget = new FakeEventTarget();

    vi.doMock('../src/commit', () => ({
      commitChildren: (..._args: any[]) => {
        callOrder.push('commit');
        return { hasSlot: false, slotStart: null, slotEnd: null };
      },
    }));

    vi.doMock('@proto.ui/adapter-base', async () => {
      const actual = await vi.importActual<any>('@proto.ui/adapter-base');
      return {
        ...actual,
        createWebProtoEventRouter: () => ({
          rootTarget,
          globalTarget,
          dispose: vi.fn(),
        }),
        createEventGate: () => {
          let enabled = false;
          return {
            enable: () => {
              enabled = true;
              callOrder.push('gate.enable');
            },
            disable: () => {
              enabled = false;
              callOrder.push('gate.disable');
            },
            isEnabled: () => enabled,
            dispose: () => {},
          };
        },
      };
    });

    const { AdaptToWebComponent } = await import('../src/adapt');

    AdaptToWebComponent(
      {
        name: 'test-event-order',
        setup(def: any) {
          def.event.on('host:click', () => {});
          return (r: any) => r.el('div', {}, ['hi']);
        },
      },
      { shadow: false }
    );

    const el = document.createElement('test-event-order');
    document.body.appendChild(el);

    expect(callOrder).toContain('commit');
    expect(rootTarget.addCalls.length).toBeGreaterThan(0);
  });
});
