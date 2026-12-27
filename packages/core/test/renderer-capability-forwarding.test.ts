import { describe, expect, it } from 'vitest';
import {
  createRendererPrimitives,
  equalOwnedTemplateBlueprint,
  snapshotOwnedTemplateBlueprint,
  tw,
  type TemplateNode,
  type TemplateStyleHandle,
} from '../src';
import { definePrototype, tw as authoringTw } from '../src/authoring';

describe('BF-2: core template & authoring renderer capability forwarding', () => {
  it('forwards disabled and tabIndex through createRendererPrimitives().el and rejects invalid values', () => {
    const { el } = createRendererPrimitives();
    const style = tw('px-2') as TemplateStyleHandle;

    const node = el('button', { style, disabled: true, tabIndex: -1 }, ['Save']);
    expect(node).toEqual({
      type: 'button',
      style,
      disabled: true,
      tabIndex: -1,
      children: 'Save',
    });

    expect(el('div', { tabIndex: 0 })).toEqual({
      type: 'div',
      style: undefined,
      tabIndex: 0,
      children: null,
    });

    expect(() => el('button', { disabled: 'yes' as any })).toThrow(/disabled must be a boolean/);
    expect(() => el('button', { tabIndex: Number.NaN })).toThrow(
      /tabIndex must be a finite number/
    );
    expect(() => el('button', { tabIndex: Number.POSITIVE_INFINITY })).toThrow(
      /tabIndex must be a finite number/
    );
    expect(() => el('button', { id: 'bad' } as any, ['x'])).toThrow(/illegal template-props/);
  });

  it('creates parameterless nativeControl reserved nodes', () => {
    const { nativeControl, r } = createRendererPrimitives();

    expect(nativeControl()).toEqual({
      type: { kind: 'native-control' },
      style: undefined,
      children: null,
    });
    expect(r.nativeControl()).toEqual({
      type: { kind: 'native-control' },
      style: undefined,
      children: null,
    });
    expect(() => (nativeControl as any)('extra')).toThrow(/nativeControl\(\) takes no arguments/);
  });

  it('preserves disabled, tabIndex, and nativeControl in owned template blueprints', () => {
    const { el, nativeControl, slot } = createRendererPrimitives();
    const enabled = snapshotOwnedTemplateBlueprint(
      el('button', { disabled: false, tabIndex: 0 }, ['Ok'])
    );
    const disabled = snapshotOwnedTemplateBlueprint(
      el('button', { disabled: true, tabIndex: -1 }, ['Ok'])
    );
    expect(enabled).toEqual({
      type: 'button',
      disabled: false,
      tabIndex: 0,
      children: 'Ok',
    });
    expect(equalOwnedTemplateBlueprint(enabled, disabled)).toBe(false);
    expect(
      equalOwnedTemplateBlueprint(
        snapshotOwnedTemplateBlueprint(nativeControl()),
        snapshotOwnedTemplateBlueprint(nativeControl())
      )
    ).toBe(true);

    expect(() =>
      snapshotOwnedTemplateBlueprint({ ...slot(), tabIndex: 0 } as TemplateNode)
    ).toThrow(/slot must be an empty unstyled node/);
    expect(() =>
      snapshotOwnedTemplateBlueprint({ ...nativeControl(), disabled: true } as TemplateNode)
    ).toThrow(/native-control must be an empty unstyled node/);
    expect(() =>
      snapshotOwnedTemplateBlueprint({ ...nativeControl(), children: 'x' } as TemplateNode)
    ).toThrow(/native-control must be an empty unstyled node/);
  });

  it('forwards template attributes and declares native controls outside TemplateChildren', () => {
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } },
      name: 'bf2-authoring-el',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', optional: true, controlMode: 'dynamic' },
          tabIndex: { type: 'number', default: 0 },
        });
        const localDisabled = def.state.define<boolean>('localDisabled', {
          initialize: (read) => {
            const input = read.get(props.disabled);
            return input.kind === 'present' ? input.value : false;
          },
        });
        const requestDisabled = def.expose.event<boolean>('disabledChange');
        def.expose.controlled(props.disabled, requestDisabled, localDisabled);
        const effectiveDisabled = def.derive('effectiveDisabled', (read) => {
          const input = read.get(props.disabled);
          return input.kind === 'present' ? input.value : read.get(localDisabled);
        });
        const baseStyle = authoringTw('btn-base');
        return (renderer) =>
          renderer.el(
            'button',
            {
              style: baseStyle,
              disabled: renderer.get(effectiveDisabled),
              tabIndex: renderer.get(props.tabIndex),
            },
            ['Run']
          );
      },
    });

    const nativeProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'declared', tag: 'input' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'inline-block',
            vue3: 'inline-block',
            vue2: 'inline-block',
            'web-components': 'inline-block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'bf2-authoring-native',
      setup(def) {
        def.native.textControl({ lineMode: 'single' });
        return () => null;
      },
    });

    // Execute through a minimal DefHandle + RendererHandle to isolate the authoring wrapper.
    let onCreated: ((run: any) => void) | undefined;
    const rawProps: Record<string, unknown> = { disabled: true, tabIndex: -1 };
    let watchRaw: ((run: any, raw: Record<string, unknown>) => void) | undefined;
    const fakeDef: any = {
      props: {
        define: () => {},
        watchRawAll: (cb: any) => {
          watchRaw = cb;
          return () => {};
        },
      },
      expose: { event: () => {}, method: () => {}, value: () => {} },
      lifecycle: {
        onCreated: (cb: any) => {
          onCreated = cb;
        },
        onMounted: () => {},
        onUnmounted: () => {},
        onBeforeDispose: () => {},
      },
      context: { provide: () => {}, trySubscribeAncestor: () => {} },
      event: { on: () => {}, onGlobal: () => {} },
    };

    const renderFn = proto.setup(fakeDef) as any;
    onCreated?.({
      props: { getRaw: () => ({ ...rawProps }) },
      update: () => {},
      expose: { emit: () => {} },
      context: { tryReadAncestor: () => null, update: () => {} },
    });

    const primitives = createRendererPrimitives();
    const first = renderFn(primitives) as TemplateNode;
    expect(first).toEqual({
      type: 'button',
      style: { kind: 'tw', tokens: ['btn-base'] },
      disabled: true,
      tabIndex: -1,
      children: 'Run',
    });

    rawProps.disabled = false;
    rawProps.tabIndex = 0;
    watchRaw?.({}, { ...rawProps });
    const second = renderFn(primitives) as TemplateNode;
    expect(second).toEqual({
      type: 'button',
      style: { kind: 'tw', tokens: ['btn-base'] },
      disabled: false,
      tabIndex: 0,
      children: 'Run',
    });

    const nativeRenderFn = nativeProto.setup(fakeDef) as any;
    expect(nativeProto.rootSurface?.resolution).toEqual({ kind: 'declared', tag: 'input' });
    expect(nativeRenderFn(primitives)).toBeNull();
  });
});
