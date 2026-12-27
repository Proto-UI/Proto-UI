// Authoring features that no official part uses, run on the Web targets.
import assert from 'node:assert/strict';
import test from 'node:test';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { createParts, loadCompiled, mount, openDom, webEmitters } from './fixtures/web-hosts.mjs';

const { window } = openDom();
test.after(() => window.happyDOM.close());

const component = createParts([], {
  'base/button/live-focus-retained': `
    import { definePrototype } from '@proto.ui/core/authoring';
    import { asButton } from './button.proto.ts';
    import { asFocusRetainedVisibility } from './focus-retained-visibility.proto.ts';
    export default definePrototype({
      name: 'verify-focus-retained-live',
      setup() {
        asButton();
        asFocusRetainedVisibility();
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
  `,
  'base/live-focus-blur': `
    import { asFocusable, definePrototype } from '@proto.ui/core/authoring';

    export default definePrototype({
      name: 'wave0c-focus-blur-probe',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: false },
        });
        const focus = asFocusable();
        focus.configure({ disabled: props.disabled });
        const focusViaAction = def.action('focusViaAction', (run) => {
          run.focusSelf({ reason: 'programmatic', preventScroll: true });
        });
        const focusViaActionBare = def.action('focusViaActionBare', (run) => {
          run.focusSelf();
        });
        def.expose.state('focused', focus.focused);
        def.expose.method('focusSelf', focus.focusSelf);
        def.expose.method('blurSelf', focus.blurSelf);
        def.expose.action('focusViaAction', focusViaAction);
        def.expose.action('focusViaActionBare', focusViaActionBare);
        return (r) => r.el('div', { tabIndex: 0 }, []);
      },
    });
  `,
  'base/live-participation': `
    import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'focus-participation',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: false },
          participates: { type: 'boolean', default: false },
        });
        const focus = asFocusable();
        focus.configure({ disabled: props.disabled, participates: props.participates });
        def.expose.method('focusSelf', focus.focusSelf);
        def.expose.method('blurSelf', focus.blurSelf);
        def.expose.state('focused', focus.focused);
        return r => r.el('div', {}, [r.slot()]);
      },
    });
  `,
  'base/live-void-event': `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'verify-unit-negative',
      setup(def) {
        const flag = def.state.define<boolean>('flag', { initialize: () => false });
        const bad = def.action('bad', (run) => {
          run.set(flag, undefined as unknown as boolean);
        });
        def.event.on('press.commit', bad);
        return (r) => r.el('div', {}, ['Bad']);
      },
    });
  `,
});

test('asFocusRetainedVisibility keeps a focused element visible and hides it on blur', async () => {
  const ir = component('base/button/live-focus-retained');
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    const { Part } = loadCompiled(target, ir);
    const props = { requestedVisible: true };
    const mounted = await mount(target, { name: 'part', use: Part, props, children: ['Text'] });
    const button = mounted.host.querySelector('[role="button"]');
    const hidden = () => button.classList.contains('hidden');
    assert.equal(hidden(), false, target);
    await mounted.run(() => mounted.handle('part').focusSelf());
    assert.equal(mounted.handle('part').focused, true, target);
    await mounted.setProps({ requestedVisible: false });
    assert.equal(hidden(), false, `${target} stays visible while focused`);
    await mounted.run(() => button.blur());
    assert.equal(mounted.handle('part').focused, false, target);
    assert.equal(hidden(), true, `${target} hides once focus leaves`);
    await mounted.dispose();
  }
});

test('focusSelf and blurSelf move focus on the Web and are rejected on native targets', async () => {
  const ir = component('base/live-focus-blur');
  for (const emit of [emitGpui, emitFlutter])
    assert.throws(() => emit(ir), {
      code: 'host-lowering',
      category: 'backend-missing',
      message: /focus|blurCommand|focusSelf/i,
    });
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    const mounted = await mount(target, { name: 'part', use: loadCompiled(target, ir).Part });
    const root = mounted.host.querySelector('[tabindex]');
    const handle = mounted.handle('part');
    const isFocused = () => [window.document.activeElement === root, handle.focused];
    assert.deepEqual(isFocused(), [false, false], target);
    for (const focus of ['focusViaAction', 'focusViaActionBare']) {
      await mounted.run(() => handle[focus]());
      assert.deepEqual(isFocused(), [true, true], `${target} ${focus}`);
      await mounted.run(() => handle.blurSelf());
      assert.deepEqual(isFocused(), [false, false], `${target} blurSelf`);
    }
    await mounted.dispose();
  }
});

test('sequential participation changes keep explicit focus and respect disabled', async () => {
  const ir = component('base/live-participation');
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    const mounted = await mount(target, { name: 'part', use: loadCompiled(target, ir).Part, props: {participates:false,disabled:false} });
    try {
      const root = mounted.host.querySelector('[tabindex]');
      const handle = mounted.handle('part');
      assert.equal(root.tabIndex, -1, target);
      await mounted.run(() => handle.focusSelf());
      assert.equal(window.document.activeElement === root && handle.focused, true, target);
      for (const participates of [true,false]) {
        await mounted.setProps({participates,disabled:false});
        assert.equal(root.tabIndex, participates ? 0 : -1, target);
        assert.equal(window.document.activeElement === root && handle.focused, true, target);
      }
      await mounted.run(() => handle.blurSelf());
      await mounted.setProps({participates:true,disabled:true});
      await mounted.run(() => handle.focusSelf());
      assert.equal(handle.focused, false, target);
      assert.equal(root.tabIndex, -1, target);
      await mounted.setProps({participates:true,disabled:false});
      assert.equal(root.tabIndex, 0, target);
      assert.equal(handle.focused,false,target);
    } finally { await mounted.dispose(); }
  }
});

test('a value state cannot be set to undefined', () => {
  assert.throws(() => component('base/live-void-event'), /unavailable/);
});
