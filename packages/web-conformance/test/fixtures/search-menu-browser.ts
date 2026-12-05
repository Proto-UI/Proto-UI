import { build } from 'esbuild';
import type { Locator } from 'playwright-core';
import { expect } from 'vitest';
import type { setElementProps } from '@proto.ui/adapter-web-component';

declare global {
  interface Window {
    searchMenuFixture: { setElementProps: typeof setElementProps };
  }
}

export async function bundlePageScript(contents: string) {
  const bundle = await build({
    absWorkingDir: process.cwd(),
    stdin: {
      contents: `export { setElementProps } from '@proto.ui/adapter-web-component';\n${contents}`,
      loader: 'ts',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: 'browser',
    globalName: 'searchMenuFixture',
  });
  return bundle.outputFiles[0]!.text;
}

export const setOwnerProps = (part: Locator, props: Record<string, unknown>) =>
  part.evaluate(
    (node, next) => window.searchMenuFixture.setElementProps(node as HTMLElement, next),
    props
  );

export async function recordEvents(part: Locator, type: string) {
  const log = await part.evaluateHandle((node, name) => {
    const events: unknown[] = [];
    node.addEventListener(name, (event) => events.push((event as CustomEvent).detail));
    return events;
  }, type);
  return () => log.jsonValue();
}

export const readState = (part: Locator, key: string) =>
  part.evaluate((node, name) => {
    const host = node as HTMLElement & { getExposes(): Record<string, { get(): unknown }> };
    return host.getExposes()[name]!.get();
  }, key);

export async function expectGroupRebinding(
  source: Locator,
  destination: Locator,
  sourceLabel: string,
  destinationLabel: string,
  itemName: string
) {
  const sourceHost = await source.elementHandle();
  const destinationHost = await destination.elementHandle();
  const move = (node: Element, parent: Element) => parent.append(node);
  await source.getByText(sourceLabel, { exact: true }).evaluate(move, destinationHost!);
  await expect.poll(() => source.getAttribute('aria-labelledby')).toBeNull();
  await expect.poll(() => destination.getAttribute('aria-labelledby')).toBeNull();

  await destination
    .getByText(destinationLabel, { exact: true })
    .evaluate((label) => label.remove());
  const boundLabel = () =>
    destination.evaluate(
      (group) => document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent
    );
  await expect.poll(boundLabel).toBe(sourceLabel);

  await source
    .getByRole('option', { name: itemName, exact: true })
    .evaluate(move, destinationHost!);
  await expect.poll(() => source.getAttribute('aria-hidden')).toBe('true');
  await source.waitFor({ state: 'hidden' });
  await destination.getByRole('option', { name: itemName, exact: true }).waitFor();

  // 嵌套 Group 的匹配项使父组重新可见，Label 的命名范围仍限于子组。
  await destination.evaluate(move, sourceHost!);
  await expect.poll(() => source.getAttribute('aria-hidden')).toBe('false');
  await source.getByRole('group', { name: sourceLabel, exact: true }).waitFor();
  expect(await source.getAttribute('aria-labelledby')).toBeNull();
  expect(await boundLabel()).toBe(sourceLabel);
}
