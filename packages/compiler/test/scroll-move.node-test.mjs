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
