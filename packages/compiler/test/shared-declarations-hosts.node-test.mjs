import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReactDeclaration } from '@proto.ui/compiler/targets/react';
import { emitVue2Declaration } from '@proto.ui/compiler/targets/vue2';
import { emitVue3Declaration } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponentsDeclaration } from '@proto.ui/compiler/targets/web-components';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { FIELD_PROBE, fieldProbe, OTP_PROBE, otpProbe } from './fixtures/field-probe.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const declarationEmitters = {
  react: emitReactDeclaration,
  vue2: emitVue2Declaration,
  vue3: emitVue3Declaration,
  'web-components': emitWebComponentsDeclaration,
};

function produce(part, publicName, sourceOverrides) {
  const fileName = `${repository}packages/prototypes/base/src/${part}.proto.ts`;
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [fileName],
      project: `${repository}tsconfig.json`,
      sourceOverrides,
    }),
    { fileName, publicName }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result;
}

const PARTS = {
  TooltipGroup: produce('tooltip/group', 'TooltipGroup'),
  TooltipRoot: produce('tooltip/root', 'TooltipRoot'),
  TooltipTrigger: produce('tooltip/trigger', 'TooltipTrigger'),
  TooltipContent: produce('tooltip/content', 'TooltipContent'),
  SwitchRoot: produce('switch/root', 'SwitchRoot'),
  SwitchThumb: produce('switch/thumb', 'SwitchThumb'),
  TabsRoot: produce('tabs/root', 'TabsRoot'),
  TabsList: produce('tabs/list', 'TabsList'),
  TabsTrigger: produce('tabs/trigger', 'TabsTrigger'),
};

/** Print each part as its own module, with one more module for each declaration they share. */
function compile(target, names, sources = PARTS) {
  const imports = {};
  for (const name of names) {
    const { component, declarations } = sources[name];
    const shared = new Map();
    for (const [id, site] of declarations) {
      const text = declarationEmitters[target](component, id);
      // Every part has to print the same module for one declaration.
      assert.equal(imports[site.name] ?? text, text);
      imports[site.name] = text;
      shared.set(id, `generated:${site.name}`);
    }
    imports[name] = emitters[target](component, { shared });
  }
  const files = Object.keys(imports);
  typecheckNativeModule(
    files.map((file) =>
      files.reduce(
        (text, name, i) =>
          text.replaceAll(`"generated:${name}"`, `"./native-${target}-${i}.generated"`),
        imports[file]
      )
    ),
    target
  );
  const parts = names.map((name) => `export { ${name} } from 'generated:${name}';`).join('\n');
  return { modules: { parts }, imports };
}

async function trace({ target }) {
  const consumer = window.consumer;
  const { createElement, createRoot, flushSync, createApp, h, Vue } = consumer;
  /** Mount `[part, inputs, ...children]`. */
  const mount = async (tree) => {
    let dispose;
    const host = document.body.appendChild(document.createElement('main'));
    if (target === 'react') {
      const make = ([part, inputs, ...children]) =>
        createElement(consumer[part] ?? part, inputs, ...children.map(make));
      const root = createRoot(host);
      flushSync(() => root.render(make(tree)));
      dispose = () => flushSync(() => root.unmount());
    } else if (target === 'vue3') {
      const make = ([part, inputs, ...children]) =>
        consumer[part]
          ? h(consumer[part], inputs, () => children.map(make))
          : h(part, inputs, children.map(make));
      const app = createApp({ render: () => make(tree) });
      app.mount(host);
      dispose = () => app.unmount();
    } else if (target === 'vue2') {
      const app = new Vue({
        render(create) {
          const make = ([part, props, ...children]) =>
            consumer[part]
              ? create(
                  consumer[part],
                  {
                    props,
                    on: Object.fromEntries(
                      Object.entries(props)
                        .filter(([name]) => name.startsWith('on'))
                        .map(([name, fn]) => [
                          name
                            .slice(2)
                            .replace(/(?!^)[A-Z]/g, '-$&')
                            .toLowerCase(),
                          fn,
                        ])
                    ),
                  },
                  children.map(make)
                )
              : create(part, { attrs: props }, children.map(make));
          return make(tree);
        },
      }).$mount(host.appendChild(document.createElement('div')));
      dispose = () => app.$destroy();
    } else {
      dispose = () => host.remove();
      const make = ([part, inputs, ...children]) => {
        const name = part.replace(/(?!^)[A-Z]/g, '-$&').toLowerCase();
        if (consumer[part] && !customElements.get(name))
          customElements.define(name, consumer[part]);
        const element = Object.assign(document.createElement(name), inputs);
        if (!consumer[part]) element.className = inputs.class;
        for (const [key, listen] of Object.entries(inputs).filter(([key]) => /^on[A-Z]/.test(key)))
          element.addEventListener(key[2].toLowerCase() + key.slice(3), (e) => listen(e.detail));
        element.append(...children.map(make));
        return element;
      };
      host.append(make(tree));
    }
    await settle();
    return { host, dispose };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
  const gesture = async (element, points) => {
    element.setPointerCapture = element.releasePointerCapture = () => {};
    element.hasPointerCapture = () => false;
    const types = ['pointerdown', ...points.slice(1).map(() => 'pointermove'), 'pointerup'];
    for (const [index, type] of types.entries()) {
      const [clientX, clientY] = points[Math.min(index, points.length - 1)];
      const init = { clientX, clientY, pointerId: 1, pointerType: 'mouse', isPrimary: true };
      element.dispatchEvent(new PointerEvent(type, { ...init, bubbles: true, composed: true }));
    }
    await settle();
  };
  const steps = {};
  if (consumer.OtpProbe) {
    const said = [];
    const { host, dispose } = await mount([
      'FieldProbe',
      {},
      ['FieldLabel', { id: 'code' }],
      [
        'OtpRoot',
        {
          length: 3,
          onValueChange: ({ value }) => said.push(value),
          onCompleted: ({ value }) => said.push(`complete ${value}`),
        },
        ['OtpControl', {}],
        ...[0, 1, 2].map((index) => ['OtpProbe', { index }]),
      ],
    ]);
    const editor = host.querySelector('input');
    const drawn = () =>
      [...host.querySelectorAll('span')]
        .map((slot) => slot.textContent)
        .filter((text) => /^.\*?$/.test(text))
        .join('');
    const at = {};
    const note = async (name) => {
      await settle();
      at[name] = [editor.value, drawn()];
    };
    const type = async (text, event = 'input') => {
      editor.value = text;
      editor.setSelectionRange(text.length, text.length);
      editor.dispatchEvent(
        event === 'input'
          ? new InputEvent(event, { bubbles: true, composed: true })
          : new CompositionEvent(event, { bubbles: true, composed: true })
      );
      await note(`${event} ${text}`);
    };
    await note('rest');
    const label = document.getElementById(editor.getAttribute('aria-labelledby'));
    for (const press of ['pointerdown', 'pointerup', 'click'])
      label.dispatchEvent(
        new PointerEvent(press, { bubbles: true, composed: true, button: 0, detail: 1 })
      );
    await note('focus');
    await type('1a');
    await type('123');
    editor.setSelectionRange(0, 2);
    await note('selected');
    await type('1239', 'compositionstart');
    await type('45', 'compositionend');
    editor.blur();
    await note('blur');
    const probe = host.querySelector('span').textContent.trim();
    dispose();
    host.remove();
    return {
      ...steps,
      ...at,
      said,
      probe,
      editor: [editor.maxLength, editor.autocomplete, editor.inputMode],
    };
  }
  if (consumer.NumberRoot) {
    const said = [];
    const { host, dispose } = await mount([
      'FieldProbe',
      {},
      [
        'NumberRoot',
        {
          defaultValue: 1234,
          min: null,
          max: 5000,
          locale: 'de-DE',
          onValueChange: ({ value }) => said.push(value),
          onValueCommit: ({ value }) => said.push(`commit ${value}`),
        },
        ['NumberControl', {}],
        ['NumberIncrement', {}],
      ],
    ]);
    const editor = host.querySelector('input');
    const at = {};
    const note = async (name) => {
      await settle();
      at[name] = [editor.value, editor.getAttribute('aria-valuenow'), said.splice(0).join(' ')];
    };
    const type = (text) => {
      editor.value = text;
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    };
    const key = (name) => {
      const event = new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      editor.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await note('rest');
    editor.focus();
    await settle();
    type('1,5');
    await note('typed');
    key('Enter');
    await note('Enter');
    type('1.2');
    await note('no number');
    editor.blur();
    await note('blur');
    editor.focus();
    await settle();
    const taken = ['ArrowUp', 'End', 'Home'].map(key);
    await note('keys');
    type('8');
    await settle();
    await gesture(host.querySelector('[role="button"]'), [[0, 0]]);
    await note('press');
    const range = ['role', 'aria-valuemin', 'aria-valuemax', 'aria-invalid'].map((name) =>
      editor.getAttribute(name)
    );
    dispose();
    host.remove();
    return { ...steps, ...at, taken, range };
  }
  if (consumer.FormRoot) {
    const said = [];
    const tell = (word) => (detail) => said.push([word, detail]);
    const field = (name, required, defaultValue) => [
      'FormField',
      { name, required },
      ['FieldControl', { defaultValue }],
    ];
    const { host, dispose } = await mount([
      'FormRoot',
      { onSubmit: tell('submit'), onInvalid: tell('invalid'), onReset: tell('reset') },
      field('name', true, ''),
      field('__proto__', false, 'x'),
      field('', false, 'nameless'),
      ['FormSubmit', {}, ['span', { class: 'send' }]],
      ['FormReset', {}, ['span', { class: 'clear' }]],
    ]);
    const editors = [...host.querySelectorAll('input')];
    const after = async (act) => {
      act?.();
      await settle();
      const heard = said
        .splice(0)
        .map(([word, { values, submissionId, names }]) =>
          [word, submissionId, names, values && Object.entries(values)].filter(
            (part) => part !== undefined
          )
        );
      return [
        heard,
        editors.map((editor) => editor.value),
        editors.indexOf(document.activeElement),
      ];
    };
    const enter = () =>
      editors[1].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })
      );
    const type = (text) => {
      editors[0].value = text;
      editors[0].dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    };
    const press = async (name) => {
      await gesture(host.querySelector(name), [[1, 1]]);
      host
        .querySelector(name)
        .dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }));
    };
    const at = {};
    at.rest = await after();
    editors[1].focus();
    at.refused = await after(enter);
    at.typed = await after(() => type('a'));
    editors[1].focus();
    at.sent = await after(enter);
    await press('.clear');
    at.cleared = await after();
    type('b');
    await settle();
    await press('.send');
    at.pressed = (await after())[0];
    dispose();
    host.remove();
    return { ...steps, ...at };
  }
  if (consumer.FieldRoot) {
    const said = [];
    const { host, dispose } = await mount([
      'FieldRoot',
      {
        required: true,
        minLength: 2,
        externalValidation: true,
        onValidationRequest: ({ requestId, value, reason }) => {
          said.push(`ask ${value} ${reason}`);
          globalThis.fieldRequest = requestId;
        },
        onValidityChange: ({ status, flags }) => said.push(`${status} ${flags}`),
      },
      ['FieldControl', { defaultValue: '' }],
      ['FieldError', {}],
      ['FieldValidity', {}],
    ]);
    const editor = host.querySelector('input');
    const at = {};
    const leave = async (text) => {
      editor.focus();
      await settle();
      if (text !== undefined) {
        editor.value = text;
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
        await settle();
      }
      editor.blur();
      await settle();
      at[`leave ${text}`] = [
        editor.ariaInvalid,
        editor.ariaBusy,
        host.textContent.trim(),
        said.splice(0).join(' '),
      ];
    };
    await settle();
    at.rest = [editor.required, editor.ariaInvalid, editor.ariaBusy, said.splice(0).join(' ')];
    await leave('');
    await leave('a');
    await leave('ab');
    await leave();
    dispose();
    host.remove();
    return { ...steps, ...at, ids: globalThis.fieldRequest.startsWith('field-') };
  }
  if (consumer.FieldProbe) {
    for (const [part, tag] of [
      ['FieldControl', 'input'],
      ['FieldTextarea', 'textarea'],
    ])
      for (const locked of [false, true]) {
        const { host, dispose } = await mount([
          'FieldProbe',
          { locked, longest: 9 },
          ['FieldLabel', { id: 'name' }],
          [part, { defaultValue: 'ab' }],
        ]);
        const editor = host.querySelector(tag);
        const label = document.getElementById(editor.getAttribute('aria-labelledby'));
        const lent = [editor.readOnly, editor.required, editor.maxLength, editor.ariaInvalid];
        for (const type of ['pointerdown', 'pointerup', 'click'])
          label.dispatchEvent(
            new PointerEvent(type, { bubbles: true, composed: true, button: 0, detail: 1 })
          );
        await settle();
        const focused = document.activeElement === editor;
        for (const type of ['input', 'change']) {
          editor.value = type;
          editor.dispatchEvent(new InputEvent(type, { bubbles: true, composed: true }));
          await settle();
        }
        editor.blur();
        await settle();
        steps[`${tag}${locked ? ' locked' : ''}`] = [
          ...lent,
          focused,
          host.querySelector('span').textContent.trim(),
        ];
        dispose();
        host.remove();
      }
    for (const [part, role] of [
      ['FieldCheckbox', 'checkbox'],
      ['FieldSwitch', 'switch'],
    ])
      for (const locked of [false, true]) {
        const { host, dispose } = await mount([
          'FieldProbe',
          { locked },
          ['FieldLabel', { id: 'choice' }],
          [part, {}],
        ]);
        const control = host.querySelector(`[role=${role}]`);
        const label = document.getElementById(control.getAttribute('aria-labelledby'));
        for (const type of ['pointerdown', 'pointerup', 'click'])
          label.dispatchEvent(
            new PointerEvent(type, { bubbles: true, composed: true, button: 0, detail: 1 })
          );
        await settle();
        const checked = [control.ariaChecked];
        const focused = document.activeElement === control;
        await gesture(control, [[1, 1]]);
        checked.push(control.ariaChecked);
        document.activeElement.blur();
        await settle();
        steps[`${role}${locked ? ' locked' : ''}`] = [
          control.ariaRequired,
          control.ariaInvalid,
          focused,
          ...checked,
          host.querySelector('span').textContent.trim(),
        ];
        dispose();
        host.remove();
      }
    return steps;
  }
  if (consumer.MenuRoot) {
    const said = [];
    const item = (value, textValue, to = said) => [
      'MenuItem',
      { value, textValue, onSelect: (row) => to.push(`select:${row.value}`) },
      ['span', { title: textValue }],
    ];
    const { host, dispose } = await mount([
      'MenuRoot',
      { onOpenChange: ({ open, reason }) => said.push(open ? 'open' : `closed:${reason}`) },
      ['MenuTrigger', {}],
      [
        'MenuContent',
        {},
        item('apple', 'Apple'),
        item('blueberry', 'Blueberry'),
        item('banana', 'Banana'),
        item('cherry', 'Cherry'),
      ],
    ]);
    const trigger = host.querySelector('[aria-haspopup]');
    const press = async (key) => {
      const at = document.activeElement;
      for (const type of ['keydown', 'keyup'])
        at.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
      await settle();
    };
    const row = () => document.activeElement.querySelector('span')?.title;
    trigger.focus();
    await press('ArrowUp');
    const last = row();
    await press('Escape');
    const escape = document.activeElement === trigger;
    await press('ArrowDown');
    const first = row();
    await press('ArrowDown');
    const next = row();
    await press('ArrowUp');
    await press('b');
    const letter = row();
    await press('a');
    const word = row();
    await press('Enter');
    const closed =
      document.activeElement === trigger && trigger.getAttribute('aria-expanded') === 'false';
    dispose();
    host.remove();
    steps.menu = { last, first, next, letter, word, escape, selected: said, closed };

    const spoken = [];
    const nested = await mount([
      'MenuRoot',
      { defaultOpen: true, onOpenChange: ({ reason }) => spoken.push(reason) },
      ['MenuTrigger', {}],
      [
        'MenuContent',
        {},
        ['MenuCheckbox', { value: 'grid', textValue: 'Grid' }, ['span', { title: 'Grid' }]],
        [
          'MenuRadioGroup',
          { defaultValue: 'a', onValueChange: ({ value }) => spoken.push(value) },
          ['MenuRadio', { value: 'a', textValue: 'Low' }, ['span', { title: 'Low' }]],
          ['MenuRadio', { value: 'b', textValue: 'High' }, ['span', { title: 'High' }]],
        ],
        [
          'MenuSub',
          { onOpenChange: ({ open, reason }) => spoken.push(`sub ${open}:${reason}`) },
          ['MenuSubTrigger', { value: 'more', textValue: 'More' }, ['span', { title: 'More' }]],
          ['MenuSubContent', {}, item('png', 'Png', spoken), item('svg', 'Svg', spoken)],
        ],
      ],
    ]);
    const checks = () =>
      [...document.querySelectorAll('[aria-checked]')].map((row) =>
        row.getAttribute('aria-checked')
      );
    for (const row of document.querySelectorAll('[aria-checked=false]')) row.click();
    await settle();
    const checked = checks();
    document.querySelector('[role=menuitem][aria-haspopup]').focus();
    await settle();
    const path = [];
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape', 'Enter']) {
      await press(key);
      path.push(row());
    }
    await press('Enter');
    const left = document.querySelectorAll('[role=menu]:not([hidden])').length;
    nested.dispose();
    nested.host.remove();
    steps.submenu = { checked, path, spoken, left };
    return steps;
  }
  if (consumer.SelectableRow) {
    for (const name of Object.keys(consumer).filter((key) => key.endsWith('Owner'))) {
      const { host, dispose } = await mount([
        name,
        {},
        ['PopoverTrigger', {}],
        ['PopoverContent', { enterDuration: 0, leaveDuration: 0 }, ['button', {}]],
      ]);
      const trigger = host.querySelector('[aria-haspopup]');
      const parent = trigger.parentElement;
      const logical = name === 'BaseOwner' || name === 'DuostrapOwner';
      const shape = logical
        ? target === 'vue2'
          ? parent.parentElement === host && parent.style.display === 'contents'
          : parent === host
        : parent.parentElement === host &&
          ['relative', 'inline-flex', 'min-w-0'].every((token) => parent.classList.contains(token));
      await gesture(trigger, [[1, 1]]);
      const panel = document.querySelector('[role=dialog]');
      const opened =
        panel &&
        !host.contains(panel) &&
        trigger.getAttribute('aria-expanded') === 'true' &&
        trigger.getAttribute('aria-controls') === panel.id;
      panel.querySelector('button').focus();
      document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
      await settle();
      const closed =
        panel.hidden &&
        document.activeElement === trigger &&
        trigger.getAttribute('aria-expanded') === 'false';
      dispose();
      host.remove();
      await settle();
      steps[name] = (shape && opened && closed && !document.body.childElementCount) || {
        shape,
        opened,
        closed,
      };
    }
    for (const disabled of [false, true]) {
      const events = [];
      const { host, dispose } = await mount([
        'SelectableRow',
        {
          itemKey: 'key',
          disabled,
          activatable: true,
          selected: true,
          onActivate: ({ value }) => events.push('activate-' + value),
          onSelectionChange: ({ value }) => events.push('select-' + value),
        },
        ['span', { role: 'gridcell' }],
        ['span', { role: 'gridcell' }],
      ]);
      host.setAttribute('role', 'grid');
      const row = host.querySelector('[role=row]');
      row.focus();
      await settle();
      const fire = () => {
        for (const key of [' ', 'Enter'])
          for (const type of ['keydown', 'keyup'])
            row.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
        row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      };
      fire();
      await settle();
      const structure =
        row.parentElement === host &&
        row.querySelectorAll(':scope > [role=gridcell]').length === 2 &&
        row.getAttribute('aria-selected') === 'true' &&
        (disabled ? row.getAttribute('aria-disabled') === 'true' : document.activeElement === row);
      const count = events.length;
      dispose();
      host.remove();
      fire();
      await settle();
      steps[disabled ? 'disabled' : 'active'] = {
        structure,
        events,
        clean: count === events.length,
      };
    }
    return steps;
  }
  if (consumer.PanelOwner) {
    for (const name of Object.keys(consumer).filter((name) => name.endsWith('Surface'))) {
      const tooltip = name.startsWith('Tooltip');
      const dialog = name.startsWith('Popover') || name.startsWith('DatePicker');
      const root = dialog ? 'PanelOwner' : tooltip ? 'TooltipRoot' : 'HoverCardRoot';
      const trigger = dialog ? 'PopoverTrigger' : tooltip ? 'TooltipTrigger' : 'HoverCardTrigger';
      const { host, dispose } = await mount([
        root,
        { defaultOpen: true },
        [trigger, {}],
        [name, {}],
      ]);
      const surface = [...document.querySelectorAll('body > div, body > span > div')].find(
        (node) => node.style.position === 'fixed'
      );
      const role = dialog ? 'dialog' : tooltip ? 'tooltip' : null;
      const open =
        !!surface &&
        surface.getAttribute('role') === role &&
        !surface.hidden &&
        !surface.classList.contains('hidden');
      dispose();
      host.remove();
      await settle();
      steps[name] = open && document.body.childElementCount === 0;
    }
    return steps;
  }
  if (consumer.SurfaceProbe) {
    let motion = 'no-preference';
    let notify;
    const preferenceSource = {
      get: () => motion,
      subscribe(_keys, callback) {
        notify = callback;
        return () => {
          notify = undefined;
        };
      },
    };
    const { host, dispose } = await mount(['SurfaceProbe', { preferenceSource }]);
    const panel = document.querySelector('[role=dialog]');
    steps.portal = !!panel && !host.contains(panel) && !panel.hidden;
    steps.motion = [panel.classList.contains('motion-off')];
    for (motion of ['reduce', 'no-preference']) {
      notify();
      await settle();
      steps.motion.push(panel.classList.contains('motion-off'));
    }
    dispose();
    host.remove();
    await settle();
    steps.disposed = !panel.isConnected && !notify;
    return steps;
  }
  if (consumer.TooltipRoot) {
    const { host, dispose } = await mount([
      'TooltipGroup',
      { openDelay: 0 },
      [
        'TooltipRoot',
        {},
        ['TooltipTrigger', {}],
        ['TooltipContent', { enterDuration: 0, leaveDuration: 0 }],
      ],
    ]);
    const trigger = host.querySelector('[tabindex]');
    Object.assign(trigger.style, {
      position: 'fixed',
      top: '100px',
      left: '100px',
      width: '48px',
      height: '24px',
    });
    const panel = () => document.querySelector('[role=tooltip]');
    const waitForPanel = async (visible) => {
      const deadline = performance.now() + 2000;
      while (performance.now() < deadline) {
        const node = panel();
        if (
          node &&
          host.contains(node) !== visible &&
          node.hidden !== visible &&
          node.classList.contains('hidden') !== visible &&
          trigger.hasAttribute('aria-describedby') === visible &&
          (!visible || node.style.position === 'fixed')
        )
          return;
        await settle();
      }
      throw new Error(`Tooltip 未在限时内${visible ? '打开' : '关闭'}`);
    };
    const enter = async () => {
      trigger.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
      await waitForPanel(true);
    };
    await enter();
    const content = panel();
    steps.portal = !!content && !host.contains(content);
    steps.description = !!content?.id && trigger.getAttribute('aria-describedby') === content.id;
    steps.anchored =
      content?.style.position === 'fixed' &&
      Math.abs(content.getBoundingClientRect().bottom - 96) < 1;
    steps.visible = content?.classList.contains('z-50') && !content.classList.contains('hidden');
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    );
    await waitForPanel(false);
    steps.closed =
      host.contains(content) &&
      content.hidden &&
      content.classList.contains('hidden') &&
      !trigger.hasAttribute('aria-describedby');
    trigger.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    await settle();
    await enter();
    steps.reopened =
      panel() === content &&
      !host.contains(content) &&
      !content.hidden &&
      !content.classList.contains('hidden');
    dispose();
    host.remove();
    await settle();
    steps.disposed = !document.querySelector('[role=tooltip],body > span');
    return steps;
  }
  const { host: tabs } = await mount([
    'TabsRoot',
    { defaultValue: 'a' },
    ['TabsList', {}, ['TabsTrigger', { value: 'a' }], ['TabsTrigger', { value: 'b' }]],
  ]);
  const selected = () =>
    [...tabs.querySelectorAll('[role=tab]')].map((tab) => tab.ariaSelected).join();
  steps.tabs = selected();
  await gesture(tabs.querySelectorAll('[role=tab]')[1], [[1, 1]]);
  steps['second tab pressed'] = selected();
  if (consumer.SwitchRoot) {
    const { host } = await mount(['SwitchRoot', { draggable: true }, ['SwitchThumb', {}]]);
    const root = host.querySelector('[role=switch]');
    const box = { display: 'block', boxSizing: 'border-box', padding: 0, border: 0 };
    Object.assign(root.style, box, { position: 'fixed', left: 0, top: 0, width: '100px' });
    Object.assign(root.firstElementChild.style, box, { width: '20px', height: '20px' });
    await settle();
    steps.switch = root.ariaChecked;
    await gesture(root, [
      [10, 10],
      [30, 10],
      [80, 10],
    ]);
    steps['thumb dragged'] = root.ariaChecked;
    await gesture(root, [[10, 10]]);
    steps['switch pressed'] = root.ariaChecked;
  }
  return steps;
}

test('parts compiled into separate modules share their Context and anatomy family', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const expected = { tabs: 'true,false', 'second tab pressed': 'false,true' };
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      // Web Components rejects the Switch root: its input `draggable` is an element property.
      const dragged = target !== 'web-components';
      const names = Object.keys(PARTS).filter(
        (name) => name.startsWith('Tabs') || (dragged && name.startsWith('Switch'))
      );
      const { modules, imports } = compile(target, names);
      assert.deepEqual(await inputTraces(browser, target, names, modules, trace, { imports }), {
        parts: {
          ...expected,
          ...(dragged && { switch: 'false', 'thumb dragged': 'true', 'switch pressed': 'false' }),
        },
      });
    });
});

test('浮层在实际 portal 节点上响应偏好并随所有者释放订阅', async (t) => {
  const fileName = `${repository}packages/compiler/test/surface-probe.proto.ts`;
  const source = `import {asAccessible, createAnatomyFamily, definePrototype, tw} from "@proto.ui/core/authoring";
    const family = createAnatomyFamily("probe", { roles: { root: {} } });
    export default definePrototype({name:"surface-probe", setup(def) {
      const props = def.props.define({open: {type:"boolean", default:true}});
      def.anatomy.claim(family, {role:"root"});
      asAccessible().role("dialog");
      const motion = def.meta.preference('preference.reducedMotion');
      def.rule({when: (read) => read.get(motion) === "reduce", style: tw("motion-off")});
      def.view.overlay({open: props.open, portal: true});
      def.view.presence({present: props.open, mode: "transition", duration: 0});
      return (view) => view.el("section", {}, []);
    }});`;
  const program = createProtoProgram({
    rootNames: [fileName],
    project: `${repository}tsconfig.json`,
    sourceOverrides: { [fileName]: source },
  });
  const probe = produceComponentIR(program, { fileName, publicName: 'SurfaceProbe' });
  assert.equal(probe.status, 'produced', JSON.stringify(probe.diagnostics));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const names = ['SurfaceProbe'];
      const { modules, imports } = compile(target, names, { SurfaceProbe: probe });
      assert.deepEqual(await inputTraces(browser, target, names, modules, trace, { imports }), {
        parts: { portal: true, motion: [false, true, false], disposed: true },
      });
    });
});

test('四个独立编译的 Tooltip 部件在 portal 内保留描述关系、锚点和键盘关闭', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const names = Object.keys(PARTS).filter((name) => name.startsWith('Tooltip'));
      const { modules, imports } = compile(target, names);
      assert.deepEqual(await inputTraces(browser, target, names, modules, trace, { imports }), {
        parts: {
          portal: true,
          description: true,
          anchored: true,
          visible: true,
          closed: true,
          reopened: true,
          disposed: true,
        },
      });
    });
});

test('五个设计族的浮层内容在三框架中投射到文档并随所有者移除', async (t) => {
  const files = {};
  const libraries = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'];
  for (const [prefix, part] of Object.entries({
    Tooltip: 'tooltip',
    HoverCard: 'hover-card',
    DatePicker: 'date-picker',
    Popover: 'popover',
  })) {
    for (const [index, library] of libraries.entries()) {
      files[`${prefix}${index}Surface`] =
        `${repository}packages/prototypes/${library}/src/${part}/content.proto.ts`;
    }
  }
  const expected = Object.fromEntries(Object.keys(files).map((name) => [name, true]));
  const base = `${repository}packages/prototypes/base/src`;
  files.HoverCardTrigger = `${base}/hover-card/trigger.proto.ts`;
  files.TooltipTrigger = `${base}/tooltip/trigger.proto.ts`;
  files.PopoverTrigger = `${base}/popover/trigger.proto.ts`;
  files.HoverCardRoot = `${base}/hover-card/root.proto.ts`;
  files.TooltipRoot = `${base}/tooltip/root.proto.ts`;
  files.PanelOwner = `${base}/popover/panel-owner.proto.ts`;
  // 独立的元素根验证浮层能力，避免依赖各框架对无元素根的支持。
  const program = createProtoProgram({
    rootNames: Object.values(files),
    project: `${repository}tsconfig.json`,
    sourceOverrides: {
      [files.PanelOwner]: `import {definePrototype} from "@proto.ui/core/authoring";
    import {asPopoverRoot} from "./root.proto";
    export default definePrototype({name:"panel-owner",setup(){asPopoverRoot();return (view) => view.el("div",{},[view.slot()]);}});`,
    },
  });
  await checkParts(t, program, files, expected);
});

test('五族 Popover 根的跨部件关闭和焦点恢复以及受控多单元格行', async (t) => {
  const base = `${repository}packages/prototypes/base/src`;
  const files = {
    PopoverTrigger: `${base}/popover/trigger.proto.ts`,
    PopoverContent: `${base}/popover/content.proto.ts`,
    SelectableRow: `${base}/selectable-row/root.proto.ts`,
  };
  const expected = {
    active: {
      structure: true,
      events: ['select-key', 'activate-key', 'activate-key'],
      clean: true,
    },
    disabled: { structure: true, events: [], clean: true },
  };
  for (const [prefix, library] of Object.entries({
    Base: 'base',
    Duostrap: 'duostrap',
    Brutalist: 'brutalist',
    Glass: 'liquid-glass',
    Shadcn: 'shadcn',
  })) {
    files[`${prefix}Owner`] =
      `${repository}packages/prototypes/${library}/src/popover/root.proto.ts`;
    expected[`${prefix}Owner`] = true;
  }
  const program = createProtoProgram({
    rootNames: Object.values(files),
    project: `${repository}tsconfig.json`,
  });
  await checkParts(t, program, files, expected);
});

test('a compiled menu moves the focus by key and letter, in and out of a submenu', async (t) => {
  const base = `${repository}packages/prototypes/base/src/dropdown`;
  const files = {
    MenuRoot: `${base}/root.proto.ts`,
    MenuTrigger: `${base}/trigger.proto.ts`,
    MenuContent: `${base}/content.proto.ts`,
    MenuItem: `${base}/item.proto.ts`,
    MenuCheckbox: `${base}/checkbox-item.proto.ts`,
    MenuRadioGroup: `${base}/radio-group.proto.ts`,
    MenuRadio: `${base}/radio-item.proto.ts`,
    MenuSub: `${base}/sub.proto.ts`,
    MenuSubTrigger: `${base}/sub-trigger.proto.ts`,
    MenuSubContent: `${base}/sub-content.proto.ts`,
  };
  const program = createProtoProgram({
    rootNames: Object.values(files),
    project: `${repository}tsconfig.json`,
  });
  await checkParts(t, program, files, {
    menu: {
      last: 'Cherry',
      first: 'Apple',
      next: 'Blueberry',
      letter: 'Blueberry',
      word: 'Banana',
      escape: true,
      selected: ['open', 'closed:escape', 'open', 'select:banana', 'closed:item.select'],
      closed: true,
    },
    submenu: {
      checked: ['true', 'false', 'true'],
      path: ['Png', 'Svg', 'More', 'Png', 'More', 'Png'],
      spoken: [
        'b',
        'sub true:arrow-right',
        'sub false:arrow-left',
        'sub true:arrow-right',
        'sub false:escape',
        'sub true:trigger',
        'select:png',
        'item.select',
      ],
      left: 0,
    },
  });
});

async function checkParts(t, program, files, expected) {
  const sources = {};
  for (const [publicName, fileName] of Object.entries(files)) {
    const result = produceComponentIR(program, { fileName, publicName });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    sources[publicName] = result;
  }
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of ['react', 'vue3', 'vue2'])
    await t.test(target, async () => {
      const names = Object.keys(files);
      const { modules, imports } = compile(target, names, sources);
      assert.deepEqual(await inputTraces(browser, target, names, modules, trace, { imports }), {
        parts: expected,
      });
    });
}

test('a one-time code is typed into one field and drawn by its slots', async (t) => {
  const overrides = {
    [repository + FIELD_PROBE]: fieldProbe,
    [repository + OTP_PROBE]: otpProbe,
  };
  const parts = {
    FieldProbe: produce('field/probe', 'FieldProbe', overrides),
    FieldLabel: produce('field/label', 'FieldLabel'),
    OtpRoot: produce('input-otp/root', 'OtpRoot'),
    OtpControl: produce('input-otp/control', 'OtpControl'),
    OtpProbe: produce('input-otp/probe', 'OtpProbe', overrides),
  };
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const names = Object.keys(parts);
      const { modules, imports } = compile(target, names, parts);
      assert.deepEqual(await inputTraces(browser, target, names, modules, trace, { imports }), {
        parts: {
          rest: ['', '___'],
          focus: ['', '_*__'],
          'input 1a': ['1', '1_*_'],
          'input 123': ['123', '123*'],
          selected: ['123', '1*2*3'],
          // A composition is no code yet, so its caret says nothing about the slots.
          'compositionstart 1239': ['1239', '123'],
          'compositionend 45': ['45', '45_*'],
          blur: ['45', '45_'],
          said: ['1', '123', 'complete 123', '45'],
          probe: 'input input compositionend blur',
          editor: [3, 'one-time-code', 'numeric'],
        },
      });
    });
});

test('a number is typed in its format, stepped by keys and committed once', async (t) => {
  const parts = {
    FieldProbe: produce('field/probe', 'FieldProbe', { [repository + FIELD_PROBE]: fieldProbe }),
    NumberRoot: produce('number-field/root', 'NumberRoot'),
    NumberControl: produce('number-field/control', 'NumberControl'),
    NumberIncrement: produce('number-field/increment', 'NumberIncrement'),
  };
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const names = Object.keys(parts);
      const { modules, imports } = compile(target, names, parts);
      assert.deepEqual(await inputTraces(browser, target, names, modules, trace, { imports }), {
        parts: {
          rest: ['1.234', '1234', ''],
          // The step is 1, so the number is a whole one while its text stays as typed.
          typed: ['1,5', '2', '2'],
          'Enter': ['2', '2', 'commit 2'],
          'no number': ['1.2', '2', ''],
          'blur': ['2', '2', 'commit 2'],
          'keys': ['5.000', '5000', '3 commit 3 5000 commit 5000'],
          'press': ['9', '9', '8 9 commit 9'],
          // Without a minimum Home belongs to the text.
          'taken': [true, true, false],
          'range': ['spinbutton', null, '5000', 'true'],
        },
      });
    });
});

test('a Field judges its control when it is left and asks the application', async (t) => {
  const parts = {
    FieldRoot: produce('field/root', 'FieldRoot'),
    FieldControl: produce('field/control', 'FieldControl'),
    FieldError: produce('field/error', 'FieldError'),
    FieldValidity: produce('field/validity', 'FieldValidity'),
  };
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const names = Object.keys(parts);
      const { modules, imports } = compile(target, names, parts);
      assert.deepEqual(await inputTraces(browser, target, names, modules, trace, { imports }), {
        parts: {
          rest: [true, 'false', 'false', ''],
          'leave ': ['true', 'false', 'This field is required.', 'invalid valueMissing'],
          'leave a': ['true', 'false', 'The value is too short.', 'invalid tooShort'],
          'leave ab': ['false', 'true', '', 'ask ab blur'],
          // Leaving once more asks again, and only the newest request counts.
          'leave undefined': ['false', 'true', '', 'ask ab blur'],
          ids: true,
        },
      });
    });
});

test('a Form gathers, refuses, submits and resets the values of its Fields', async (t) => {
  const parts = {
    FormRoot: produce('form/root', 'FormRoot'),
    FormField: produce('form/field', 'FormField'),
    FormSubmit: produce('form/submit', 'FormSubmit'),
    FormReset: produce('form/reset', 'FormReset'),
    FieldControl: produce('field/control', 'FieldControl'),
  };
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const names = Object.keys(parts);
      const { modules, imports } = compile(target, names, parts);
      const proto = ['__proto__', 'x'];
      assert.deepEqual(await inputTraces(browser, target, names, modules, trace, { imports }), {
        parts: {
          rest: [[], ['', 'x', 'nameless'], -1],
          // The first Field that has no valid value takes the focus.
          refused: [[['invalid', ['name']]], ['', 'x', 'nameless'], 0],
          typed: [[], ['a', 'x', 'nameless'], 0],
          sent: [[['submit', 2, [['name', 'a'], proto]]], ['a', 'x', 'nameless'], 1],
          cleared: [[['reset']], ['', 'x', 'nameless'], 1],
          pressed: [['submit', 3, [['name', 'b'], proto]]],
        },
      });
    });
});

test('a control takes the policy of its Field and reports to it', async (t) => {
  const overrides = { [repository + FIELD_PROBE]: fieldProbe };
  const parts = {
    FieldProbe: produce('field/probe', 'FieldProbe', overrides),
    FieldLabel: produce('field/label', 'FieldLabel'),
    FieldControl: produce('field/control', 'FieldControl'),
    FieldTextarea: produce('field/textarea', 'FieldTextarea'),
    FieldCheckbox: produce('field/checkbox', 'FieldCheckbox'),
    FieldSwitch: produce('field/switch', 'FieldSwitch'),
  };
  const choice = ['true', 'true', true, 'true', 'false', 'change change blur'];
  const fixed = ['true', 'true', true, 'false', 'false', 'blur'];
  const free = [false, true, 9, 'true', true, 'input change blur'];
  const locked = [true, true, 9, 'true', true, 'blur'];
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const names = Object.keys(parts);
      const { modules, imports } = compile(target, names, parts);
      assert.deepEqual(await inputTraces(browser, target, names, modules, trace, { imports }), {
        parts: {
          input: free,
          'input locked': locked,
          textarea: free,
          'textarea locked': locked,
          checkbox: choice,
          'checkbox locked': fixed,
          switch: choice,
          'switch locked': fixed,
        },
      });
    });
});
