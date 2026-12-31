// Authoring features that no official part uses, run on the Web targets.
import assert from 'node:assert/strict';
import test from 'node:test';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { createParts, loadCompiled, mount, openDom, webEmitters } from './fixtures/web-hosts.mjs';

const { window } = openDom();
test.after(() => window.happyDOM.close());

const withLeaves = (render) => `
  import { definePrototype, tw } from '@proto.ui/core/authoring';
  export default definePrototype({
    name: 'live-owned-decoration',
    setup(def) {
      const props = def.props.define({ active: { type: 'boolean', default: false } });
      const first = def.declareDecoration();
      const second = def.declareDecoration();
      def.rule({ when: () => true, style: tw('bg-white') });
      def.rule({ target: first, when: () => true, style: tw('bg-red-500 opacity-50') });
      def.rule({ target: second, when: () => true, style: tw('bg-green-500') });
      def.rule({ target: first, when: read => read.get(props.active), style: tw('bg-blue-500 opacity-100') });
      ${render}
    }
  });
`;
const decorationSource = withLeaves(
  `return r => r.el('div', {}, [r.slot(), r.decoration(first), r.decoration(second)]);`
);
const component = createParts(['base/button/focus-retained-visibility'], {
  'base/live-alias': withLeaves(`return r => {
    const leaf = first;
    return r.el('div', {}, [r.slot(), r.decoration(leaf), r.decoration(second)]);
  };`),
  'base/live-helper': withLeaves(`return r => {
    const paint = (first: typeof second) => r.decoration(first);
    return r.el('div', {}, [r.slot(), paint(second), paint(first)]);
  };`),
  'base/live-shadow-forged': withLeaves(`return r => {
    const paint = (first: typeof second) => r.decoration(first);
    return r.el('div', {}, [r.slot(), paint({} as never), r.decoration(second)]);
  };`),
  'base/live-owned': decorationSource,
  'base/live-duplicate': decorationSource.replace('r.decoration(second)', 'r.decoration(first)'),
  'base/live-missing': decorationSource.replace(', r.decoration(second)', ''),
  'base/live-foreign': decorationSource.replace('target: first', 'target: {} as never'),
  'base/live-conditional': decorationSource.replace(
    'r.decoration(second)',
    'r.get(props.active) ? [r.decoration(second)] : []'
  ),
  'base/live-forged': decorationSource.replace('r.decoration(second)', 'r.decoration({} as never)'),
  'base/live-focus-request': `
    import { asFocusable, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
    const family = createAnatomyFamily('live-focus-request', { roles: { root: { focusSelf: true } } });
    export default definePrototype({
      name: 'live-focus-request',
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        const focus = asFocusable();
        def.expose.method('focusSelf', focus.focusSelf);
        def.expose.method('blurSelf', focus.blurSelf);
        const scroll = def.state.define<boolean>('scroll', { initialize: () => false });
        def.expose.action('request', def.action<[boolean, boolean, boolean], void>('request', (run, part, pointer, prevent) => {
          run.set(scroll, prevent);
          const reason = pointer ? 'pointer' : 'keyboard';
          if (part) {
            const options = { reason, preventScroll: run.get(scroll) } as const;
            run.anatomy.order.partsOf(family, 'root').at(0).focusSelf(options);
          } else {
            run.focusSelf({ reason, preventScroll: run.get(scroll) });
          }
          run.set(scroll, !prevent);
        }));
        def.expose.action('reasonOnly', def.action<[boolean], void>('reasonOnly', (run, pointer) => {
          run.focusSelf({ reason: pointer ? 'pointer' : 'programmatic' });
        }));
        return (r) => r.el('button', {}, []);
      },
    });
  `,
  'base/live-optional-focus': `
    import { asFocusable, definePrototype, type FocusRequestOptions } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'live-optional-focus',
      setup(def) {
        const focus = asFocusable();
        def.expose.method('focusSelf', focus.focusSelf);
        def.expose.method('blurSelf', focus.blurSelf);
        const request = def.action<[FocusRequestOptions?], void>('request', (run, options) => {
          run.focusSelf(options);
        });
        def.expose.action('request', request);
        return (r) => r.el('button', {}, []);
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
  'base/live-overlay-handle': `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'live-overlay-handle',
      setup(def) {
        const open = def.state.define<boolean>('open', { initialize: () => false });
        const overlay = def.view.overlay({ open, portal: false });
        const show = def.action('show', () => overlay.openOverlay('programmatic'));
        const hide = def.action('hide', () => overlay.close('programmatic'));
        def.expose.action('show', show);
        def.expose.action('hide', hide);
        return (r) => r.el('div', {}, [r.el('span', {}, ['Panel'])]);
      },
    });
  `,
  'base/live-available-layout': `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'live-available-layout',
      setup(def) {
        const share = def.state.define<number>('share', { initialize: () => 0.25 });
        const edge = def.state.define<'top' | 'bottom'>('edge', { initialize: () => 'bottom' });
        def.view.overlay({
          open: true, portal: false, availableSpace: true,
          availableLayout: {
            edge, extent: 'fraction', fraction: share, maximum: { unit: 'logical', value: 400 },
          },
        });
        def.expose.action('grow', def.action('grow', (run) => {
          run.set(share, 0.5);
          run.set(edge, 'top');
        }));
        return (r) => r.el('section', {}, ['Panel']);
      },
    });
  `,
  'base/live-standalone-scope': `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'live-standalone-scope',
      setup(def) {
        const props = def.props.define({
          entry: { type: 'enum', options: ['first', 'container', 'manual'], default: 'first' },
        });
        const scope = def.view.focusScope({
          entry: props.entry,
          restore: 'previous',
          trap: true,
          loop: true,
          reason: 'programmatic',
        });
        const activate = def.action('activate', () => scope.activate({ entry: 'configured' }));
        const deactivate = def.action('deactivate', () => scope.deactivate());
        def.expose.action('activate', activate);
        def.expose.action('deactivate', deactivate);
        return (r) => r.el('div', {}, [r.el('button', {}, ['One']), r.el('button', {}, ['Two']), r.slot()]);
      },
    });
  `,
  'base/live-scope-entry': `
    import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'live-scope-entry',
      setup() {
        asFocusable().configure({ disabled: false, scopeEntry: true });
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
  `,
});

test('asFocusRetainedVisibility keeps a focused element visible and hides it on blur', async () => {
  const ir = component('base/button/focus-retained-visibility');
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

test('focus actions move Web focus and report distinct native limits', async () => {
  const ir = component('base/live-focus-blur');
  // GPUI never scrolls to a focused view, so it loses nothing.
  assert.match(emitGpui(ir), /self\.__pui_focus_self\(cx\)/);
  const warnings = [];
  // Acknowledging the scrolling warning must still surface the unsupported tabIndex.
  assert.throws(() => emitFlutter(ir, { onWarning: (warning) => warnings.push(warning) }), {
    code: 'host-lowering',
    category: 'backend-missing',
    message: /tabIndex/,
  });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].code, 'host-unexpressed');
  assert.equal(warnings[0].category, 'host-limit');
  assert.match(warnings[0].message, /focusSelf preventScroll/);
  assert.throws(() => emitFlutter(ir), { code: 'host-unexpressed', category: 'host-limit' });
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

test('自身和部件聚焦在调用时取得原因与滚动选项，提交时各交付一次', async () => {
  const ir = component('base/live-focus-request');
  for (const emit of [emitGpui, emitFlutter]) {
    assert.throws(() => emit(ir), {
      code: 'host-lowering',
      category: 'backend-missing',
      message: /dynamic focusSelf options/,
    });
  }
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    const mounted = await mount(target, { name: 'part', use: loadCompiled(target, ir).Part });
    try {
      const root = mounted.host.querySelector('button');
      const handle = mounted.handle('part');
      const received = [];
      const focus = root.focus.bind(root);
      root.focus = (options) => {
        received.push(options);
        focus(options);
      };
      for (const part of [false, true]) {
        await mounted.run(() => handle.request(part, true, false));
        await mounted.run(() => handle.blurSelf());
        await mounted.run(() => handle.request(part, false, true));
        await mounted.run(() => handle.blurSelf());
        await mounted.run(() => handle.reasonOnly(true));
        await mounted.run(() => handle.blurSelf());
        assert.deepEqual(
          received.splice(0),
          [
            { preventScroll: false, focusVisible: false },
            { preventScroll: true },
            { focusVisible: false },
          ],
          target
        );
      }
    } finally {
      await mounted.dispose();
    }
  }
});

test('可省略整个聚焦请求，显式传入时校验每个字段', async () => {
  const ir = component('base/live-optional-focus');
  const action = ir.actions.find((item) => item.name === 'request');
  const argument = ir.behaviors.find((fn) => fn.binding.id === action.fn).params[0];
  assert.equal(ir.types[Number(argument.type.slice(5))].kind, 'optional');
  for (const emit of [emitGpui, emitFlutter]) {
    assert.throws(() => emit(ir), {
      code: 'host-lowering',
      category: 'backend-missing',
      message: /optional record fields|optional action arguments/,
    });
  }
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    const mounted = await mount(target, { name: 'part', use: loadCompiled(target, ir).Part });
    try {
      const handle = mounted.handle('part');
      const received = [];
      const root = mounted.host.querySelector('button');
      const focus = root.focus.bind(root);
      root.focus = (options) => {
        received.push(options);
        focus(options);
      };
      for (const args of [
        [],
        [{}],
        [{ reason: 'pointer', preventScroll: false }],
        [{ preventScroll: true }],
      ]) {
        await mounted.run(() => handle.request(...args));
        await mounted.run(() => handle.blurSelf());
      }
      assert.throws(() => handle.request({ preventScroll: 'false' }));
      assert.deepEqual(
        received,
        [
          undefined,
          undefined,
          { preventScroll: false, focusVisible: false },
          { preventScroll: true },
        ],
        target
      );
    } finally {
      await mounted.dispose();
    }
  }
});

test('sequential participation changes keep explicit focus and respect disabled', async () => {
  const ir = component('base/live-participation');
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    const mounted = await mount(target, {
      name: 'part',
      use: loadCompiled(target, ir).Part,
      props: { participates: false, disabled: false },
    });
    try {
      const root = mounted.host.querySelector('[tabindex]');
      const handle = mounted.handle('part');
      assert.equal(root.tabIndex, -1, target);
      await mounted.run(() => handle.focusSelf());
      assert.equal(window.document.activeElement === root && handle.focused, true, target);
      for (const participates of [true, false]) {
        await mounted.setProps({ participates, disabled: false });
        assert.equal(root.tabIndex, participates ? 0 : -1, target);
        assert.equal(window.document.activeElement === root && handle.focused, true, target);
      }
      await mounted.run(() => handle.blurSelf());
      await mounted.setProps({ participates: true, disabled: true });
      await mounted.run(() => handle.focusSelf());
      assert.equal(handle.focused, false, target);
      assert.equal(root.tabIndex, -1, target);
      await mounted.setProps({ participates: true, disabled: false });
      assert.equal(root.tabIndex, 0, target);
      assert.equal(handle.focused, false, target);
    } finally {
      await mounted.dispose();
    }
  }
});

test('a value state cannot be set to undefined', () => {
  assert.throws(() => component('base/live-void-event'), /unavailable/);
});

test('owned decorations isolate state paint and preserve the caller on every Web target', async () => {
  const ir = component('base/live-helper');
  assert.throws(() => emitFlutter(ir), {
    code: 'host-lowering',
    category: 'backend-missing',
    message: /decoration/i,
  });
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    const mounted = await mount(target, {
      name: 'part',
      use: loadCompiled(target, ir).Part,
      props: { active: false },
      children: [{ use: 'input' }],
    });
    try {
      const root = mounted.host.querySelector('.bg-white');
      const [second, first] = root.querySelectorAll('[inert]');
      assert.equal(first.className, 'bg-red-500 opacity-50', target);
      assert.equal(second.className, 'bg-green-500', target);
      const input = mounted.host.querySelector('input');
      for (const leaf of [first, second]) {
        assert.equal(leaf.getAttribute('aria-hidden'), 'true', target);
        assert.equal(leaf.hasAttribute('inert'), true, target);
        assert.equal(leaf.hasAttribute('tabindex'), false, target);
        assert.equal(leaf.style.pointerEvents, 'none', target);
        assert.equal(leaf.childNodes.length, 0, target);
      }
      input.value = 'caller';
      input.focus();
      input.setSelectionRange(1, 4);
      for (const active of [true, false]) {
        await mounted.setProps({ active });
        assert.equal(root.className, 'bg-white', target);
        assert.equal(
          first.className,
          active ? 'bg-blue-500 opacity-100' : 'bg-red-500 opacity-50',
          target
        );
        assert.equal(second.className, 'bg-green-500', target);
        assert.equal(root.contains(first) && root.contains(second), true, target);
        assert.equal(window.document.activeElement === input, true, target);
        assert.deepEqual([input.selectionStart, input.selectionEnd], [1, 4], target);
      }
    } finally {
      await mounted.dispose();
    }
  }
});

test('owned decorations require one fixed binding per declared identity', () => {
  for (const invalid of [
    'shadow-forged',
    'duplicate',
    'missing',
    'foreign',
    'forged',
    'conditional',
  ])
    assert.throws(() => component(`base/live-${invalid}`), /PUI_RULE_TARGET/);
  const ir = component('base/live-owned');
  for (const invalid of [
    { tabIndex: 'fake' },
    { children: [{ kind: 'slot' }] },
    { decoration: 'unbound' },
  ]) {
    const malformed = structuredClone(ir);
    Object.assign(malformed.view.children[1], invalid);
    assert.throws(() => webEmitters.react(malformed), { code: 'ir-shape' });
  }
});

for (const variant of ['alias', 'helper']) {
  test(`owned decorations preserve target identity through a render ${variant}`, () => {
    const ir = component(`base/live-${variant}`);
    const [first, second] = ir.capabilities
      .filter((cap) => cap.kind === 'style-rule' && cap.meta?.target)
      .map((cap) => cap.meta.target);
    assert.notEqual(first, second);
    assert.deepEqual(
      ir.view.children.slice(1).map((node) => node.decoration),
      variant === 'helper' ? [second, first] : [first, second]
    );
  });
}

test('overlay handles open and close controlled overlay content on every Web target', async () => {
  const ir = component('base/live-overlay-handle');
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    const mounted = await mount(target, { name: 'part', use: loadCompiled(target, ir).Part });
    try {
      const handle = mounted.handle('part');
      const text = () => mounted.host.textContent ?? '';
      assert.equal(text().includes('Panel'), false, target);
      await mounted.run(() => handle.show());
      assert.equal(text().includes('Panel'), true, `${target} opened`);
      await mounted.run(() => handle.hide());
      assert.equal(text().includes('Panel'), false, `${target} closed`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('the layout of a panel follows its handles on every Web target', async (t) => {
  // A body with paint containment is the screen, so its box is the available region.
  const screen = window.document.body;
  screen.style.setProperty('contain', 'paint');
  const size = { clientWidth: 800, clientHeight: 1000 };
  for (const [name, value] of Object.entries(size))
    Object.defineProperty(screen, name, { configurable: true, value });
  t.after(() => {
    screen.style.removeProperty('contain');
    for (const name of Object.keys(size)) delete screen[name];
  });
  const ir = component('base/live-available-layout');
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    const mounted = await mount(target, { name: 'part', use: loadCompiled(target, ir).Part });
    try {
      const { style } = mounted.host.querySelector('section');
      assert.equal(style.height, '100px', target);
      assert.equal(style.top, '1000px', target);
      await mounted.run(() => mounted.handle('part').grow());
      assert.equal(style.height, '200px', target);
      assert.equal(style.top, '0px', target);
    } finally {
      await mounted.dispose();
    }
  }
});

test('standalone focusScope mounts and manages focus on every Web target', async () => {
  const ir = component('base/live-standalone-scope');
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    const mounted = await mount(target, { name: 'part', use: loadCompiled(target, ir).Part });
    try {
      const root = mounted.host.querySelector('div');
      assert.ok(root, target);
      assert.equal(mounted.host.querySelectorAll('span').length, 0, target);
      const buttons = root.querySelectorAll('button');
      assert.equal(buttons.length, 2, target);
      // happy-dom reports no default visibility or tabIndex for a button.
      for (const button of buttons) {
        button.style.visibility = 'visible';
        button.tabIndex = 0;
      }
      root.style.visibility = 'visible';
      const handle = mounted.handle('part');
      buttons[1].focus();
      await mounted.run(() => handle.activate());
      assert.equal(window.document.activeElement === buttons[0], true, `${target} activate`);
      await mounted.run(() => handle.deactivate());
      assert.equal(window.document.activeElement === buttons[1], true, `${target} restore`);
      // The entry counts at the activation, not when it changes.
      for (const [entry, focused] of [
        ['container', root],
        ['manual', buttons[1]],
        ['first', buttons[0]],
      ]) {
        await mounted.setProps({ entry });
        assert.equal(window.document.activeElement === buttons[1], true, `${target} ${entry}`);
        await mounted.run(() => handle.activate());
        assert.equal(window.document.activeElement === focused, true, `${target} at ${entry}`);
        await mounted.run(() => handle.deactivate());
      }
    } finally {
      await mounted.dispose();
    }
  }
});

test('a scope that opens enters at the part that asks for it', async () => {
  const [ir, entry] = ['base/live-standalone-scope', 'base/live-scope-entry'].map((id) =>
    component(id)
  );
  for (const target of Object.keys(webEmitters)) {
    const mounted = await mount(target, {
      name: 'part',
      use: loadCompiled(target, ir).Part,
      children: [{ name: 'entry', use: loadCompiled(target, entry).Part, children: ['Keep'] }],
    });
    try {
      const asks = mounted.host.querySelector('[data-pui-scope-entry]');
      assert.ok(asks, target);
      const root = mounted.host.querySelector('button').parentElement;
      for (const element of [root, asks, ...root.querySelectorAll('button')]) {
        element.style.visibility = 'visible';
        if (element !== root) element.tabIndex = 0;
      }
      await mounted.run(() => mounted.handle('part').activate());
      assert.equal(window.document.activeElement === asks, true, target);
    } finally {
      await mounted.dispose();
    }
  }
});
