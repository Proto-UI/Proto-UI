// Legacy alert-dialog overlay.configure semantics in the web DOM model.
import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as alert from '../../src/alert-dialog';

const prototypes = [
  alert.alertDialogRoot,
  alert.alertDialogTrigger,
  alert.alertDialogMask,
  alert.alertDialogContent,
  alert.alertDialogTitle,
  alert.alertDialogDescription,
  alert.alertDialogAction,
  alert.alertDialogCancel,
];
const owned = new Set<HTMLElement>();
const lives = new Map<string, { created: number; disposed: number }>();
for (const prototype of prototypes)
  AdaptToWebComponent(prototype as never, {
    diagnostics: {
      onLifecycleEvent(event) {
        const count = lives.get(prototype.name) ?? { created: 0, disposed: 0 };
        if (event.type === 'instance.created') count.created++;
        if (event.type === 'instance.dispose.done') count.disposed++;
        lives.set(prototype.name, count);
      },
    },
  });
const flush = async () => {
  for (let i = 0; i < 15; i++) await Promise.resolve();
};
afterEach(async () => {
  for (const node of owned) node.remove();
  await expect.poll(() => [...lives.values()].every((x) => x.created === x.disposed)).toBe(true);
  owned.clear();
});

type OpenChange = { open: boolean; reason?: string; focusReason?: string };
function element(name: string, props?: Record<string, unknown>) {
  const node = document.createElement(name) as HTMLElement & {
    getExposes(): { open: { get(): boolean } };
  };
  if (props) setElementProps(node, props);
  owned.add(node);
  return node;
}
function fixture(rootProps: Record<string, unknown> = {}) {
  const root = element(alert.alertDialogRoot.name, rootProps);
  const trigger = element(alert.alertDialogTrigger.name);
  const mask = element(alert.alertDialogMask.name, { enterDuration: 0, leaveDuration: 0 });
  const content = element(alert.alertDialogContent.name, { enterDuration: 0, leaveDuration: 0 });
  const title = element(alert.alertDialogTitle.name);
  const description = element(alert.alertDialogDescription.name);
  const action = element(alert.alertDialogAction.name);
  const cancel = element(alert.alertDialogCancel.name);
  const outside = element('button');
  title.textContent = 'Delete this draft?';
  description.textContent = 'This cannot be undone.';
  action.textContent = 'Delete';
  cancel.textContent = 'Keep draft';
  outside.textContent = 'Outside';
  content.append(title, description, action, cancel);
  root.append(trigger, mask, content);
  document.body.append(root, outside);
  const requests: OpenChange[] = [];
  root.addEventListener('openChange', (event) =>
    requests.push((event as CustomEvent<OpenChange>).detail)
  );
  return { root, trigger, mask, content, action, cancel, outside, requests };
}

describe('alert-dialog legacy overlay.configure behavior', () => {
  it('asks its owner to close on Escape and restores the trigger when the owner closes it', async () => {
    const f = fixture({ open: false });
    await flush();
    f.trigger.focus();
    setElementProps(f.root, { open: true });
    await flush();
    expect(f.root.getExposes().open.get()).toBe(true);
    expect(f.content.contains(document.activeElement)).toBe(true);
    f.content.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(f.requests).toEqual([{ open: false, reason: 'escape', focusReason: 'keyboard' }]);
    expect(f.root.getExposes().open.get()).toBe(true);
    setElementProps(f.root, { open: false });
    await flush();
    expect(f.root.getExposes().open.get()).toBe(false);
    expect(document.activeElement).toBe(f.trigger);
  });

  it('blocks outside press and focus-outside dismissal for an alert', async () => {
    const f = fixture({ defaultOpen: true });
    await flush();
    expect(f.root.getExposes().open.get()).toBe(true);
    f.outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
    f.outside.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
    f.outside.focus();
    await flush();
    expect(f.requests).toEqual([]);
    expect(f.root.getExposes().open.get()).toBe(true);
  });

  it('keeps the modal focus scope trapping Tab and Shift+Tab inside content', async () => {
    const f = fixture({ defaultOpen: true });
    await flush();
    expect(document.activeElement).toBe(f.cancel);
    const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    f.cancel.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(true);
    const backward = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    f.cancel.dispatchEvent(backward);
    expect(backward.defaultPrevented).toBe(true);
  });
});
