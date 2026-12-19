import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { openVueConsumer } from './fixtures/open-vue-consumer.mjs';

if (!process.env.PUI_CHROMIUM_EXECUTABLE && existsSync('/usr/bin/google-chrome'))
  process.env.PUI_CHROMIUM_EXECUTABLE = '/usr/bin/google-chrome';

const fixture = new URL(
  './fixtures/authoring-presentation/presentation.proto.ts.txt',
  import.meta.url
);
const source = authoredSource(fixture, 'Axis', 'Axis');
assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));

async function press(page, selector) {
  const root = page.locator(selector);
  const bounds = await root.boundingBox();
  assert.ok(bounds);
  assert.equal(bounds.width, 160);
  assert.equal(bounds.height, 60);
  await root.evaluate((element) => {
    element.addEventListener('pointerdown', (event) => {
      window.axisPointer = { id: event.pointerId, trusted: event.isTrusted && event.isPrimary };
    }, { once: true, capture: true });
  });
  const x = bounds.x + 20;
  const y = bounds.y + 10;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const observed = await root.evaluate((element) => ({
    trusted: window.axisPointer?.trusted === true,
    captured: window.axisPointer ? element.hasPointerCapture(window.axisPointer.id) : false,
  }));
  assert.equal(observed.trusted, true);
  return { ...observed, x, y };
}

async function finish(page, start) {
  await page.mouse.move(start.x + 40, start.y + 5);
  await page.mouse.up();
}

function points(trace) {
  return trace.map(({ phase, ratioX, ratioY, deltaX, deltaY, totalX, totalY }) =>
    [phase, ratioX, ratioY, deltaX, deltaY, totalX, totalY]
  );
}

function assertPoints(actual, expected) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++) {
    assert.equal(actual[i][0], expected[i][0]);
    for (let j = 1; j < expected[i].length; j++)
      assert.ok(
        Math.abs(actual[i][j] - expected[i][j]) < 1e-9,
        `${i}:${j}: ${actual[i][j]} != ${expected[i][j]}`
      );
  }
}

const expected = [
  ['start', 1 / 8, 1 / 6, 0, 0, 0, 0],
  ['move', 3 / 8, 1 / 4, 1 / 4, 1 / 12, 1 / 4, 1 / 12],
  ['end', 3 / 8, 1 / 4, 0, 0, 1 / 4, 1 / 12],
];

test('Vue 3 native Axis acknowledges its first mounted frame', async (t) => {
  for (const mutate of [false, true]) {
    await t.test(mutate ? 'generated-only missing-mount-commit control' : 'mounted view and lifetime', async (t) => {
      const { page, errors } = await openVueConsumer(t, 'vue3', {
        source,
        files: [['vue3/axis-first-frame-client.ts.in', 'axis-first-frame-client.ts']],
        client: 'axis-first-frame-client.ts',
        transform(code) {
          if (!mutate) return code;
          const changed = code.replace(
            /(onMounted\(\(\) => \{\s*\$viewEpoch\(\$bindView\.value\);)\s*\$commitView\(\);/,
            '$1'
          );
          assert.notEqual(changed, code, 'the negative control removes the mounted commit');
          return changed;
        },
      });
      await page.waitForSelector('#native section');
      assert.equal(await page.evaluate(() => window.axisFirstFrame.updates()), 0);
      const first = await press(page, '#native section');
      assert.equal(first.captured, !mutate);
      await finish(page, first);
      if (mutate) {
        assert.deepEqual(await page.evaluate(() => window.axisFirstFrame.native), []);
        await page.evaluate(() => window.axisFirstFrame.setReverse(true));
        assert.ok(await page.evaluate(() => window.axisFirstFrame.updates()) > 0);
        const afterUpdate = await press(page, '#native section');
        assert.equal(afterUpdate.captured, true);
        await finish(page, afterUpdate);
        const trace = await page.evaluate(() => window.axisFirstFrame.native);
        assert.deepEqual(trace.map((sample) => sample.phase), ['start', 'move', 'end']);
        assert.equal(trace[0].ratioX, 7 / 8);
        assert.equal(trace[1].deltaX, -1 / 4);
      } else {
        const manual = await press(page, '#reference section');
        assert.equal(manual.captured, true);
        await finish(page, manual);
        let trace = await page.evaluate(() => window.axisFirstFrame.native);
        const reference = await page.evaluate(() => window.axisFirstFrame.reference);
        assertPoints(points(trace), expected);
        assertPoints(points(reference), expected);
        assert.deepEqual([trace[0].generation, trace[0].revision], [1, 0]);

        const beforeDisable = trace.length;
        assert.equal((await press(page, '#native section')).captured, true);
        await page.evaluate(() => window.axisFirstFrame.setDisabled(true));
        await page.mouse.up();
        trace = await page.evaluate(() => window.axisFirstFrame.native);
        assert.deepEqual(trace.slice(beforeDisable).map((sample) => sample.phase), ['start', 'cancel']);
        assert.equal(trace.at(-1).reason, 'disabled');
        await page.evaluate(() => window.axisFirstFrame.setDisabled(false));

        const cachedBeforeMovement = await page.locator('#cached section').boundingBox();
        const beforeUnmount = trace.length;
        assert.equal((await press(page, '#native section')).captured, true);
        await page.evaluate(() => window.axisFirstFrame.setVisible(false));
        await page.mouse.up();
        trace = await page.evaluate(() => window.axisFirstFrame.native);
        assert.deepEqual(trace.slice(beforeUnmount).map((sample) => sample.phase), ['start', 'cancel']);
        assert.equal(trace.at(-1).reason, 'owner-ended');
        const cachedAfterMovement = await page.locator('#cached section').boundingBox();
        assert.ok(cachedBeforeMovement && cachedAfterMovement);
        assert.equal(cachedBeforeMovement.y - cachedAfterMovement.y, 60);

        const cachedStart = await press(page, '#cached section');
        assert.equal(cachedStart.captured, true);
        await finish(page, cachedStart);
        let cached = await page.evaluate(() => window.axisFirstFrame.cached);
        assertPoints(points(cached), expected);
        const firstGeneration = cached[0].generation;
        const beforeDeactivate = cached.length;
        assert.equal((await press(page, '#cached section')).captured, true);
        await page.evaluate(() => window.axisFirstFrame.setCached(false));
        await page.mouse.up();
        cached = await page.evaluate(() => window.axisFirstFrame.cached);
        assert.deepEqual(cached.slice(beforeDeactivate).map((sample) => sample.phase), ['start', 'cancel']);
        assert.equal(cached.at(-1).reason, 'owner-ended');
        await page.evaluate(() => window.axisFirstFrame.setCached(true));
        const beforeReactivation = cached.length;
        const reactivated = await press(page, '#cached section');
        assert.equal(reactivated.captured, true);
        await finish(page, reactivated);
        cached = await page.evaluate(() => window.axisFirstFrame.cached);
        assertPoints(points(cached.slice(beforeReactivation)), expected);
        assert.ok(cached[beforeReactivation].generation > firstGeneration);
      }
      assert.deepEqual(errors, []);
    });
  }
});
