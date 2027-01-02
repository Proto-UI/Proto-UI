import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { planMultiPartSharing } from '../src/multi-part.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { inputTraces } from './fixtures/input-consumer.mjs';

const repo = path.resolve(import.meta.dirname, '../../..');
const names = ['Root', 'Trigger', 'Content', 'Item', 'Value', 'Split', 'Ordinary'];
const splitFile = path.join(import.meta.dirname, '__split_surface.proto.ts');
const ordinaryFile = path.join(import.meta.dirname, '__ordinary_surface.proto.ts');
const overrides = {
  [splitFile]: `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name:'caller-split', setup(def) {
      const active=def.state.define<boolean>('active',{initialize:()=>false});
      def.expose.state('active',active);
      def.expose.action('toggle',def.action('toggle',run=>run.set(active,!run.get(active))));
      return r=>r.el('button',{},[r.get(active)?'Active':'Idle']);
    }});`,
  [ordinaryFile]: `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name:'caller-ordinary', setup:()=>r=>r.slot() });`,
};
function mount() {
  const classes = window.consumer;
  for (const name of ['Root', 'Trigger', 'Content', 'Item', 'Value', 'Split', 'Ordinary'])
    customElements.define('surface-test-' + name.toLowerCase(), classes[name]);
  const stylesheet = document.createElement('style');
  stylesheet.textContent =
    '[role=listbox]{display:block;background-color:var(--pui-test-background,transparent)}[role=option]{display:block;height:28px}';
  document.head.append(stylesheet);
  const ordinary = new classes.Ordinary();
  ordinary.style.setProperty('width', '123px', 'important');
  ordinary.textContent = 'Ordinary';
  const split = new classes.Split();
  const projection = ({ active }) => ({ color: active ? 'blue' : 'red' });
  split.setProps({
    surfaceClass: 'caller-class',
    surfaceStyle: {
      maxHeight: '125px !important',
      '--pui-accent': 'purple',
      overflowY: 'auto',
      color: 'green !important',
    },
    styleProjection: projection,
  });
  const host = document.body.appendChild(document.createElement('main'));
  const root = new classes.Root(),
    trigger = new classes.Trigger(),
    content = new classes.Content(),
    value = new classes.Value();
  root.defaultValue = 'alpha';
  trigger.accessibleLabel = 'Choose';
  value.placeholder = 'Pick';
  const contentProps = {
    position: 'popper',
    surfaceStyle: {
      maxHeight: '200px !important',
      overflowY: 'auto',
      '--pui-test-background': 'rgb(4, 5, 6)',
    },
  };
  content.setProps(contentProps);
  const options = [];
  for (let i = 0; i < 20; i++) {
    const item = new classes.Item();
    item.value = i === 0 ? 'alpha' : `item-${i}`;
    item.textValue = i === 0 ? 'Alpha' : `Item ${i}`;
    item.append(document.createTextNode(item.textValue));
    content.append(item);
    options.push(item);
  }
  trigger.append(value);
  root.append(trigger, content);
  host.append(ordinary, split, root);
  window.surfaceFixture = {
    host,
    ordinary,
    split,
    root,
    trigger,
    content,
    options,
    projection,
    contentProps,
  };
}

test('attribute-mode native WC applies caller style to normal split and retained portal roots without replacing them', async () => {
  const files = names
    .slice(0, 5)
    .map((name) =>
      path.join(repo, 'packages/prototypes/base/src/select', `${name.toLowerCase()}.proto.ts`)
    )
    .concat([splitFile, ordinaryFile]);
  const program = createProtoProgram({
    rootNames: files,
    project: path.join(repo, 'tsconfig.json'),
    sourceOverrides: overrides,
  });
  const inputs = files.map((fileName, index) => {
    const part = produceComponentIR(program, {
      fileName,
      publicName: names[index],
      exportName: index === 2 ? 'webRetainedSelectContent' : 'default',
    });
    assert.equal(part.status, 'produced', JSON.stringify(part.diagnostics));
    assert.deepEqual(part.diagnostics, []);
    return part;
  });
  const plan = await planMultiPartSharing(inputs, 'web-components', { pureFunctions: false });
  const imports = Object.fromEntries(plan.modules.map((module) => [module.specifier, module.text]));
  const source = names
    .map((name, i) => {
      imports[name] = emitWebComponents(inputs[i].component, {
        ...plan.parts[i],
        styleTokens: 'attribute',
        shared: new Map([...plan.parts[i].shared].map(([key, val]) => [key, `generated:${val}`])),
      });
      return `export { ${name} } from "generated:${name}";`;
    })
    .join('\n');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  try {
    await inputTraces(browser, 'web-components', names, { fixture: source }, mount, {
      imports,
      build: 'development',
      exercise: async (page) => {
        await page.waitForFunction(() => window.surfaceFixture.split.querySelector('button'));
        const initial = await page.evaluate(() => {
          const { ordinary, split } = window.surfaceFixture;
          const button = split.querySelector('button');
          button.focus();
          window.surfaceFixture.button = button;
          return {
            ordinaryWidth: ordinary.style.width,
            ordinaryPriority: ordinary.style.getPropertyPriority('width'),
            rootMax: button.style.maxHeight,
            priority: button.style.getPropertyPriority('max-height'),
            accent: button.style.getPropertyValue('--pui-accent'),
            projection: button.style.color,
            projectionPriority: button.style.getPropertyPriority('color'),
            ownerMax: split.style.maxHeight,
            focused: document.activeElement === button,
          };
        });
        assert.deepEqual(initial, {
          ordinaryWidth: '123px',
          ordinaryPriority: 'important',
          rootMax: '125px',
          priority: 'important',
          accent: 'purple',
          projection: 'red',
          projectionPriority: '',
          ownerMax: '',
          focused: true,
        });
        await page.evaluate(() => {
          const { split, projection } = window.surfaceFixture;
          split.toggle();
          split.setProps({
            styleProjection: projection,
            surfaceStyle: { '--pui-accent': 'teal', maxHeight: '90px' },
          });
        });
        await page.waitForFunction(() => {
          const { button } = window.surfaceFixture;
          return button.style.color === 'blue' && button.style.maxHeight === '90px';
        });
        assert.deepEqual(
          await page.evaluate(() => {
            const { button, split } = window.surfaceFixture;
            return [
              split.querySelector('button') === button,
              document.activeElement === button,
              button.style.getPropertyPriority('max-height'),
              button.style.getPropertyValue('--pui-accent'),
              button.style.overflowY,
              split.active,
            ];
          }),
          [true, true, '', 'teal', '', true]
        );
        const trigger = page.getByRole('combobox');
        await trigger.click();
        const panel = page.getByRole('listbox');
        await panel.waitFor();
        await page.waitForFunction(() => {
          const p = document.querySelector('[role=listbox]');
          return p?.getBoundingClientRect().height > 0 && p.style.maxHeight === '200px';
        });
        const first = await page.evaluate(() => {
          const p = document.querySelector('[role=listbox]');
          window.surfaceFixture.panel = p;
          const { content } = window.surfaceFixture;
          return {
            height: p.getBoundingClientRect().height,
            overflow: getComputedStyle(p).overflowY,
            scroll: p.scrollHeight > p.clientHeight,
            priority: p.style.getPropertyPriority('max-height'),
            theme: getComputedStyle(p).backgroundColor,
            outer: content.style.maxHeight,
            portaled: !content.contains(p),
          };
        });
        assert.ok(first.height <= 201, JSON.stringify(first));
        assert.deepEqual(
          { ...first, height: 0 },
          {
            height: 0,
            overflow: 'auto',
            scroll: true,
            priority: 'important',
            theme: 'rgb(4, 5, 6)',
            outer: '',
            portaled: true,
          }
        );
        await page.getByRole('option', { name: 'Item 1', exact: true }).click();
        await page.waitForFunction(
          () => document.querySelector('[role=combobox]').getAttribute('aria-expanded') === 'false'
        );
        await page.evaluate(() => {
          const { content } = window.surfaceFixture;
          content.setProps({
            position: 'popper',
            surfaceStyle: {
              maxHeight: '140px',
              overflowY: 'auto',
              '--pui-test-background': 'rgb(7, 8, 9)',
            },
          });
        });
        await trigger.click();
        await page.waitForFunction(() => {
          const p = document.querySelector('[role=listbox]');
          return p?.getBoundingClientRect().height > 0 && p.style.maxHeight === '140px';
        });
        assert.deepEqual(
          await page.evaluate(() => {
            const { panel, options } = window.surfaceFixture;
            const p = document.querySelector('[role=listbox]');
            return [
              p === panel,
              p.style.getPropertyPriority('max-height'),
              getComputedStyle(p).backgroundColor,
              p.getBoundingClientRect().height <= 141,
              options[1].querySelector('[role=option]')?.getAttribute('aria-selected') ??
                options[1].getAttribute('aria-selected'),
            ];
          }),
          [true, '', 'rgb(7, 8, 9)', true, 'true']
        );
        await page.evaluate(() => window.surfaceFixture.host.remove());
        await page.waitForFunction(() => {
          const { panel, button, ordinary } = window.surfaceFixture;
          return (
            !panel.isConnected &&
            !button.isConnected &&
            !panel.style.maxHeight &&
            !panel.style.getPropertyValue('--pui-test-background') &&
            !button.style.maxHeight &&
            !button.style.getPropertyValue('--pui-accent') &&
            ordinary.style.width === '123px'
          );
        });
      },
    });
  } finally {
    await browser.close();
  }
});
