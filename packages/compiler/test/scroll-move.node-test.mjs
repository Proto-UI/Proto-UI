// One axis that can change, its facts and its moves, in a real browser on the four Web targets.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { inputTraces } from './fixtures/input-consumer.mjs';
import { authoredScrollSources } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { webEmitters } from './fixtures/web-hosts.mjs';

async function mountBox({ target, name }) {
  const { createRoot, createElement, flushSync, createApp, Vue, h, ref, nextTick } =
    window.consumer;
  const Part = window.consumer[name];
  document.body.innerHTML = '<main></main>';
  const main = document.querySelector('main');
  let part, show, leave;
  if (target === 'react') {
    const root = createRoot(main);
    show = (props) =>
      flushSync(() =>
        root.render(createElement(Part, { ...props, ref: (value) => (part = value ?? part) }))
      );
    leave = () => flushSync(() => root.unmount());
    show({});
  } else if (target === 'vue3') {
    const props = ref({});
    const app = createApp({
      render: () => h(Part, { ...props.value, ref: (value) => (part = value ?? part) }),
    });
    show = async (next) => {
      props.value = next;
      await nextTick();
    };
    leave = () => app.unmount();
    app.mount(main);
  } else if (target === 'vue2') {
    const vm = new Vue({
      data: { props: {} },
      render(h) {
        return h(Part, { ref: 'part', props: this.props });
      },
    }).$mount(main.appendChild(document.createElement('div')));
    part = vm.$refs.part.handle;
    show = async (next) => {
      vm.props = next;
      await vm.$nextTick();
    };
    leave = () => vm.$destroy();
  } else {
    customElements.define('test-scroll-box', Part);
    part = main.appendChild(document.createElement('test-scroll-box'));
    show = (props) => Object.assign(part, props);
    leave = () => part.remove();
  }
  const root = main.querySelector('[data-pui-scroll-projection]');
  Object.assign(root.style, { display: 'block', width: '100px', height: '100px' });
  const child = root.appendChild(document.createElement('div'));
  child.style.cssText = 'width:500px;height:900px';
  window.box = { root, child, part, show, leave };
  return [part.axes, part.projection, part.y, part.x];
}

async function checkBox(page) {
  const go = (...args) => page.evaluate((args) => void window.box.part.go(...args), args);
  const at = () => page.evaluate(() => [window.box.root.scrollLeft, window.box.root.scrollTop]);
  const until = (read) => page.waitForFunction(read, undefined, { timeout: 5000 });
  await until(() => window.box.part.yAfter && !window.box.part.xAfter);
  assert.equal(await page.evaluate(() => window.box.part.xRatio), 1, 'the other axis stays');

  await go(0.5, false);
  assert.deepEqual(await at(), [0, 400]);
  await until(() => window.box.part.y === 0.5 && window.box.part.scrolling);
  await until(() => !window.box.part.scrolling);
  // The same place again, after a person went away from it.
  await page.evaluate(() => (window.box.root.scrollTop = 10));
  await go(0.5, false);
  assert.deepEqual(await at(), [0, 400]);
  await go(7, false);
  assert.deepEqual(await at(), [0, 800]);

  await go(0, true);
  assert.equal((await at())[1], 800, 'a smooth move takes time');
  await until(() => window.box.part.scrolling && window.box.root.scrollTop < 790);
  // The last call wins.
  await go(0.25, false);
  assert.deepEqual(await at(), [0, 200]);
  await until(() => !window.box.part.scrolling);
  assert.deepEqual(await at(), [0, 200]);

  await go(1, true);
  await until(() => window.box.root.scrollTop > 210);
  await page.evaluate(() => window.box.show({ axis: 'horizontal' }));
  const [, stopped] = await at();
  await go(0.5, false);
  assert.ok(stopped < 800);
  assert.deepEqual(await at(), [200, stopped]);
  await until(() => window.box.part.axes === 'horizontal' && window.box.part.x === 0.5);
  await until(() => !window.box.part.scrolling);
  assert.deepEqual(await at(), [200, stopped], 'the move along the old axis ended');
  assert.deepEqual(
    await page.evaluate(() => [window.box.part.y, window.box.part.yRatio, window.box.part.yAfter]),
    [0, 1, false]
  );

  // A place counts from where the text begins.
  await page.evaluate(() => (window.box.root.dir = 'rtl'));
  await go(1, false);
  assert.equal((await at())[0], -400);
  await until(() => window.box.part.x === 1);
  await go(0.25, true);
  await until(() => window.box.root.scrollLeft === -100 && window.box.part.x === 0.25);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(0.75, true);
  assert.equal((await at())[0], -300, 'reduced motion moves at once');
  await page.emulateMedia({ reducedMotion: null });

  // One action chooses the other axis and where to go on it.
  await page.evaluate(() => (window.box.root.dir = 'ltr'));
  await page.evaluate(() => void window.box.root.scrollTo(0, 0));
  const turn = (...args) => page.evaluate((args) => void window.box.part.turn(...args), args);
  await turn(0.5, false);
  await until(() => window.box.part.axes === 'vertical' && window.box.part.y === 0.5);
  assert.deepEqual(await at(), [0, 400]);
  await turn(1, true);
  assert.equal((await at())[0], 0, 'a smooth move takes time');
  await until(() => window.box.root.scrollLeft === 400 && window.box.part.x === 1);
  assert.equal((await at())[1], 400);
  await turn(0, true);
  await until(() => window.box.root.scrollTop > 0 && window.box.root.scrollTop < 390);
  await turn(0.25, true);
  await until(() => window.box.root.scrollLeft === 100 && !window.box.part.scrolling);
  assert.ok((await at())[1] > 0, 'the move along the old axis ended');

  // Another axis drops what waits for a box. What came with the axis still waits.
  await page.evaluate(() => (window.box.root.style.display = 'none'));
  await go(1, false);
  await page.evaluate(() => window.box.show({ axis: 'vertical' }));
  await page.evaluate(() => (window.box.root.style.display = 'block'));
  await page.waitForTimeout(100);
  const [left, top] = await at();
  assert.ok(left < 400 && top < 800, 'nothing waits for either axis');
  await page.evaluate(() => (window.box.root.style.display = 'none'));
  await turn(1, false);
  await page.evaluate(() => (window.box.root.style.display = 'block'));
  await until(() => window.box.part.axes === 'horizontal' && window.box.root.scrollLeft === 400);
  await page.evaluate(() => (window.box.root.dir = 'rtl'));

  // Without a box the call waits, and the last one wins.
  await page.evaluate(() => (window.box.root.style.display = 'none'));
  await go(0, false);
  await go(0.5, false);
  await page.evaluate(() => (window.box.root.style.display = 'block'));
  await until(() => window.box.root.scrollLeft === -200);

  const late = await page.evaluate(async () => {
    const failures = [];
    window.addEventListener('error', (event) => failures.push(event.message));
    const { root, child, part, leave } = window.box;
    const settled = () => new Promise((resolve) => setTimeout(resolve, 50));
    leave();
    await settled();
    // The same box without its component.
    document.body.append(root);
    root.append(child);
    root.style.overflow = 'auto';
    root.scrollLeft = -50;
    const before = root.scrollLeft;
    try {
      part.go(1, false);
    } catch (error) {
      failures.push(String(error));
    }
    await settled();
    return [root.scrollLeft - before, failures];
  });
  assert.deepEqual(late, [0, []], 'nothing moves after the view is gone');
}

/** Rows of 100 in a box of 100, which begins at its end and stays there. */
async function checkChat(page) {
  const act = (name, ...args) =>
    page.evaluate(([name, args]) => void window.box.part[name](...args), [name, args]);
  const add = (where) =>
    page.evaluate((where) => {
      const row = document.createElement('div');
      row.style.cssText = 'height:100px';
      window.box.root[where](row);
    }, where);
  const top = () => page.evaluate(() => window.box.root.scrollTop);
  const facts = () => page.evaluate(() => [window.box.part.atEnd, window.box.part.following]);
  const until = (read, arg) => page.waitForFunction(read, arg, { timeout: 5000 });
  const at = (place) => until((place) => window.box.root.scrollTop === place, place);
  await until(() => window.box.root.scrollTop === 800);
  assert.deepEqual(await facts(), [true, true]);
  await add('append');
  await at(900);
  await until(() => window.box.part.following && window.box.part.atEnd);

  // A person goes away. New rows at the end stay there, and a row above moves nothing that shows.
  await page.mouse.move(50, 50);
  await page.mouse.wheel(0, -300);
  await at(600);
  await until(() => !window.box.part.following && !window.box.part.atEnd);
  await add('append');
  await page.waitForTimeout(100);
  assert.equal(await top(), 600);
  await add('prepend');
  await at(700);
  await page.mouse.wheel(0, 2000);
  await at(1100);
  await until(() => window.box.part.following && window.box.part.atEnd);
  await add('prepend');
  await at(1200);

  // `moveTo` leads away as well, and back.
  await act('go', 0, false);
  await until(() => !window.box.part.following);
  await add('append');
  await page.waitForTimeout(100);
  assert.equal(await top(), 0);
  await act('go', 1, true);
  await at(1300);
  await until(() => window.box.part.following);

  // After a pause only a person or `toEnd` resumes.
  await act('pause');
  await until(() => window.box.part.atEnd && !window.box.part.following);
  await add('append');
  await until(() => !window.box.part.atEnd);
  assert.equal(await top(), 1300);
  await act('go', 1, false);
  await until(() => window.box.part.atEnd);
  await page.waitForTimeout(200);
  assert.deepEqual(await facts(), [true, false]);
  await act('toEnd');
  await add('append');
  await at(1500);
  assert.deepEqual(await facts(), [true, true]);
}

test('a surface that follows its end stays there until it is led away', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const { component: box } = authoredScrollSources().chatBox;
  for (const [target, emit] of Object.entries(webEmitters))
    await t.test(target, async () => {
      const source = emit(box);
      typecheckNativeModule(source, target);
      await inputTraces(browser, target, 'ChatBox', { box: source }, mountBox, {
        exercise: checkChat,
      });
    });
});

test('a surface with one axis moves, waits and follows its axis', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const { component: box } = authoredScrollSources().scrollBox;
  for (const [target, emit] of Object.entries(webEmitters))
    await t.test(target, async () => {
      const source = emit(box);
      typecheckNativeModule(source, target);
      const result = await inputTraces(browser, target, 'ScrollBox', { box: source }, mountBox, {
        exercise: checkBox,
      });
      assert.deepEqual(result.box.slice(1), ['system', 0, 0]);
    });
});

test('a Web scroll surface reveals only a current nearest-role logical descendant', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const { support } = await inputTraces(
    browser,
    'web-components',
    ['PartParticipant', 'ScrollSurface'],
    {
      support: `
        export { PartParticipant } from '@proto.ui/compiler/support/anatomy';
        export { ScrollSurface } from '@proto.ui/compiler/support/viewport';
      `,
    },
    async () => {
      const { PartParticipant, ScrollSurface } = window.consumer;
      const add = (parent, tag, style) => {
        const element = document.createElement(tag);
        element.style.cssText = style;
        parent.append(element);
        return element;
      };
      const root = add(document.body, 'main', 'height: 180px; width: 250px; overflow: auto;');
      const input = add(document.body, 'input', '');
      add(root, 'div', 'height: 60px;');
      const surfaceNode = add(
        root,
        'section',
        'height: 100px; width: 120px; overflow: auto; scroll-padding: 5px;'
      );
      add(root, 'div', 'height: 300px;');
      const rootPart = new PartParticipant('root', true);
      const rootLife = new AbortController();
      rootPart.attach(root, rootLife.signal, {});
      const makePart = (role, parent, node, resolveTarget) => {
        const part = new PartParticipant(role, false);
        part.bind(parent);
        let life = new AbortController();
        const attach = () => part.attach(node, life.signal, {}, undefined, resolveTarget);
        const read = () => part.domain.partsOf(role)[part.indexOfSelf()];
        attach();
        return {
          part,
          read,
          retire: () => life.abort(),
          replace: () => {
            life.abort();
            life = new AbortController();
            attach();
          },
        };
      };
      const owner = makePart('content', rootPart, surfaceNode);
      const scroll = new ScrollSurface(() => ['vertical', false]);
      const outcomes = {};
      const read = () => ({
        inner: surfaceNode.scrollTop,
        horizontal: surfaceNode.scrollLeft,
        ancestor: root.scrollTop,
        focus: document.activeElement === input,
      });
      add(surfaceNode, 'div', 'height: 240px; width: 200px;');
      const row = () => add(surfaceNode, 'div', 'height: 30px; width: 180px; scroll-margin: 7px;');
      const directNode = row();
      let direct = makePart('item', owner.part, directNode);
      const originalDirect = direct.read();
      input.focus();
      root.scrollTop = 25;
      const unmounted = scroll.reveal(owner.part, originalDirect);
      const noReplayBefore = read();
      let scrollLife = new AbortController();
      scroll.attach(surfaceNode, scrollLife.signal);
      const noReplayAfter = read();
      surfaceNode.scrollLeft = 15;
      const before = read();
      const accepted = scroll.reveal(owner.part, originalDirect);
      const after = read();
      const visible =
        directNode.getBoundingClientRect().bottom <=
        surfaceNode.getBoundingClientRect().top + surfaceNode.clientHeight;
      const checked = (label, partOwner, lease) => {
        surfaceNode.scrollTop = 0;
        const prior = read();
        outcomes[label] = { result: scroll.reveal(partOwner, lease), prior, next: read() };
      };
      checked('self', owner.part, owner.read());
      const sibling = makePart('item', rootPart, row());
      checked('sibling', owner.part, sibling.read());
      const foreignRoot = new PartParticipant('root', true);
      const foreignLife = new AbortController();
      foreignRoot.attach(root, foreignLife.signal, {});
      const foreign = makePart('item', foreignRoot, row());
      checked('foreign', owner.part, foreign.read());
      checked(
        'fabricated',
        owner.part,
        Object.assign(() => ({}), { id: originalDirect.id })
      );
      const lowLevel = Object.assign(() => ({}), { id: 'register-without-participant' });
      const unowned = owner.part.domain.join('item', row(), lowLevel, undefined, () => true);
      checked('unownedRegistration', owner.part, lowLevel);
      unowned();

      const nestedNode = add(surfaceNode, 'section', 'height: 50px; width: 180px;');
      const nestedOwner = makePart('content', owner.part, nestedNode);
      const nestedItem = makePart(
        'item',
        nestedOwner.part,
        add(nestedNode, 'div', 'height: 30px;')
      );
      checked('nested', owner.part, nestedItem.read());
      checked('wrongSurface', nestedOwner.part, nestedItem.read());
      const priorNestedLease = nestedItem.read();
      nestedOwner.retire();
      const nestedMemberStillCurrent = nestedItem.read() === priorNestedLease;
      checked('nestedUnmounted', owner.part, priorNestedLease);

      direct.replace();
      checked('staleSameNode', owner.part, originalDirect);
      checked('currentReplacement', owner.part, direct.read());

      let retireOnRead = false;
      const reentrantNode = row();
      const reentrant = makePart('item', owner.part, reentrantNode, () => {
        if (retireOnRead) {
          retireOnRead = false;
          reentrant.replace();
        }
        return reentrantNode;
      });
      const oldReentrant = reentrant.read();
      retireOnRead = true;
      checked('replacementDuringResolution', owner.part, oldReentrant);
      checked('replacementAfterResolution', owner.part, reentrant.read());

      const viewReplacement = add(root, 'section', 'height: 80px; overflow: auto;');
      add(viewReplacement, 'div', 'height: 300px;');
      const rect = directNode.getBoundingClientRect.bind(directNode);
      const oldScrollLife = scrollLife;
      let replacedView = false;
      directNode.getBoundingClientRect = () => {
        if (!replacedView) {
          replacedView = true;
          oldScrollLife.abort();
          scrollLife = new AbortController();
          scroll.attach(viewReplacement, scrollLife.signal);
        }
        return rect();
      };
      checked('viewReplacementDuringMeasure', owner.part, direct.read());
      const replacementTop = viewReplacement.scrollTop;
      directNode.getBoundingClientRect = rect;
      scrollLife.abort();
      const retired = scroll.reveal(owner.part, direct.read());
      const horizontal = new ScrollSurface(() => ['horizontal', false]);
      const horizontalLife = new AbortController();
      horizontal.attach(surfaceNode, horizontalLife.signal);
      surfaceNode.scrollTop = 0;
      const horizontalBefore = read();
      const wrongAxis = horizontal.reveal(owner.part, direct.read());
      const horizontalAfter = read();
      horizontalLife.abort();

      rootLife.abort();
      foreignLife.abort();
      owner.retire();
      direct.retire();
      sibling.retire();
      foreign.retire();
      nestedItem.retire();
      reentrant.retire();
      return {
        unmounted,
        noReplayBefore,
        noReplayAfter,
        accepted,
        before,
        after,
        visible,
        outcomes,
        replacedView,
        replacementTop,
        retired,
        nestedMemberStillCurrent,
        horizontalBefore,
        horizontalAfter,
        wrongAxis,
      };
    }
  );
  assert.deepEqual(support.unmounted, { kind: 'rejected', reason: 'not-mounted' });
  assert.equal(support.noReplayBefore.inner, support.noReplayAfter.inner);
  assert.deepEqual(support.accepted, { kind: 'dispatched' });
  assert.equal(support.visible, true);
  assert.ok(support.after.inner > support.before.inner);
  assert.ok(support.before.horizontal > 0);
  assert.ok(support.before.ancestor > 0);
  assert.equal(support.after.horizontal, support.before.horizontal);
  assert.equal(support.after.ancestor, support.before.ancestor);
  assert.equal(support.after.focus, true);
  const accepted = new Set(['currentReplacement', 'replacementAfterResolution']);
  for (const [label, { result, prior, next }] of Object.entries(support.outcomes)) {
    assert.equal(next.ancestor, prior.ancestor, label);
    assert.equal(next.horizontal, prior.horizontal, label);
    assert.equal(next.focus, true, label);
    if (accepted.has(label)) {
      assert.deepEqual(result, { kind: 'dispatched' }, label);
      assert.ok(next.inner > prior.inner, label);
    } else {
      assert.deepEqual(result, { kind: 'rejected', reason: 'unavailable' }, label);
      assert.equal(next.inner, prior.inner, label);
    }
  }
  assert.equal(support.replacedView, true);
  assert.equal(support.replacementTop, 0);
  assert.deepEqual(support.retired, { kind: 'rejected', reason: 'not-mounted' });
  assert.equal(support.nestedMemberStillCurrent, true);
  assert.deepEqual(support.wrongAxis, { kind: 'rejected', reason: 'unavailable' });
  assert.deepEqual(support.horizontalAfter, support.horizontalBefore);
  t.diagnostic(JSON.stringify(support));
});

test('checked vertical reveal lowers to the actual family surface on all four Web hosts', async (t) => {
  const { createProtoProgram } = await import('../src/frontend.ts');
  const { produceComponentIR } = await import('../src/producer.ts');
  const { emitTargetSync } = await import('../src/target-dispatch.ts');
  const { fileURLToPath } = await import('node:url');
  const { resolve } = await import('node:path');
  const repo = fileURLToPath(new URL('../../../', import.meta.url));
  const fileName = resolve(repo, 'packages/prototypes/base/src/scroll-reveal-fixture.proto.ts');
  const authored = `
import { createAnatomyFamily, definePrototype, tw } from '@proto.ui/core/authoring';
const family = createAnatomyFamily('scroll-reveal-fixture', {
  roles: { root: {}, content: {}, item: {} },
  cardinality: { root: { min: 1, max: 1 }, content: { min: 0, max: '*' }, item: { min: 0, max: '*' } },
  relations: [
    { kind: 'contains', parent: 'root', child: 'content' },
    { kind: 'contains', parent: 'content', child: 'content' },
    { kind: 'contains', parent: 'content', child: 'item' },
  ],
});
export const RevealRoot = definePrototype({
  name: 'reveal-root',
  setup(def) {
    def.anatomy.claim(family, { role: 'root' });
    return r => r.el('div', { style: tw('reveal-root') }, [r.slot()]);
  }
});
export const RevealContent = definePrototype({
  name: 'reveal-content',
  setup(def) {
    def.anatomy.claim(family, { role: 'content' });
    const scroll = def.view.scroll({ mode: 'vertical' });
    def.expose.action('reveal', def.action<[number], void>('reveal', (run, index) => {
      const items = run.anatomy.order.partsOf(family, 'item');
      const part = items.at(index);
      scroll.request({ kind: 'reveal', axis: 'vertical', family, part });
    }));
    return r => r.el('section', { style: tw('reveal-content') }, [r.slot()]);
  },
});
export const RevealItem = definePrototype({
  name: 'reveal-item',
  setup(def) {
    def.anatomy.claim(family, { role: 'item' });
    return r => r.el('div', { style: tw('reveal-item') }, [r.slot()]);
  },
});
export default definePrototype({
  name: 'scroll-reveal-fixture',
  setup() {
    return r => r.el('div', {}, [
      r.child(RevealRoot, { key: 'root', props: {} }),
      r.child(RevealContent, { key: 'content', props: {} }),
      r.child(RevealItem, { key: 'item', props: {} }),
    ]);
  },
});
`;
  const produce = (source) => {
    const program = createProtoProgram({
      rootNames: [fileName],
      project: resolve(repo, 'tsconfig.json'),
      sourceOverrides: { [fileName]: source },
    });
    return produceComponentIR(program, { fileName, publicName: 'RevealFixture' });
  };
  const result = produce(authored);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const call = "scroll.request({ kind: 'reveal', axis: 'vertical', family, part });";
  const rejectedSources = [
    [
      authored.replace(call, `const outcome = ${call} if (outcome.kind === 'dispatched') return;`),
      /discard the request outcome/,
    ],
    [
      authored.replace(
        call,
        "const request = { kind: 'reveal', axis: 'vertical', family, part } as const; scroll.request(request);"
      ),
      /inline vertical reveal request|Unsupported type AnatomyFamily/,
    ],
    [authored.replace("mode: 'vertical'", "mode: 'horizontal'"), /declared vertical surface/],
    [
      authored.replace(call, "scroll.request({ kind: 'by', axis: 'vertical', delta: 1 });"),
      /reveal field|inline vertical reveal/,
    ],
    [
      authored
        .replace(
          'export const RevealRoot',
          "const foreign = createAnatomyFamily('other-family', { roles: { root: {}, content: {}, item: {} } }); export const RevealRoot"
        )
        .replace(
          call,
          "scroll.request({ kind: 'reveal', axis: 'vertical', family: foreign, part });"
        ),
      /same-family anatomy owner/,
    ],
  ];
  for (const [source, message] of rejectedSources) {
    const unavailable = produce(source);
    assert.equal(unavailable.status, 'unavailable');
    assert.ok(
      unavailable.diagnostics.some((d) => message.test(d.message)),
      JSON.stringify(unavailable.diagnostics)
    );
  }

  const findCall = (ir) =>
    ir.components
      .flatMap((body) => body.behaviors)
      .flatMap((fn) => fn.body)
      .find((stmt) => stmt.kind === 'call' && stmt.cap === 'scroll' && stmt.op === 'reveal');
  for (const mutate of [
    (stmt) => {
      stmt.args[0] = { kind: 'lit', value: { kind: 'text', value: 'foreign-family' } };
    },
    (stmt) => {
      stmt.args[1] = { kind: 'lit', value: { kind: 'text', value: 'raw-host-target' } };
    },
  ]) {
    const malformed = structuredClone(result.component);
    mutate(findCall(malformed));
    assert.throws(
      () => emitTargetSync('react', malformed),
      /Scroll reveal requires a current part/
    );
  }
  for (const native of ['flutter', 'gpui'])
    assert.throws(
      () => emitTargetSync(native, result.component),
      /does not implement scroll\.reveal/
    );

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
    await t.test(target, async () => {
      const source = emitTargetSync(target, result.component);
      assert.match(source, /\.reveal\(\$part_/);
      const { scope } = await inputTraces(
        browser,
        target,
        ['RevealRoot', 'RevealContent', 'RevealItem'],
        { scope: source },
        async ({ target }) => {
          const {
            RevealRoot,
            RevealContent,
            RevealItem,
            createRoot,
            createElement,
            flushSync,
            createApp,
            Vue,
            h,
            nextTick,
          } = window.consumer;
          document.body.innerHTML = `<style>
   .reveal-root {display:block;height:180px;width:250px;overflow:auto;}
   .reveal-content {display:block;height:100px;width:120px;overflow:auto;scroll-padding:5px;}
   .reveal-item {display:block;height:80px;width:200px;scroll-margin:7px;}
   reveal-test-root,reveal-test-content,reveal-test-item{display:contents;}
  </style><input id="caller"/><div id="app"></div>`;
          const app = document.getElementById('app');
          let handle, leave;
          const settle = () =>
            new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          if (target === 'react') {
            const root = createRoot(app);
            const rows = Array.from({ length: 4 }, (_, i) =>
              createElement(RevealItem, { key: i }, String(i))
            );
            flushSync(() =>
              root.render(
                createElement(
                  RevealRoot,
                  null,
                  createElement('div', { style: { height: 60 } }),
                  createElement(
                    RevealContent,
                    {
                      ref: (value) => {
                        if (value) handle = value;
                      },
                    },
                    ...rows,
                    createElement(RevealContent, null, createElement(RevealItem, null, 'nested'))
                  ),
                  createElement(RevealItem, null, 'sibling'),
                  createElement('div', { style: { height: 300 } })
                )
              )
            );
            leave = () => flushSync(() => root.unmount());
          } else if (target === 'vue3') {
            const vm = createApp({
              render: () =>
                h(RevealRoot, null, {
                  default: () => [
                    h('div', { style: { height: '60px' } }),
                    h(
                      RevealContent,
                      {
                        ref: (value) => {
                          if (value) handle = value;
                        },
                      },
                      {
                        default: () => [
                          ...Array.from({ length: 4 }, (_, i) =>
                            h(RevealItem, { key: i }, { default: () => String(i) })
                          ),
                          h(RevealContent, null, {
                            default: () => h(RevealItem, null, { default: () => 'nested' }),
                          }),
                        ],
                      }
                    ),
                    h(RevealItem, null, { default: () => 'sibling' }),
                    h('div', { style: { height: '300px' } }),
                  ],
                }),
            });
            vm.mount(app);
            await nextTick();
            leave = () => vm.unmount();
          } else if (target === 'vue2') {
            const vm = new Vue({
              render(h) {
                return h(RevealRoot, [
                  h('div', { style: { height: '60px' } }),
                  h(RevealContent, { ref: 'content' }, [
                    ...Array.from({ length: 4 }, (_, i) => h(RevealItem, { key: i }, [String(i)])),
                    h(RevealContent, [h(RevealItem, ['nested'])]),
                  ]),
                  h(RevealItem, ['sibling']),
                  h('div', { style: { height: '300px' } }),
                ]);
              },
            }).$mount(app.appendChild(document.createElement('div')));
            handle = vm.$refs.content.handle;
            leave = () => vm.$destroy();
          } else {
            customElements.define('reveal-test-root', RevealRoot);
            customElements.define('reveal-test-content', RevealContent);
            customElements.define('reveal-test-item', RevealItem);
            app.innerHTML = `<reveal-test-root><div style="height:60px"></div><reveal-test-content id="content">${Array.from({ length: 4 }, (_, i) => `<reveal-test-item>${i}</reveal-test-item>`).join('')}<reveal-test-content><reveal-test-item>nested</reveal-test-item></reveal-test-content></reveal-test-content><reveal-test-item>sibling</reveal-test-item><div style="height:300px"></div></reveal-test-root>`;
            handle = document.getElementById('content');
            leave = () => app.replaceChildren();
          }
          await settle();
          const outer = app.querySelector('.reveal-root'),
            inside = app.querySelector('.reveal-content');
          if (!outer || !inside || !handle)
            return {
              missing: { outer: !!outer, inside: !!inside, handle: !!handle },
              html: app.innerHTML.slice(0, 1500),
            };
          const input = document.getElementById('caller');
          input.focus();
          outer.scrollTop = 25;
          inside.scrollLeft = 15;
          inside.scrollTop = 0;
          const state = () => ({
            y: inside.scrollTop,
            x: inside.scrollLeft,
            outer: outer.scrollTop,
            focus: document.activeElement === input,
          });
          const before = state();
          await handle.reveal(3);
          await settle();
          const own = state();
          inside.scrollTop = 0;
          await settle();
          await handle.reveal(4);
          await settle();
          const nested = state();
          inside.scrollTop = 0;
          await settle();
          await handle.reveal(5);
          await settle();
          const sibling = state();
          const out = {
            rows: app.querySelectorAll('.reveal-item').length,
            before,
            own,
            nested,
            sibling,
          };
          leave();
          return out;
        }
      );
      assert.equal(scope.rows, 6, target);
      assert.ok(scope.before.outer > 0, target);
      assert.ok(scope.before.x > 0, target);
      assert.ok(scope.own.y > 0, target);
      assert.deepEqual({ ...scope.own, y: 0 }, scope.before, target);
      assert.deepEqual(scope.nested, scope.before, target);
      assert.deepEqual(scope.sibling, scope.before, target);
      t.diagnostic(JSON.stringify({ target, ...scope }));
    });
  }
});
