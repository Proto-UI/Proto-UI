import assert from 'node:assert/strict';

export async function assertAuthoredBadge(page) {
  await page.addStyleTag({
    content: `
      .shenko-status-chip { color: rgb(60, 60, 60) }
      .shenko-status-online { color: rgb(0, 120, 55) }
      .shenko-status-dot { display: inline-block; width: 6px; height: 6px; }
    `,
  });
  const badge = page.locator('#authored-badge > span');
  const projection = () => page.evaluate(() => window.ledgerTrace.authoredBadgeProjection());
  assert.deepEqual(await projection(), ['', 'offline']);
  for (const [label, tone, color] of [
    ['Offline', 'offline', 'rgb(60, 60, 60)'],
    ['Connected', 'online', 'rgb(0, 120, 55)'],
    ['Custom', 'unknown-tone', 'rgb(60, 60, 60)'],
  ]) {
    await page.evaluate(
      ([label, tone]) => window.ledgerTrace.updateAuthoredBadge(label, tone),
      [label, tone]
    );
    assert.deepEqual(await projection(), [label, tone]);
    assert.equal(await badge.innerText(), label);
    assert.equal(await badge.evaluate((node) => getComputedStyle(node).color), color);
    const width = await badge
      .locator(':scope > i')
      .evaluate((node) => node.getBoundingClientRect().width);
    assert.equal(width, 6);
  }
}
