import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { lowerDomains } from '../src/domains.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitTargetSync } from '../src/target-dispatch.ts';
import { inputTraces } from './fixtures/input-consumer.mjs';

const fileName = fileURLToPath(
  new URL('./fixtures/follow-status-contract.proto.ts', import.meta.url)
);
const source = `import {definePrototype} from '@proto.ui/core/authoring';
export default definePrototype({name:'follow-status-contract',setup(def){
const follow=def.view.scroll({ mode:'vertical', follow:'end' });
def.expose.state('following',follow.following);
def.expose.state('atEnd',follow.atEnd);
def.expose.action('toEnd',def.action('toEnd',()=>follow.toEnd()));
def.expose.action('pause',def.action('pause',()=>follow.pauseFollowing()));

return r=>r.el('div',{},[r.slot()]);}});`;
let old;
function legacy() {
  if (old) return structuredClone(old);
  const program = createProtoProgram({
    rootNames: [fileName],
    sourceOverrides: { [fileName]: source },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName: 'FollowStatusContract' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  old = result.component;
  return structuredClone(old);
}
const scroll = (ir) => ir.capabilities.find((cap) => cap.kind === 'scroll');
const domain = (ir) => ir.domains.find((domain) => domain.kind === 'scroll');
function detailed() {
  // This is checked IR, not an authoring source option; a later producer may select the profile.
  const ir = legacy();
  scroll(ir).meta.followFacts = 'detailed';
  const declaration = domain(ir);
  for (const [key, name] of [
    ['endFollow.state', 'followState'],
    ['endFollow.requestStatus', 'followReceipt'],
  ]) {
    const id = `detail:${name}`,
      fn = `project:${name}`;
    declaration.entries.push({
      key,
      binding: { id, name, type: 'text', source: declaration.source },
    });
    ir.behaviors.push({
      binding: { id: fn, name: `project_${name}`, type: 'text', source: declaration.source },
      phase: 'pure',
      params: [],
      dependencies: [id],
      body: [{ kind: 'return', value: { kind: 'state', id }, source: declaration.source }],
    });
    ir.projections.push({ name, fn });
  }
  return ir;
}

test('detailed follow facts are an explicit complete single-axis checked snapshot', () => {
  const previous = legacy();
  validateComponent(previous);
  assert.equal(domain(previous).entries.length, 13);
  assert.equal(
    lowerDomains(previous).behaviors.find(
      (b) => b.binding.id === scroll(lowerDomains(previous)).meta.publish
    ).params.length,
    13
  );
  const ir = detailed();
  validateComponent(ir);
  const lowered = lowerDomains(ir);
  validateComponent(lowered);
  const publisher = lowered.behaviors.find((b) => b.binding.id === scroll(lowered).meta.publish);
  assert.equal(publisher.params.length, 15);
  assert.deepEqual(
    publisher.params.slice(-2).map((p) => p.type),
    ['text', 'text']
  );
  assert.deepEqual(
    domain(ir)
      .entries.slice(-2)
      .map((e) => e.key),
    ['endFollow.state', 'endFollow.requestStatus']
  );
  assert.deepEqual(
    lowered.fields
      .filter((f) => f.binding.id.startsWith('detail:'))
      .map((f) => lowered.behaviors.find((b) => b.binding.id === f.init).body[0].value.value.value),
    ['off', 'idle']
  );
  // Values and order are part of the ABI; partial, wrong-typed and unmarked declarations remain invalid.
  for (const alter of [
    (i) => {
      delete scroll(i).meta.followFacts;
    },
    (i) => {
      scroll(i).meta.followFacts = 'invented';
    },
    (i) => {
      delete scroll(i).meta.follow;
    },
    (i) => {
      scroll(i).mode = 'both';
    },
    (i) => {
      domain(i).entries.pop();
    },
    (i) => {
      domain(i).entries.at(-1).binding.type = 'number';
    },
    (i) => {
      const entries = domain(i).entries;
      [entries[13], entries[14]] = [entries[14], entries[13]];
    },
  ]) {
    const invalid = detailed();
    alter(invalid);
    assert.throws(() => validateComponent(invalid));
  }
  for (const target of ['flutter', 'gpui']) {
    assert.ok(emitTargetSync(target, previous).length, `legacy ${target}`);
    assert.throws(
      () => emitTargetSync(target, ir),
      new RegExp(`${target} does not implement scroll metadata followFacts`)
    );
  }
});

async function mount({ target, name }) {
  const { createRoot, createElement, flushSync, createApp, Vue, h } = window.consumer;
  const Part = window.consumer[name];
  document.body.innerHTML = '<main></main>';
  const main = document.querySelector('main');
  let part, leave;
  if (target === 'react') {
    const root = createRoot(main);
    flushSync(() =>
      root.render(
        createElement(Part, {
          ref: (value) => {
            if (value) part = value;
          },
        })
      )
    );
    leave = () => flushSync(() => root.unmount());
  } else if (target === 'vue3') {
    const app = createApp({
      render: () =>
        h(Part, {
          ref: (value) => {
            if (value) part = value;
          },
        }),
    });
    app.mount(main);
    leave = () => app.unmount();
  } else if (target === 'vue2') {
    const app = new Vue({
      render(h) {
        return h(Part, { ref: 'part' });
      },
    }).$mount(main.appendChild(document.createElement('div')));
    part = app.$refs.part.handle;
    leave = () => app.$destroy();
  } else {
    customElements.define('follow-detail-test', Part);
    part = main.appendChild(document.createElement('follow-detail-test'));
    leave = () => part.remove();
  }
  const root = main.querySelector('[data-pui-scroll-projection]');
  Object.assign(root.style, { display: 'block', width: '100px', height: '100px' });
  const child = root.appendChild(document.createElement('div'));
  child.style.height = '400px';
  window.followTest = { part, root, leave };
  return true;
}

async function check(page) {
  const at = () =>
    page.evaluate(() => {
      const { part, root } = window.followTest;
      return [part.followState, part.followReceipt, part.atEnd, part.following, root.scrollTop];
    });
  await page.waitForFunction(() => {
    const { part, root } = window.followTest;
    return (
      part.followState === 'following' && part.followReceipt === 'applied' && root.scrollTop === 300
    );
  });
  const settled = await at();
  // A fresh receipt is pending even at the very same geometry and both compatibility booleans.
  const pending = await page.evaluate(() => {
    const { part, root } = window.followTest;
    part.toEnd();
    return [part.followState, part.followReceipt, part.atEnd, part.following, root.scrollTop];
  });
  assert.deepEqual(settled, ['following', 'applied', true, true, 300]);
  assert.deepEqual(pending, ['pending', 'pending', true, true, 300]);
  await page.waitForFunction(() => window.followTest.part.followReceipt === 'applied');
  const cancelled = await page.evaluate(() => {
    const { part, root } = window.followTest;
    part.toEnd();
    part.pause();
    return [part.followState, part.followReceipt, part.atEnd, part.following, root.scrollTop];
  });
  assert.deepEqual(cancelled, ['paused', 'rejected', true, false, 300]);
  // No old scheduled move may reapply or alter the receipt when the content grows.
  await page.evaluate(() => {
    const { root } = window.followTest;
    root.firstElementChild.style.height = '500px';
  });
  await page.waitForFunction(() => !window.followTest.part.atEnd);
  assert.deepEqual(await at(), ['paused', 'rejected', false, false, 300]);
  await page.evaluate(() => window.followTest.part.toEnd());
  await page.waitForFunction(() => {
    const { part, root } = window.followTest;
    return part.followReceipt === 'applied' && root.scrollTop === 400;
  });
  assert.deepEqual(await at(), ['following', 'applied', true, true, 400]);
  await page.evaluate(() => window.followTest.leave());
}

test('checked detailed scroll facts publish real pending, applied and rejected receipts in Web hosts', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const ir = detailed();
  for (const target of ['react', 'vue3', 'vue2', 'web-components'])
    await t.test(target, async () => {
      const source = emitTargetSync(target, ir);
      await inputTraces(browser, target, 'FollowStatusContract', { box: source }, mount, {
        exercise: check,
      });
    });
});
