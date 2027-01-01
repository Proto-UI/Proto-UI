import { afterEach, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { asContextMenuRoot } from '../../src/context-menu';

const owned: HTMLElement[] = [];
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
afterEach(async () => {
  for (const node of owned.splice(0)) node.remove();
  await flush();
});

it('gives a styled root its states and leaves a controlled open to its owner', async () => {
  let result: ReturnType<typeof asContextMenuRoot> | undefined;
  const P = definePrototype({
    name: 'test-finf-root-capture',
    setup() {
      result = asContextMenuRoot();
    },
  });
  AdaptToWebComponent(P);
  const element = document.createElement(P.name) as HTMLElement & {
    getExposes(): { close(): void; open: { get(): boolean } };
  };
  owned.push(element);
  setElementProps(element, { open: true });
  document.body.append(element);
  await flush();
  expect(Object.keys(result?.stateHandles ?? {})).toEqual(['collectionCount', 'open']);
  const { open, close } = element.getExposes();
  expect(open.get()).toBe(true);
  close();
  await flush();
  expect(open.get()).toBe(true);
  setElementProps(element, { open: false });
  await flush();
  expect(open.get()).toBe(false);
  setElementProps(element, { open: true });
  await flush();
  expect(open.get()).toBe(true);
});
