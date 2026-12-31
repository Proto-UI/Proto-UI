import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { bundleInputConsumer, emitters, inputTraces } from './fixtures/input-consumer.mjs';

const source = new URL('./fixtures/authoring-overlay/overlay.proto.ts.txt', import.meta.url);
const settle = (page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
async function update(page, patch) {
  await page.evaluate((p) => window.update(p), patch);
  await settle(page);
}
const focus = (page) => page.evaluate(() => document.activeElement?.textContent);
const portals = (page) =>
  page.locator(
    'body > section.layer, body > span > section.layer, #destination > section.layer, #destination > span > section.layer'
  );
async function trace(page) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const key = async (k) => {
    await page.keyboard.press(k);
    await settle(page);
  };
  const edge = button('edge opener');
  await edge.evaluate((node) =>
    Object.assign(node.style, { position: 'fixed', bottom: '0px', right: '0px' })
  );
  assert.equal(await page.evaluate(() => window.sampleLog.length), 0);
  await edge.click();
  await settle(page);
  assert.equal(await focus(page), 'edge content');
  assert.equal(await portals(page).locator('i').textContent(), 'edge opener');
  const sample = await page.evaluate(() => window.sampleLog.at(-1));
  assert.equal(sample.placement, 'top');
  assert.equal(sample.anchored, true);
  assert.ok(sample.generation >= 1 && sample.revision >= 0);
  const box = await portals(page).boundingBox(),
    anchor = await edge.boundingBox();
  assert.ok(
    Math.abs(box.x - sample.x) < 1 &&
      Math.abs(box.y - sample.y) < 1 &&
      box.y + box.height <= anchor.y - 4
  );
  assert.ok(box.x + box.width <= page.viewportSize().width - 7);
  await edge.evaluate((n) => (n.style.bottom = '250px'));
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await settle(page);
  assert.equal(await page.evaluate(() => window.sampleLog.at(-1).placement), 'bottom');
  await key('Escape');
  assert.equal(await focus(page), 'edge opener');
  assert.equal(await portals(page).count(), 0);
  await update(page, { destination: 'destination', exitMs: 80 });
  await edge.click();
  await settle(page);
  assert.equal(await page.locator('#destination .layer').count(), 1);
  await page.locator('#outside').click();
  await settle(page);
  assert.ok((await page.locator('.reason').allTextContents()).includes('outside.press'));
  await page.waitForFunction(() => !document.querySelector('#destination .layer'));
  assert.equal(await portals(page).count(), 0);
  await update(page, { destination: '', exitMs: 0 });
  await edge.click();
  await settle(page);
  await page.locator('#outside').focus();
  await settle(page);
  assert.ok((await page.locator('.reason').allTextContents()).includes('focus.outside'));
  assert.equal(await portals(page).count(), 0);
  await button('outer opener').click();
  await settle(page);
  assert.equal(await focus(page), 'first');
  await key('Shift+Tab');
  assert.equal(await focus(page), 'last');
  await key('Tab');
  assert.equal(await focus(page), 'first');
  await page.locator('#outside').focus();
  assert.equal(await focus(page), 'first');
  await button('inner opener').click();
  await settle(page);
  assert.equal(await portals(page).count(), 2);
  assert.equal(await focus(page), 'inside');
  await button('inside').click();
  assert.equal(await portals(page).count(), 2);
  const labels = await portals(page).locator('i').allTextContents();
  assert.deepEqual(labels, ['outer opener', 'inner opener']);
  await update(page, { caption: 'renamed opener' });
  assert.equal((await portals(page).locator('i').allTextContents())[0], 'renamed opener');
  await key('Escape');
  assert.equal(await portals(page).count(), 1);
  assert.equal(await focus(page), 'inner opener');
  await key('Escape');
  assert.equal(await portals(page).count(), 0);
  assert.equal(await focus(page), 'renamed opener');
  await button('renamed opener').click();
  await settle(page);
  await button('inner opener').click();
  await settle(page);
  // A real outside press also moves focus. Its default action belongs to the child's dismissal.
  await update(page, { focusDismiss: true });
  await page.locator('#outside').click();
  await settle(page);
  assert.equal(await portals(page).count(), 1);
  assert.equal(await portals(page).locator('.reason').textContent(), 'outside.press');
  await button('inner opener').click();
  await settle(page);
  await update(page, { focusDismiss: false, identity: 1 });
  assert.equal(await portals(page).count(), 1);
  assert.equal(await focus(page), 'first');
  await button('inner opener').click();
  await settle(page);
  await button('inner opener').evaluate((node) => {
    node.disabled = true;
  });
  await key('Escape');
  assert.equal(await portals(page).count(), 1);
  assert.equal(await focus(page), 'first');
  await key('Escape');
  assert.equal(await portals(page).count(), 0);
  for (const [query, match] of [
    ['cafe', 'Café'],
    ['creme', 'Crème Brûlée'],
    ['file', 'ﬁle'],
  ]) {
    await update(page, { query });
    assert.deepEqual(await page.locator('.match').allTextContents(), [match]);
  }
  await edge.click();
  await settle(page);
  await page.evaluate(() => window.dispose());
  await settle(page);
  assert.equal(await portals(page).count(), 0);
  assert.equal(await page.locator('body > span,#destination > span').count(), 0);
}
test('portals retain logical ancestry and arbitrate nested focus, dismissal and filtering', async (t) => {
  const r = authoredSource(source, 'Layers');
  assert.equal(r.status, 'produced', JSON.stringify(r.diagnostics));
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-overlay-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const host of Object.keys(emitters))
    await t.test(host, async () => {
      const content = await bundleInputConsumer(
        path.join(dir, host),
        host,
        r.component,
        host === 'react' ? 'overlay-client.tsx' : 'overlay-client.ts',
        'shared/overlay.ts'
      );
      const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
      page.setDefaultTimeout(3500);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
      try {
        await page.setContent(
          '<style>.layer{width:180px;min-height:40px;background:white}</style><main id="app"></main><div id="destination"></div><button id="outside">outside</button>'
        );
        await page.addScriptTag({ content });
        await settle(page);
        assert.deepEqual(errors, []);
        await trace(page);
        assert.deepEqual(errors, []);
      } catch (error) {
        if (errors.length)
          throw new AggregateError([error, ...errors], String(error) + ' ' + errors.join('\n'));
        throw error;
      } finally {
        await page.close();
      }
    });
});

test('focus policies, absolute point placement and opt-in dismissal follow the committed view', async (t) => {
  const bundle = await build({
    stdin: {
      contents: `export { OverlaySurface } from './src/support/overlay.ts';
                 export { ViewGeometry } from './src/support/view-geometry.ts';`,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'focusSupport',
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  t.after(() => page.close());
  await page.setContent(
    '<button id="prior">previous</button><button id="trigger">trigger</button><div id="owner" style="position:relative;left:43px;top:17px;border:2px solid;width:400px;height:200px"><section style="width:40px;height:20px"><button>first</button></section></div>'
  );
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const traces = await page.evaluate(() => {
    const { OverlaySurface, ViewGeometry } = window.focusSupport;
    const owner = document.getElementById('owner'),
      trigger = document.getElementById('trigger'),
      prior = document.getElementById('prior'),
      root = owner.querySelector('section');
    const focus = () =>
      document.activeElement === root ? 'container' : document.activeElement.textContent;
    return [
      ['manual', 'previous'],
      ['container', 'previous'],
      ['container', 'none'],
    ].map(([entry, restore]) => {
      const geometry = new ViewGeometry(),
        surface = new OverlaySurface(),
        life = new AbortController();
      const reasons = [],
        samples = [];
      const inputs = {
        open: true,
        shown: true,
        portal: false,
        scope: { entry, restore },
        boundary: {},
        position: { x: 100, y: 90, strategy: 'absolute', align: 'center', placement: 'bottom' },
      };
      prior.focus();
      geometry.attach(root, life.signal);
      surface.attach(
        geometry,
        root,
        owner,
        life.signal,
        () => inputs,
        { trigger: () => [trigger] },
        (r) => reasons.push(r),
        (s) => samples.push(s)
      );
      geometry.publish(1);
      surface.project();
      const before = [focus(), samples.length];
      geometry.commit(1);
      const after = focus(),
        rect = root.getBoundingClientRect(),
        point = [rect.left, rect.top, samples[0].generation, samples[0].revision];
      prior.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
      prior.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      prior.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      trigger.focus();
      inputs.open = false;
      inputs.shown = false;
      surface.project();
      const restored = focus();
      life.abort();
      return { before, after, point, restored, reasons };
    });
  });
  for (const [index, trace] of traces.entries()) {
    assert.deepEqual(trace.before, ['previous', 0]);
    assert.equal(trace.after, index === 0 ? 'previous' : 'container');
    assert.deepEqual(trace.point, [80, 90, 1, 1]);
    assert.equal(trace.restored, index === 2 ? 'trigger' : 'previous');
    assert.deepEqual(trace.reasons, []);
  }
});

test('独立焦点观察只接受当前外部目标并在卸载时释放监听器', async (t) => {
  const fileName = fileURLToPath(source);
  const probe = `import {definePrototype,text} from "@proto.ui/core/authoring";
    export default definePrototype({name:"focus-probe",setup(def){
      const count = def.state.define<number>("count",{ initialize:()=>0 });
      def.view.boundary({onFocusOutside:def.action("left",run=>{run.set(count,run.get(count)+1);})});
      return r=>r.el("section",{},[r.el("button",{},["one"]),r.el("button",{},["two"]),r.el("span",{},[text.fromNumber(r.get(count))])]);
    }});`;
  const produce = (text) => {
    const program = createProtoProgram({
      rootNames: [fileName],
      project: fileURLToPath(new URL('tsconfig.json', source)),
      sourceOverrides: { [fileName]: text },
    });
    const result = produceComponentIR(program, { fileName, publicName: 'FocusProbe' });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result.component;
  };
  const ir = produce(probe);
  const cap = ir.capabilities.find((c) => c.kind === 'boundary');
  assert.equal(cap.meta.observation, 'focus.move');
  assert.match(emitGpui(ir), /p::dismissal::focus_outside\(/);
  assert.throws(() => emitFlutter(ir), /boundary metadata observation/);
  const invalid = structuredClone(ir);
  invalid.capabilities
    .find((c) => c.kind === 'boundary')
    .inputs.push({ name: 'closeOnEscape', fn: 'bad', source: cap.source });
  assert.throws(() => validateComponent(invalid), /excludes dismissal inputs/);
  const slot = { ...ir, view: { kind: 'slot', children: [], source: ir.view.source } };
  assert.throws(() => validateComponent(slot), /Presentation capability requires element root/);
  const payload = structuredClone(ir);
  payload.behaviors
    .find((fn) => fn.binding.id === cap.callback)
    .params.push({
      id: 'unexpected',
      name: 'unexpected',
      type: 'text',
      source: cap.source,
    });
  assert.throws(() => validateComponent(payload), /takes no arguments here/);
  const composite = produce(
    probe
      .replace(
        'definePrototype,text',
        'definePrototype,text,asFocusable,asAccessible,createAnatomyFamily'
      )
      .replace(
        'export default',
        `const family = createAnatomyFamily("focus-probe", {roles:{root:{}}}); export default`
      )
      .replace(
        'const count',
        `def.anatomy.claim(family, {role:"root"}); asFocusable(); asAccessible().role("group"); const count`
      )
  );
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters))
    await t.test(target, async () => {
      typecheckNativeModule([emit(ir)], target);
      const authored = emit(composite);
      typecheckNativeModule([authored], target);
      const { authored: steps } = await inputTraces(
        browser,
        target,
        'FocusProbe',
        { authored },
        async ({ target }) => {
          const {
            authored: Probe,
            createElement,
            createRoot,
            flushSync,
            createApp,
            Vue,
          } = window.consumer;
          const signals = [];
          const listen = document.addEventListener.bind(document);
          document.addEventListener = (type, listener, options) => {
            if (type === 'focusin' && options?.signal) signals.push(options.signal);
            listen(type, listener, options);
          };
          const host = document.body.appendChild(document.createElement('main'));
          const outside = document.body.appendChild(document.createElement('button'));
          const settle = () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          let dispose;
          if (target === 'react') {
            const root = createRoot(host);
            flushSync(() => root.render(createElement(Probe)));
            dispose = () => flushSync(() => root.unmount());
          } else if (target === 'vue3') {
            const app = createApp(Probe);
            app.mount(host);
            dispose = () => app.unmount();
          } else if (target === 'vue2') {
            const app = new Vue({ render: (h) => h(Probe) }).$mount(
              host.appendChild(document.createElement('div'))
            );
            dispose = () => app.$destroy();
          } else {
            customElements.define('focus-probe', Probe);
            host.append(document.createElement('focus-probe'));
            dispose = () => host.remove();
          }
          await settle();
          const [one, two] = host.querySelectorAll('button');
          const read = () => host.querySelector('span').textContent;
          one.focus();
          two.focus();
          outside.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
          await settle();
          const counts = [read()];
          outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          outside.focus();
          await settle();
          counts.push(read());
          outside.focus();
          await settle();
          counts.push(read());
          one.focus();
          outside.focus();
          await settle();
          counts.push(read());
          dispose();
          host.remove();
          await settle();
          document.body.appendChild(document.createElement('button')).focus();
          await settle();
          return {
            counts,
            released: signals.length > 0 && signals.every((signal) => signal.aborted),
          };
        }
      );
      assert.deepEqual(steps, { counts: ['0', '1', '1', '2'], released: true });
    });
});

test('无关闭策略的焦点观察跟随同一所有者实时注册的触发器和锚点', async (t) => {
  const fileName = fileURLToPath(source);
  const probe = `import {createAnatomyFamily,definePrototype,text} from "@proto.ui/core/authoring";
    const family = createAnatomyFamily("regions",{roles:{root:{},trigger:{},anchor:{},content:{}}});
    export const Group = definePrototype({name:"region-group",setup(def){
      def.anatomy.claim(family,{role:"root"});
      return v=>v.el("div",{},[v.slot()]);
    }});
    export const Trigger = definePrototype({name:"region-trigger",setup(def){
      def.anatomy.claim(family,{role:"trigger"});
      return v=>v.el("button",{},["trigger"]);
    }});
    export const Anchor = definePrototype({name:"region-anchor",setup(def){
      def.anatomy.claim(family,{role:"anchor"});
      return v=>v.el("button",{},["anchor"]);
    }});
    export const Content = definePrototype({name:"region-content",setup(def){
      const p = def.props.define({open:{type:"boolean",default:true}});
      const count = def.state.define<number>("count",{initialize:()=>0});
      def.anatomy.claim(family,{role:"content"});
      def.view.overlay({open:p.open,portal:true,family,trigger:"trigger",anchor:"anchor"});
      def.view.presence({present:p.open});
      def.view.boundary({onFocusOutside:def.action("left",run=>run.set(count,run.get(count)+1))});
      return v=>v.el("section",{},[v.el("button",{},["inside"]),v.el("span",{},[text.fromNumber(v.get(count))])]);
    }});
    export default definePrototype({name:"region-example",setup(){return v=>v.el("div",{},[
      v.child(Group,{key:"g",props:{}}),v.child(Trigger,{key:"t",props:{}}),
      v.child(Anchor,{key:"a",props:{}}),v.child(Content,{key:"c",props:{}})
    ]);}});`;
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const withPresence of [false, true]) {
    const sourceText = withPresence
      ? probe
      : probe.replace('def.view.presence({present:p.open});', '');
    const program = createProtoProgram({
      rootNames: [fileName],
      project: fileURLToPath(new URL('tsconfig.json', source)),
      sourceOverrides: { [fileName]: sourceText },
    });
    const result = produceComponentIR(program, { fileName, publicName: 'Regions' });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    for (const [target, emit] of Object.entries(emitters))
      await t.test(`${target} ${withPresence ? '带 presence' : '仅 overlay'}`, async () => {
        const authored = emit(result.component);
        typecheckNativeModule([authored], target);
        const { authored: steps } = await inputTraces(
          browser,
          target,
          ['Group', 'Trigger', 'Anchor', 'Content'],
          { authored },
          async ({ target }) => {
            const {
              Group,
              Trigger,
              Anchor,
              Content,
              createElement,
              createRoot,
              flushSync,
              createApp,
              h,
              ref,
              Vue,
            } = window.consumer;
            const host = document.body.appendChild(document.createElement('main'));
            const outside = document.body.appendChild(document.createElement('button'));
            const settle = () =>
              new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const signals = [];
            const listen = document.addEventListener.bind(document);
            document.addEventListener = (type, listener, options) => {
              if (type === 'focusin' && options?.signal) signals.push(options.signal);
              listen(type, listener, options);
            };
            let render, dispose;
            const children = (make, key) => [
              make(Content, { key: 'content' }),
              ...(key ? [make(Trigger, { key: 't' + key }), make(Anchor, { key: 'a' + key })] : []),
            ];
            if (target === 'react') {
              const app = createRoot(host);
              render = (key) =>
                flushSync(() =>
                  app.render(createElement(Group, null, ...children(createElement, key)))
                );
              dispose = () => flushSync(() => app.unmount());
            } else if (target === 'vue3') {
              const key = ref(1);
              const app = createApp({
                setup: () => () => h(Group, null, () => children(h, key.value)),
              });
              app.mount(host);
              render = (value) => {
                key.value = value;
              };
              dispose = () => app.unmount();
            } else if (target === 'vue2') {
              const app = new Vue({
                data: () => ({ epoch: 1 }),
                render(make) {
                  return make(Group, children(make, this.epoch));
                },
              }).$mount(host.appendChild(document.createElement('div')));
              render = (value) => {
                app.epoch = value;
              };
              dispose = () => app.$destroy();
            } else {
              for (const [name, part] of Object.entries({ Group, Trigger, Anchor, Content }))
                customElements.define('region-' + name.toLowerCase(), part);
              const group = new Group();
              group.append(new Content());
              host.append(group);
              let parts = [];
              render = (key) => {
                for (const part of parts) part.remove();
                parts = key ? [new Trigger(), new Anchor()] : [];
                group.append(...parts);
              };
              dispose = () => host.remove();
            }
            render(1);
            await settle();
            const content = document.querySelector('section');
            const inside = content.querySelector('button');
            const counts = [];
            async function focus(button) {
              button.focus();
              await settle();
              if (document.activeElement !== button) throw new Error('focus did not move');
              counts.push(content.querySelector('span').textContent);
            }
            const [trigger, anchor] = host.querySelectorAll('button');
            await focus(inside);
            await focus(trigger);
            await focus(anchor);
            await focus(outside);
            render(0);
            await settle();
            document.body.append(trigger, anchor);
            await focus(trigger);
            await focus(anchor);
            render(2);
            await settle();
            const [nextTrigger, nextAnchor] = host.querySelectorAll('button');
            await focus(nextTrigger);
            await focus(nextAnchor);
            await focus(inside);
            await focus(outside);
            dispose();
            host.remove();
            await settle();
            trigger.focus();
            await settle();
            return {
              counts,
              released: signals.length > 0 && signals.every((signal) => signal.aborted),
            };
          }
        );
        assert.deepEqual(steps, {
          counts: ['0', '0', '0', '1', '2', '3', '3', '3', '3', '4'],
          released: true,
        });
      });
  }
});

test('focus observation keeps the original stack owner in both the mounting and parent realm', async (t) => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
      contents: `import { OverlaySurface, observeFocusOutside } from './src/support/overlay.ts';
        import { ViewGeometry } from '@proto.ui/module-positioning/web';
        window.support = { OverlaySurface, observeFocusOutside, ViewGeometry };`,
    },
    write: false,
    bundle: true,
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  for (const frame of [false, true]) {
    const trace = await page.evaluate((frame) => {
      const { OverlaySurface, observeFocusOutside, ViewGeometry } = window.support;
      const iframe = frame && document.body.appendChild(document.createElement('iframe'));
      const doc = frame ? iframe.contentDocument : document;
      const add = (tag) => doc.body.appendChild(doc.createElement(tag));
      const steps = [];
      const observe = (name, stacked) => {
        const life = new AbortController();
        const root = add('div');
        const inside = root.appendChild(doc.createElement('button'));
        const trigger = add('button');
        const regions = { trigger: () => [trigger] };
        observeFocusOutside(
          root,
          life.signal,
          () => {
            steps.push(name);
            if (name === 'top') life.abort();
          },
          regions
        );
        return {
          inside,
          trigger,
          life,
          open() {
            if (!stacked) return;
            const geometry = new ViewGeometry();
            geometry.attach(root, life.signal);
            const surface = new OverlaySurface();
            surface.attach(
              geometry,
              root,
              add('div'),
              life.signal,
              () => ({ open: true, shown: true }),
              regions
            );
            geometry.publish(1);
            geometry.commit(1);
          },
        };
      };
      // Mount listeners in reverse stack order. A synchronous unmount must
      // not transfer the same focusin sample to the newly exposed owner.
      const top = observe('top', true);
      const lower = observe('lower', true);
      const standalone = observe('standalone', false);
      lower.open();
      top.open();
      top.inside.focus();
      top.trigger.focus();
      add('button').focus();
      lower.inside.focus();
      add('button').focus();
      lower.life.abort();
      standalone.life.abort();
      add('button').focus();
      if (iframe) iframe.remove();
      return steps;
    }, frame);
    assert.deepEqual(
      trace,
      ['standalone', 'standalone', 'top', 'standalone', 'standalone', 'lower', 'standalone'],
      frame ? 'same-origin iframe' : 'parent document'
    );
  }
  const adopted = await page.evaluate(async () => {
    const { OverlaySurface, observeFocusOutside, ViewGeometry } = window.support;
    const iframe = document.body.appendChild(document.createElement('iframe'));
    const doc = iframe.contentDocument;
    const life = new AbortController();
    const owner = document.body.appendChild(document.createElement('div'));
    const root = owner.appendChild(document.createElement('section'));
    const inside = root.appendChild(document.createElement('button'));
    const geometry = new ViewGeometry();
    const surface = new OverlaySurface();
    let single = 0,
      layer = 0;
    observeFocusOutside(owner, life.signal, () => single++);
    observeFocusOutside(root, life.signal, () => layer++);
    geometry.attach(root, life.signal);
    surface.attach(
      geometry,
      root,
      owner,
      life.signal,
      () => ({ open: true, shown: true, portal: false }),
      {}
    );
    const trace = [];
    const outside = (document) => {
      document.body.appendChild(document.createElement('button')).focus();
      trace.push([single, layer]);
    };
    geometry.publish(1);
    geometry.commit(1);
    outside(document);
    doc.body.append(owner);
    geometry.publish(2);
    geometry.commit(2);
    // 同步提交后即可向迁移后的层投递，不依赖 MutationObserver 的下一轮通知。
    owner.appendChild(doc.createElement('button')).focus();
    trace.push([single, layer]);
    await Promise.resolve();
    outside(document);
    inside.focus();
    outside(doc);
    document.body.append(owner);
    geometry.publish(3);
    geometry.commit(3);
    await Promise.resolve();
    outside(doc);
    outside(document);
    life.abort();
    outside(document);
    iframe.remove();
    return trace;
  });
  assert.deepEqual(adopted, [
    [1, 1],
    [1, 2],
    [1, 2],
    [2, 3],
    [2, 3],
    [3, 4],
    [3, 4],
  ]);
});

test('焦点采样在当前文档按浮层仲裁，独立观察不参与栈', async (t) => {
  const fileName = fileURLToPath(source);
  const part = (
    name,
    overlay
  ) => `export const ${name} = definePrototype({name:"${name.toLowerCase()}",setup(def){
    const count = def.state.define<number>("count",{initialize:()=>0});
    ${overlay}
    def.view.boundary({onFocusOutside:def.action("left",run=>run.set(count,run.get(count)+1))});
    return v=>v.el("section",{},[v.el("button",{},["inside"]),v.el("span",{},[text.fromNumber(v.get(count))])]);
  }});`;
  const probe = `import {definePrototype,text} from "@proto.ui/core/authoring";
    ${part('Standalone', '')}
    ${part(
      'Layer',
      `const p = def.props.define({open:{type:"boolean",default:true}});
                     def.view.overlay({open:p.open,portal:false});`
    )}
    export const Portal = definePrototype({name:"portal-child", setup(def){
      const p = def.props.define({open:{type:"boolean",default:true}});
      def.view.overlay({open:p.open,portal:true});
      return v=>v.el("button",{},["portal"]);
    }});
    export default definePrototype({name:"example",setup(){return v=>v.el("div",{},[
      v.child(Standalone,{key:"s",props:{}}),v.child(Layer,{key:"l",props:{}}),v.child(Portal,{key:"p",props:{}})
    ]);}});`;
  const program = createProtoProgram({
    rootNames: [fileName],
    project: fileURLToPath(new URL('tsconfig.json', source)),
    sourceOverrides: { [fileName]: probe },
  });
  const result = produceComponentIR(program, { fileName, publicName: 'Observers' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters)) {
    const authored = emit(result.component);
    typecheckNativeModule([authored], target);
    const { authored: steps } = await inputTraces(
      browser,
      target,
      ['Standalone', 'Layer', 'Portal'],
      { authored },
      async ({ target }) => {
        const { Standalone, Layer, Portal, createElement, createRoot, flushSync, createApp, Vue } =
          window.consumer;
        if (target === 'web-components') {
          customElements.define('trace-standalone', Standalone);
          customElements.define('trace-layer', Layer);
          customElements.define('trace-portal', Portal);
        }
        const settle = () =>
          new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        async function mount(doc, Part, parent = doc.body) {
          const host = parent.appendChild(doc.createElement('main'));
          let dispose;
          if (target === 'react') {
            const app = createRoot(host);
            flushSync(() => app.render(createElement(Part)));
            dispose = () => flushSync(() => app.unmount());
          } else if (target === 'vue3') {
            const app = createApp(Part);
            app.mount(host);
            dispose = () => app.unmount();
          } else if (target === 'vue2') {
            const app = new Vue({ render: (h) => h(Part) }).$mount(
              host.appendChild(doc.createElement('div'))
            );
            dispose = () => app.$destroy();
          } else {
            host.append(new Part());
            dispose = () => host.remove();
          }
          await settle();
          const node =
            Part === Portal
              ? [...doc.querySelectorAll('button')].find((el) => el.textContent === 'portal')
              : host.querySelector('section');
          return {
            node,
            read: () => Number(node.querySelector('span').textContent),
            remove: async () => {
              dispose();
              host.remove();
              await settle();
            },
          };
        }
        async function outside(doc) {
          const button = doc.body.appendChild(doc.createElement('button'));
          button.focus();
          await settle();
          if (doc.activeElement !== button) throw new Error('focus did not move');
        }
        async function run(doc) {
          const single = await mount(doc, Standalone);
          const linked = doc.body.appendChild(doc.createElement('button'));
          linked[Symbol.for('@proto.ui/adapter-base/__proto_parent_instance')] = single.node;
          const shadowHost = single.node.appendChild(doc.createElement('div'));
          const deep = shadowHost
            .attachShadow({ mode: 'open' })
            .appendChild(doc.createElement('button'));
          deep.focus();
          if (doc.activeElement !== shadowHost || shadowHost.shadowRoot.activeElement !== deep)
            throw new Error('shadow focus did not move');
          linked.focus();
          if (doc.activeElement !== linked) throw new Error('linked focus did not move');
          await settle();
          const proof = [single.read()];
          await outside(doc);
          proof.push(single.read());
          const lower = await mount(doc, Layer);
          const upper = await mount(doc, Layer);
          await outside(doc);
          const stack = [[lower.read(), upper.read(), single.read()]];
          const press = (type) =>
            doc.activeElement.dispatchEvent(
              new doc.defaultView.PointerEvent(type, { bubbles: true })
            );
          press('pointerdown');
          await upper.remove();
          await outside(doc);
          stack.push([lower.read(), single.read()]);
          press('pointerup');
          await outside(doc);
          stack.push([lower.read(), single.read()]);
          const replacement = await mount(doc, Layer);
          await outside(doc);
          stack.push([lower.read(), replacement.read(), single.read()]);
          await lower.remove();
          await outside(doc);
          stack.push([replacement.read(), single.read()]);
          await replacement.remove();
          await outside(doc);
          stack.push([single.read()]);
          const child = await mount(doc, Portal, single.node);
          const button = child.node;
          button.focus();
          await settle();
          if (doc.activeElement !== button || single.node.contains(button))
            throw new Error('portal focus did not move');
          const portal = [single.read()];
          await child.remove();
          doc.body.append(child.node);
          button.focus();
          await settle();
          if (doc.activeElement !== button) throw new Error('retired portal did not take focus');
          portal.push(single.read());
          child.node.remove();
          await single.remove();
          await outside(doc);
          return { proof, stack, portal };
        }
        const local = await run(document);
        const frame = document.body.appendChild(document.createElement('iframe'));
        const foreign = await run(frame.contentDocument);
        frame.remove();
        return { local, foreign };
      }
    );
    for (const where of ['local', 'foreign'])
      await t.test(`${target} ${where}`, () => {
        assert.deepEqual(steps[where].portal, [7, 8]);
        assert.deepEqual(steps[where].proof, [0, 1]);
        assert.deepEqual(steps[where].stack, [[0, 1, 2], [0, 3], [1, 4], [1, 1, 5], [2, 6], [7]]);
      });
  }
});
