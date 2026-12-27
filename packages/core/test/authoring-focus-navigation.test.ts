import { expect, it } from 'vitest';
import { definePrototype, asFocusable } from '../src/authoring';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';

it('authoring navParticipation changes Tab eligibility without disabling programmatic focus', async () => {
  const Element = AdaptToWebComponent(
    definePrototype({
      name: 'authoring-focus-navigation',
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
      },
      setup(def) {
        const props = def.props.define({
          tabbable: { type: 'boolean', default: false },
          disabled: { type: 'boolean', default: false },
        });
        const nav = def.derive<'auto' | 'none'>('nav', (read) =>
          read.get(props.tabbable) ? 'auto' : 'none'
        );
        const focus = asFocusable();
        focus.configure({ disabled: props.disabled, navParticipation: nav });
        def.expose.state('focused', focus.focused);
        def.expose.method('focusSelf', focus.focusSelf);
        def.expose.method('blurSelf', focus.blurSelf);
        return () => 'Focus';
      },
    })
  );
  const root = new Element();
  document.body.append(root);
  const flush = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  try {
    await flush();
    const handle = root.getExposes() as {
      focusSelf(): void;
      blurSelf(): void;
      focused: { get(): boolean };
    };
    expect(root.tabIndex).toBe(-1);
    handle.focusSelf();
    await flush();
    expect(document.activeElement).toBe(root);
    expect(handle.focused.get()).toBe(true);
    setElementProps(root, { tabbable: true });
    await flush();
    expect(root.tabIndex).toBe(0);
    setElementProps(root, { tabbable: false });
    await flush();
    expect(root.tabIndex).toBe(-1);
    expect(handle.focused.get()).toBe(true);
    handle.blurSelf();
    setElementProps(root, { tabbable: true, disabled: true });
    await flush();
    handle.focusSelf();
    await flush();
    expect(handle.focused.get()).toBe(false);
    expect(document.activeElement).not.toBe(root);
  } finally {
    root.remove();
    await flush();
  }
});
