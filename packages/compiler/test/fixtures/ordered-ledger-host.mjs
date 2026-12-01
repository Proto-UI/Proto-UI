import assert from 'node:assert/strict';

export async function assertOrderedLedger(page) {
  const initial = await page.evaluate(() => window.ledgerTrace.snapshot());
  const value = 'ordered delivery';
  const failed = await page.evaluate(async (value) => {
    const ledger = window.ledgerTrace;
    await ledger.props({ next: value, allowed: 'different' });
    return ledger.call('ordered');
  }, value);
  assert.deepEqual(failed.result, ['failed', 'not-allowed']);
  assert.equal(failed.value, initial.value);
  assert.equal(failed.count, initial.count);
  assert.deepEqual(failed.events, initial.events);

  const result = await page.evaluate(async (value) => {
    const ledger = window.ledgerTrace;
    await ledger.props({ next: value, allowed: value });
    ledger.reenter();
    return ledger.call('ordered');
  }, value);
  const committedCount = initial.count + 1;
  assert.deepEqual(result.result, ['committed']);
  assert.equal(result.value, value);
  assert.equal(result.text, value);
  assert.equal(result.count, committedCount + 1);
  assert.deepEqual(result.events.slice(initial.events.length), [
    ['changed', value, value, committedCount],
    ['nested', 'queued', committedCount],
    ['audit', committedCount, value, committedCount],
  ]);
}
