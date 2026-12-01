import assert from 'node:assert/strict';
import test from 'node:test';
import { openTabsServer } from './consumers/react/tabs-server.mjs';
import { authoredVueTaskPolicySource } from './fixtures/authoring-source.mjs';
import { openGeneratedConsumer } from './fixtures/open-vue-consumer.mjs';

for (const runtime of ['vue2', 'vue3', 'web-components']) {
  test(`${runtime} authored serial and parallel tasks read fresh props at native await boundaries`, async (t) => {
    const server = await openTabsServer(t);
    const { page, errors } = await openGeneratedConsumer(t, runtime, {
      source: authoredVueTaskPolicySource(),
      bindings: {
        'fixture.load-keyed-item': { module: './keyed-loader', export: 'loadKeyedItem' },
      },
      client: 'task-policy-client.ts',
      origin: server.origin,
      files: [
        [`${runtime}/task-policy-client.ts.in`, 'task-policy-client.ts'],
        ['shared/task-policy-trace.ts.in', 'task-policy-trace.ts'],
        ['react/keyed-loader.ts.in', 'keyed-loader.ts'],
      ],
    });
    const enqueue = async (key, value) => {
      const resource = server.resource(key, value);
      await page.evaluate(({ key, path }) => window.taskPolicyTrace.enqueue(key, path, false), {
        key,
        path: resource.path,
      });
      return resource;
    };
    const snapshot = async (serial, parallel) => {
      const observed = await page.waitForFunction(
        ({ serial, parallel }) => {
          const view = window.taskPolicyTrace.snapshot();
          return (
            view.serial === serial &&
            view.parallel === parallel &&
            view.text === serial + ' | ' + parallel
          );
        },
        { serial, parallel }
      );
      await observed.dispose();
    };
    const publish = (stamp) =>
      page.evaluate((stamp) => window.taskPolicyTrace.publish(stamp), stamp);
    const history = () => page.evaluate(() => window.taskPolicyTrace.history());

    const aHead = await enqueue('A-head', 'alpha');
    const aTail = await enqueue('A-tail', 'amber');
    const bHead = await enqueue('B-head', 'blue');
    const bTail = await enqueue('B-tail', 'blue tail');
    const p = await enqueue('P', 'peach');
    const q = await enqueue('Q', 'quartz');
    assert.deepEqual(
      await page.evaluate(() => {
        const trace = window.taskPolicyTrace;
        return [trace.queue('A'), trace.queue('B'), trace.submit('P'), trace.submit('Q')];
      }),
      Array(4).fill('committed')
    );
    assert.deepEqual(await Promise.all([aHead.requested(), p.requested(), q.requested()]), [
      'A-head',
      'P',
      'Q',
    ]);
    assert.deepEqual((await history()).requests.map((row) => row.key).sort(), ['A-head', 'P', 'Q']);
    const aStart = 'A:start@one;';
    await snapshot(aStart, '');
    assert.equal(bHead.requests, 0);

    await publish('two');
    q.release();
    const qDone = 'Q@one>two=quartz;';
    await snapshot(aStart, qDone);
    aHead.release();
    assert.equal(await aTail.requested(), 'A-tail');
    const aMiddle = aStart + 'A:head@one>two=alpha;';
    await snapshot(aMiddle, qDone);
    assert.equal(bHead.requests, 0);

    await publish('three');
    aTail.release();
    assert.equal(await bHead.requested(), 'B-head');
    const bStart = aMiddle + 'A:end@one>two>three=alpha/amber;B:start@three;';
    await snapshot(bStart, qDone);
    p.release();
    await snapshot(bStart, qDone + 'P@one>three=peach;');

    const cHead = await enqueue('C-head', 'queued');
    assert.equal(await page.evaluate(() => window.taskPolicyTrace.queue('C')), 'committed');
    await page.evaluate(() => window.taskPolicyTrace.replace('replacement'));
    await snapshot('', '');
    assert.equal(await page.evaluate(() => window.taskPolicyTrace.retiredStatus()), 'disposed');
    const retired = (await history()).requests.find((row) => row.path === bHead.path);
    assert.deepEqual(
      [retired.state, retired.aborted, retired.reason],
      ['pending', true, { status: 'owner-ended' }]
    );
    bHead.release();
    await page.waitForFunction(
      (path) =>
        window.taskPolicyTrace
          .history()
          .requests.some((row) => row.path === path && row.state === 'returned'),
      bHead.path
    );
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    await snapshot('', '');
    assert.equal(bTail.requests, 0);
    assert.equal(cHead.requests, 0);

    const fresh = await enqueue('P', 'fresh file');
    assert.equal(await page.evaluate(() => window.taskPolicyTrace.submit('P')), 'committed');
    assert.equal(await fresh.requested(), 'P');
    fresh.release();
    await snapshot('', 'P@replacement>replacement=fresh file;');
    assert.deepEqual((await history()).unexpected, []);
    assert.deepEqual(errors, []);
  });
}
