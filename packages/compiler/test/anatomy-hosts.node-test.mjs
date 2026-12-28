import { withLabelPair } from './fixtures/authoring-anatomy/label-pair.mjs';
import { withRequests } from './fixtures/authoring-anatomy/requests.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { bundleInputConsumer, emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const source = new URL('./fixtures/authoring-anatomy/selector.proto.ts.txt', import.meta.url);
async function exercise(page, portal, host) {
  const settle = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
  const chosen = (name) => page.locator(`#${name}-value`).innerText();
  const button = (label) => page.getByRole('button', { name: label, exact: true });
  const changes = () =>
    page.locator('#outer-rows').evaluate((el) => Number(el.closest('section').style.zIndex));
  const update = async (patch) => {
    await page.evaluate((patch) => window.selector.update(patch), patch);
    await settle();
  };
  const rows = () =>
    page
      .locator('#outer-rows button')
      .evaluateAll((nodes) =>
        nodes.map((n) => [n.textContent, Number(n.style.zIndex), n.tabIndex])
      );
  const key = async (pressed, label, name = 'outer') => {
    await page.keyboard.press(pressed);
    await settle();
    assert.equal(await chosen(name), label, `${name} ${pressed}`);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), label);
    assert.equal(await button(label).evaluate((el) => el.tabIndex), 0);
  };
  await settle();
  assert.deepEqual(await rows(), [
    ['A', 0, 0],
    ['B', 1, -1],
    ['C', 2, -1],
  ]);
  assert.deepEqual(await Promise.all(['outer', 'inner', 'sibling'].map(chosen)), ['A', 'X', 'P']);
  const activate = async () => {
    await page.locator('#outer-value span').click();
    await settle();
  };
  const marks = (label) => button(label).evaluate((el) => Number(el.style.order));
  await activate();
  assert.deepEqual(await Promise.all(['A', 'B', 'C'].map(marks)), [0, 0, 0]);
  const initial = await changes();
  assert.ok(initial >= 0);
  await button('A').focus();
  assert.equal(await page.evaluate(() => window.selector.handle.discard().status), 'failed');
  await settle();
  assert.equal(await chosen('outer'), 'A');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'A');
  assert.equal(await button('C').evaluate((el) => el.style.order), '0');
  await key('ArrowRight', 'C');
  assert.equal(await button('C').evaluate((el) => el.style.order), '1');
  await key('ArrowRight', 'A');
  await key('ArrowLeft', 'C');
  await key('Home', 'A');
  await key('End', 'C');
  await update({ wrap: false });
  await key('ArrowRight', 'C');
  await key('Home', 'A');
  await key('ArrowLeft', 'A');
  assert.equal(await changes(), initial);
  const retained = await button('C').elementHandle();
  await update({ rows: ['C', 'A', 'B'] });
  assert.deepEqual(await rows(), [
    ['C', 0, -1],
    ['A', 1, 0],
    ['B', 2, -1],
  ]);
  assert.ok(await retained.evaluate((el) => el === document.querySelector('#outer-rows button')));
  assert.ok((await changes()) > initial);
  await update({ rows: ['D', 'C', 'A', 'B'] });
  assert.deepEqual(await rows(), [
    ['D', 0, -1],
    ['C', 1, -1],
    ['A', 2, 0],
    ['B', 3, -1],
  ]);
  await button('A').focus();
  await key('ArrowLeft', 'C');
  await update({ rows: ['D', 'A', 'B'] });
  assert.equal(await chosen('outer'), 'D');
  assert.equal(await retained.evaluate((el) => el.isConnected), false);
  const beforeDisable = await changes();
  await update({ disabled: ['B', 'D'] });
  assert.equal(await chosen('outer'), 'A');
  assert.equal(await changes(), beforeDisable);
  await button('X').focus();
  await key('End', 'Y', 'inner');
  await button('P').focus();
  await key('End', 'Q', 'sibling');
  await update({ nested: false });
  assert.equal(await chosen('outer'), 'A');
  assert.equal(await changes(), beforeDisable);
  assert.equal(await chosen('sibling'), 'Q');
  await update({ rows: [] });
  assert.equal(await chosen('outer'), '');
  await update({ rows: ['C'] });
  assert.equal(await chosen('outer'), 'C');
  assert.equal(await button('C').evaluate((el) => el.style.order), '0');
  if (portal) {
    const previous = await changes();
    await update({ portal: true });
    assert.equal(await page.locator('#portal button').innerText(), 'Z');
    assert.ok((await changes()) > previous);
    await button('C').focus();
    await key('End', 'Z');
    await update({ portal: false });
    assert.equal(await chosen('outer'), 'C');
  }
  if (host === 'web-components') {
    await button('C').focus();
    const result = await page.evaluate(() => {
      const rows = document.querySelector('#sibling-rows');
      const [target, source] = rows.children;
      const snapshot = () => [target.marks, document.activeElement.textContent];
      const before = snapshot();
      source.addEventListener(
        'pending',
        () => {
          source.remove();
          rows.append(source);
        },
        { once: true }
      );
      source.visit();
      const retired = snapshot();
      source.visit();
      return { before, retired, fresh: snapshot() };
    });
    assert.deepEqual(result.retired, [result.before[0], 'C']);
    assert.deepEqual(result.fresh, [result.before[0] + 1, 'P']);
  }
  if (host === 'web-components') {
    await page.evaluate(() => {
      const owner = window.selector.handle;
      const parent = owner.parentNode;
      const next = owner.nextSibling;
      owner.probe('C');
      owner.remove();
      parent.insertBefore(owner, next);
    });
    await settle();
    assert.equal(await chosen('outer'), 'C');
  }
  await update({ nested: true });
  await activate();
  assert.equal(await marks('C'), 1);
  assert.equal(await button('C').getAttribute('aria-labelledby'), null);
  assert.equal(await button('C').evaluate((el) => document.activeElement === el), true);
  await update({ rows: ['C', 'N'] });
  await activate();
  assert.deepEqual(await Promise.all(['C', 'N'].map(marks)), [1, 0]);
  await update({ rows: ['N'] });
  await activate();
  assert.equal(await marks('N'), 1);
  await update({ rows: ['C'] });
  await activate();
  assert.equal(await marks('C'), 1);
  for (const [label, expected] of [
    ['absent', 'declined'],
    ['C', 'accepted'],
  ]) {
    await page.evaluate((label) => window.selector.handle.probe(label), label);
    await settle();
    assert.equal(await chosen('outer'), expected);
  }
  await page.evaluate(() => window.selector.dispose());
  await settle();
}

test('同族部件在五条宿主路径按 key 重排，公开调用与键盘焦点服从最近根', async (t) => {
  const result = authoredSource(source, 'Selector', 'default', (text) => {
    const choices = "run.anatomy.order.partsOf(family, 'choice')";
    const scoped =
      "run.anatomy.order.descendantsOf(family, run.anatomy.order.partsOf(family, 'root').at(0), 'choice')";
    // Keep reconciliation on partsOf. Navigation, requests and mark/focus use scoped views.
    return withLabelPair(
      withRequests(text)
        .replace(`const first = ${choices}`, `const first = ${scoped}`)
        .replace(`const target = ${choices}.at(0)`, `const target = ${scoped}.at(0)`)
        .replace(
          `const choices = ${choices}.where('disabled', false);
      if (choices.length === 0) return;`,
          `const choices = ${scoped}.where('disabled', false);
      if (choices.length === 0) return;`
        )
        .replace(
          "target.request('admit', reply, label);",
          `
        const sibling = run.anatomy.order.partsOf(family, 'indicator').at(0);
        if (run.anatomy.order.descendantsOf(family, sibling, 'choice').length === 0)
          target.request('admit', reply, label);`
        )
    );
  });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const authored = structuredClone(result.component);
  // Force the segment to fail after it stages a state change, a part action and a focus request.
  const owner = result.component.components.find((body) => body.name === 'Group');
  const discard = owner.behaviors.find(
    (fn) => fn.binding.id === owner.actions.find((a) => a.name === 'discard').fn
  );
  assert.ok(discard.body.length > 0);
  discard.body.push({ kind: 'fail', reason: 'discard', source: discard.binding.source });
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-anatomy-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const host of Object.keys(emitters))
    await t.test(host, async () => {
      typecheckNativeModule(emitters[host](authored), host);
      const content = await bundleInputConsumer(
        path.join(dir, host),
        host,
        result.component,
        host === 'react' ? 'anatomy-client.tsx' : 'anatomy-client.ts',
        'shared/anatomy.ts'
      );
      const page = await browser.newPage();
      try {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setContent('<main id="app"></main><aside id="portal"></aside>');
        await page.addScriptTag({ content });
        assert.deepEqual(errors, []);
        await exercise(page, host === 'react' || host === 'vue3', host);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('同角色的逻辑成员保留注册位置，实体重排同时更新订阅和物理目标', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const { parts } = await inputTraces(
    browser,
    'web-components',
    ['PartParticipant'],
    { parts: `export { PartParticipant } from "@proto.ui/compiler/support/anatomy";` },
    async () => {
      const { PartParticipant } = window.consumer;
      const root = new PartParticipant('root', true);
      const { domain } = root;
      const section = new PartParticipant('section', false);
      const scope = new AbortController();
      section.bind(root);
      section.attach(null, scope.signal, {});
      const [ancestor] = domain.partsOf('section');
      const a = document.createElement('button'),
        b = document.createElement('button');
      a.id = 'A';
      b.id = 'B';
      document.body.append(a, b);
      const changes = [];
      const labels = (reads) => reads.map((read) => read().label).join('');
      const off = domain.subscribe('item', (reads) => changes.push(labels(reads)));
      const add = (parent, node, label) => {
        const part = new PartParticipant('item', false);
        const life = new AbortController();
        part.bind(parent);
        part.attach(node, life.signal, { label }, undefined, () => {
          if (!node) throw new Error('逻辑成员没有物理目标');
          return node;
        });
        return life;
      };
      // B 在分组外。它移到 A 前时，完整顺序变成 BLA，分组内也必须从 AL 变成 LA。
      const first = add(section, a, 'A'),
        logical = add(section, null, 'L'),
        last = add(root, b, 'B');
      const sample = async () => {
        await new Promise(requestAnimationFrame);
        return [
          labels(domain.partsOf('item')),
          labels(domain.descendantsOf(ancestor, 'item')),
          domain
            .surfacesOf('item')
            .map((node) => node.id)
            .join(''),
        ];
      };
      const order = [await sample()];
      a.before(b);
      order.push(await sample());
      logical.abort();
      order.push(await sample());
      off();
      scope.abort();
      const retired = labels(domain.descendantsOf(ancestor, 'item'));
      first.abort();
      last.abort();
      return { order, changes, retired };
    }
  );
  assert.deepEqual(parts, {
    order: [
      ['ALB', 'AL', 'AB'],
      ['BLA', 'LA', 'BA'],
      ['BA', 'A', 'BA'],
    ],
    changes: ['ALB', 'BLA', 'BA'],
    retired: '',
  });
});
