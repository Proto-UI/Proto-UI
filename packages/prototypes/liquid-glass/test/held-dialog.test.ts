import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  alertDialogAction,
  alertDialogCancel,
  alertDialogContent,
  alertDialogDescription,
  alertDialogRoot,
  alertDialogTitle,
} from '../src/alert-dialog';
import {
  dialogClose,
  dialogContent,
  dialogDescription,
  dialogRoot,
  dialogTitle,
} from '../src/dialog';

const AlertRoot = AdaptToWebComponent(alertDialogRoot);
const AlertContent = AdaptToWebComponent(alertDialogContent);
const AlertTitle = AdaptToWebComponent(alertDialogTitle);
const AlertDesc = AdaptToWebComponent(alertDialogDescription);
const AlertAction = AdaptToWebComponent(alertDialogAction);
const AlertCancel = AdaptToWebComponent(alertDialogCancel);
const DialogRoot = AdaptToWebComponent(dialogRoot);
const DialogContent = AdaptToWebComponent(dialogContent);
const DialogTitle = AdaptToWebComponent(dialogTitle);
const DialogDesc = AdaptToWebComponent(dialogDescription);
const DialogClose = AdaptToWebComponent(dialogClose);

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((done) => requestAnimationFrame(done));
};
const point = (target: Element, type: string, coords?: { clientX: number; clientY: number }) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      isPrimary: true,
      pointerId: 1,
      button: 0,
      ...(coords ?? {}),
    })
  );

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function stubMotion(reduced = false) {
  vi.stubGlobal('matchMedia', (media: string) =>
    Object.assign(new EventTarget(), {
      media,
      matches: reduced ? media.includes('reduce') : media.includes('no-preference'),
    })
  );
}

it('AlertDialogContent swells and glows as one body when holding the panel or its action buttons, and releases on pointerup', async () => {
  stubMotion(false);
  const [root, content, title, desc, cancel, action] = [
    new AlertRoot(),
    new AlertContent(),
    new AlertTitle(),
    new AlertDesc(),
    new AlertCancel(),
    new AlertAction(),
  ];
  title.textContent = 'Delete item?';
  desc.textContent = 'This cannot be undone.';
  cancel.textContent = 'Cancel';
  action.textContent = 'Delete';
  setElementProps(root, { open: true });
  content.append(title, desc, cancel, action);
  root.append(content);
  document.body.append(root);
  await settle();

  const size = () => content.style.getPropertyValue('scale');
  expect(size()).toBe('');
  expect(content.hasAttribute('data-touch-light')).toBe(false);

  for (const button of [cancel, action]) {
    point(button, 'pointerenter', { clientX: 8, clientY: 10 });
    await settle();
    expect(button.hasAttribute('data-touch-light')).toBe(true);
    expect(content.hasAttribute('data-touch-light')).toBe(false);
    expect(button.getExposes().pressed.get()).toBe(false);
    point(button, 'pointerleave');
    await settle();
    expect(button.hasAttribute('data-touch-light')).toBe(false);
  }

  // Holding the inner action button swells and lights the enclosing glass panel.
  point(action, 'pointerdown', { clientX: 200, clientY: 200 });
  await vi.waitFor(() => expect(Number(size())).toBeGreaterThan(1.013));
  expect(content.hasAttribute('data-touch-light')).toBe(true);

  expect(action.hasAttribute('data-touch-light')).toBe(true);
  expect(cancel.hasAttribute('data-touch-light')).toBe(false);

  // Dragging off the button keeps the panel swollen and lit until pointerup.
  action.dispatchEvent(new PointerEvent('pointerleave', { pointerId: 1 }));
  await settle();
  expect(Number(size())).toBeGreaterThan(1.013);
  expect(content.hasAttribute('data-touch-light')).toBe(true);

  point(action, 'pointerup', { clientX: 200, clientY: 200 });
  await vi.waitFor(() => expect(Number(size())).toBeLessThan(1.001));

  // Window blur cancels an active press (press.cancel) on both panel and buttons.
  point(content, 'pointerdown', { clientX: 160, clientY: 160 });
  await vi.waitFor(() => expect(Number(size())).toBeGreaterThan(1.013));
  window.dispatchEvent(new Event('blur'));
  await vi.waitFor(() => expect(Number(size())).toBeLessThan(1.001));

  point(action, 'pointerdown', { clientX: 200, clientY: 200 });
  await vi.waitFor(() => expect(Number(size())).toBeGreaterThan(1.013));
  window.dispatchEvent(new Event('blur'));
  await vi.waitFor(() => expect(Number(size())).toBeLessThan(1.001));

  // Unmounting a held child button while the panel survives releases swell and touch light immediately.
  point(action, 'pointerdown', { clientX: 200, clientY: 200 });
  await vi.waitFor(() => expect(Number(size())).toBeGreaterThan(1.013));
  expect(content.hasAttribute('data-touch-light')).toBe(true);
  action.remove();
  await vi.waitFor(() => expect(Number(size())).toBeLessThan(1.001));
  await vi.waitFor(() => expect(content.hasAttribute('data-touch-light')).toBe(false));
});

it('DialogContent steps down to macOS fine corners and typography while keeping general modal width', async () => {
  const tokens = (el: Element) => (el.getAttribute('data-pui-style') ?? '').split(/\s+/);
  const renderDialog = async (fine: boolean) => {
    document.documentElement.dataset.controlProfile = fine ? 'fine' : 'coarse';
    vi.stubGlobal('matchMedia', (media: string) =>
      Object.assign(new EventTarget(), {
        media,
        matches:
          media.includes('no-preference') ||
          (fine ? media.includes('pointer: fine') : media.includes('pointer: coarse')),
      })
    );
    const [root, content, title, desc, close] = [
      new DialogRoot(),
      new DialogContent(),
      new DialogTitle(),
      new DialogDesc(),
      new DialogClose(),
    ];
    title.textContent = 'Edit profile';
    desc.textContent = 'Update your details.';
    close.textContent = 'Done';
    setElementProps(root, { open: true });
    content.append(title, desc, close);
    root.append(content);
    document.body.append(root);
    await settle();
    const result = {
      contentClasses: tokens(content),
      titleClasses: tokens(title),
      descClasses: tokens(desc),
    };
    root.remove();
    delete document.documentElement.dataset.controlProfile;
    return result;
  };

  const coarse = await renderDialog(false);
  expect(coarse.contentClasses).toContain('rounded-continuous-[34px]');
  expect(coarse.contentClasses).toContain(
    'max-w-[min(32rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]'
  );

  const fine = await renderDialog(true);
  expect(fine.contentClasses).toContain('rounded-continuous-[26px]');
  expect(fine.contentClasses).toContain('gap-4');
  expect(fine.contentClasses).toContain(
    'max-w-[min(32rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]'
  );
  expect(fine.titleClasses).toContain('text-[0.8125rem]');
  expect(fine.descClasses).toContain('text-[0.8125rem]');
});

it('DialogContent swells and glows when holding DialogClose and respects reduced motion', async () => {
  stubMotion(false);
  const [root, content, close] = [new DialogRoot(), new DialogContent(), new DialogClose()];
  close.textContent = 'Done';
  setElementProps(root, { open: true });
  content.append(close);
  root.append(content);
  document.body.append(root);
  await settle();

  const size = () => content.style.getPropertyValue('scale');
  point(close, 'pointerdown', { clientX: 120, clientY: 120 });
  await vi.waitFor(() => expect(Number(size())).toBeGreaterThan(1.013));
  expect(content.hasAttribute('data-touch-light')).toBe(true);
  point(close, 'pointerup', { clientX: 120, clientY: 120 });
  await vi.waitFor(() => expect(Number(size())).toBeLessThan(1.001));

  // Under reduced motion, holding does not swell the panel (scale stays below 1.001)
  // while still allowing non-motion touch light feedback.
  root.remove();
  stubMotion(true);
  const [rootR, contentR, closeR] = [new DialogRoot(), new DialogContent(), new DialogClose()];
  closeR.textContent = 'Done';
  setElementProps(rootR, { open: true });
  contentR.append(closeR);
  rootR.append(contentR);
  document.body.append(rootR);
  await settle();
  point(closeR, 'pointerdown', { clientX: 120, clientY: 120 });
  await settle();
  expect(Number(contentR.style.getPropertyValue('scale') || '1')).toBeLessThan(1.001);
  expect(contentR.hasAttribute('data-touch-light')).toBe(true);
  expect(closeR.hasAttribute('data-touch-light')).toBe(true);
  expect(Number(closeR.style.scale || '1')).toBe(1);
  point(closeR, 'pointerup', { clientX: 120, clientY: 120 });
});
