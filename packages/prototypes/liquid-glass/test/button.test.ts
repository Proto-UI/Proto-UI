import { describe, expect, it } from 'vitest';
import { executeWithHost, type RuntimeHost } from '@proto.ui/runtime';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import {
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';
import { collectProtoStyleTokens } from '../../../cli/src/services/prototype-style-tokens';
import { renderProtoStyleTokenCss } from '../../../cli/src/services/proto-style-css';
import path from 'node:path';
import button from '../src/button';
import { THEME, renderThemeCss } from '../src/theme';

function mount(rawProps: Record<string, unknown> = {}) {
  const root = new EventTarget();
  const global = new EventTarget();
  const host: RuntimeHost<any> = {
    prototypeName: button.name,
    getRawProps: () => rawProps,
    commit(_children, signal) {
      signal?.done();
    },
    schedule(task) {
      task();
    },
    onRuntimeReady(wiring) {
      wiring.attach('event', [
        [EVENT_ROOT_TARGET_CAP, () => root],
        [EVENT_GLOBAL_TARGET_CAP, () => global],
      ]);
      wiring.attach('as-trigger', [
        [AS_TRIGGER_INSTANCE_CAP, root],
        [AS_TRIGGER_PARENT_CAP, () => null],
        [AS_TRIGGER_GET_PROTO_CAP, () => null],
      ]);
    },
  };
  const { controller, invokeUnmounted } = executeWithHost(button, host);
  return { controller, root, global, invokeUnmounted };
}

describe('liquid-glass Button draft projection', () => {
  it('restores variant defaults after prop removal', async () => {
    const { controller, invokeUnmounted } = mount({ variant: 'prominent' });
    expect(controller.getRuleStyleTokens()).toContain('bg-primary');
    expect(controller.getRuleStyleTokens()).toContain('text-primary-foreground');
    controller.applyRawProps({});
    expect(controller.getRuleStyleTokens()).toContain('bg-secondary');
    expect(controller.getRuleStyleTokens()).toContain('text-secondary-foreground');
    expect(controller.getRuleStyleTokens()).not.toContain('bg-primary');
    await invokeUnmounted();
  });
  it('has the measured box and label of each size, and no medium weight', async () => {
    const { controller, invokeUnmounted } = mount();
    const sizes = {
      sm: ['px-2.5', 'py-1', 'text-[0.9375rem]', 'leading-[1.25rem]'],
      default: ['px-3', 'py-1.5', 'text-[1.0625rem]', 'leading-[1.375rem]'],
      lg: ['px-5', 'py-3.5', 'text-[1.0625rem]', 'leading-[1.375rem]'],
      'icon-sm': ['size-7'],
      icon: ['size-[2.125rem]'],
      'icon-lg': ['size-[3.125rem]'],
    };
    for (const [size, tokens] of Object.entries(sizes)) {
      for (const variant of ['regular', 'prominent', 'destructive']) {
        controller.applyRawProps({ size, variant });
        expect(controller.getRuleStyleTokens(), size).toEqual(expect.arrayContaining(tokens));
        expect(
          controller
            .getRuleStyleTokens()
            .some((token) => /^font-(medium|semibold|bold)$/.test(token))
        ).toBe(false);
      }
    }
    await invokeUnmounted();
  });
  it('uses the grey disabled pair on tinted buttons and only a grey label on glass', async () => {
    const { controller, invokeUnmounted } = mount({ disabled: true });
    expect(controller.getRuleStyleTokens()).toEqual(
      expect.arrayContaining(['bg-secondary', 'text-disabled-foreground'])
    );
    for (const variant of ['prominent', 'destructive']) {
      controller.applyRawProps({ disabled: true, variant });
      expect(controller.getRuleStyleTokens()).toEqual(
        expect.arrayContaining(['bg-disabled-fill', 'text-disabled-fill-foreground'])
      );
      expect(controller.getRuleStyleTokens()).not.toContain('bg-primary');
    }
    await invokeUnmounted();
  });
  it('leaves hover to the glass, shows a press by its fill where motion is unknown, and shows focus and disabled', async () => {
    const { controller, root, global, invokeUnmounted } = mount();
    const rest = controller.getRuleStyleTokens();
    expect(rest.some((token) => /^(border|shadow|ring)/.test(token))).toBe(false);
    root.dispatchEvent(new CustomEvent('pointer.enter'));
    expect(controller.getRuleStyleTokens()).toEqual(rest);
    root.dispatchEvent(new CustomEvent('pointer.down'));
    expect(controller.getRuleStyleTokens().filter((token) => !rest.includes(token))).toEqual([
      'bg-fill-pressed',
    ]);
    root.dispatchEvent(new CustomEvent('pointer.up'));
    expect(controller.getRuleStyleTokens()).toEqual(rest);
    root.dispatchEvent(new CustomEvent('pointer.leave'));
    global.dispatchEvent(new CustomEvent('key.down'));
    root.dispatchEvent(new CustomEvent('host:focus'));
    expect(controller.getRuleStyleTokens()).toContain('ring-2');
    controller.applyRawProps({ disabled: true });
    expect(controller.getRuleStyleTokens()).not.toContain('opacity-50');
    expect(controller.getRuleStyleTokens()).toContain('shadow-none');
    expect(controller.getRuleStyleTokens()).toContain('pointer-events-none');
    controller.applyRawProps({});
    expect(controller.getRuleStyleTokens()).not.toContain('opacity-50');
    await invokeUnmounted();
  });
  it(
    'closes every source token through the real physical style translator',
    { timeout: 120000 },
    async () => {
      const tokens = (await collectProtoStyleTokens(
        path.resolve('packages/prototypes/liquid-glass/src')
      )) as string[];
      expect(tokens.length).toBeGreaterThan(15);
      const css = renderProtoStyleTokenCss(tokens);
      expect(css).not.toContain('Unsupported Proto UI style tokens');
      expect(css).toContain('box-sizing: border-box');
      expect(renderThemeCss()).toContain('--pui-foreground:');
      expect(Object.keys(THEME.light).sort()).toEqual(Object.keys(THEME.dark).sort());
    }
  );
});
