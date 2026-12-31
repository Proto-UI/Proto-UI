import type { OverlayTargetAlignmentBinding } from '@proto.ui/core';
import { definePrototype, type TargetAlignmentStatus } from '@proto.ui/core/authoring';
import { OverlayModuleImpl } from '../../../modules/overlay/src/impl';
import { SELECT_CONTEXT } from '../src/select/shared';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import {
  SELECT_FAMILY,
  selectRoot,
  selectTrigger,
  selectValue,
  selectSurface,
  selectViewport,
  selectItem,
  selectItemText,
} from '../src/select';
import { createSelectAlignmentController } from '../src/select/alignment-controller';

const bindings: OverlayTargetAlignmentBinding[] = [];
// Preserve withdrawals as well as registrations: replacing a target set must
// retire the old host lease before submitting the successor.
const registrations: (OverlayTargetAlignmentBinding | null)[] = [];
let applied = 0;
// 只在宿主注册边界截取定位请求，保留真实的 authoring 事务、部件凭据和撤销逻辑。
beforeEach(() => {
  vi.spyOn(OverlayModuleImpl.prototype, 'registerTargetAlignment').mockImplementation((binding) => {
    registrations.push(binding);
    if (binding) bindings.push(binding);
  });
});
const owner = definePrototype({
  name: 'select-alignment-request-test-owner',
  setup(def) {
    def.anatomy.claim(SELECT_FAMILY, { role: 'content' });
    const context = def.context.consumeOptional(SELECT_CONTEXT);
    const props = def.props.define({
      position: {
        type: 'enum',
        options: ['item-aligned', 'popper'],
        default: 'item-aligned',
        empty: 'fallback',
      },
    });
    const mounted = def.state.define<boolean>('mounted', { initialize: () => false });
    const diagnostic = def.state.define<string>('diagnostic', { initialize: () => '' });
    const controller = createSelectAlignmentController(def, {
      context,
      position: props.position,
      mounted,
      layerReady: mounted,
      diagnostic,
      precise: def.derive<boolean>('precise', () => true),
      alignmentFull: def.state.define<boolean>('full', { initialize: () => false }),
      placedBy: def.state.define<string>('placedBy', { initialize: () => 'popper' }),
      applied() {
        applied++;
      },
    });
    def.view.overlay({ open: true, family: SELECT_FAMILY, trigger: 'trigger', portal: false });
    def.view.positioning({
      targetAlignment: def.action<[TargetAlignmentStatus], void>('aligned', (run, status) =>
        controller.handleAlignmentStatus(run, status)
      ),
    });
    const presence = def.view.presence({ present: true, mode: 'immediate' });
    def.observe(
      [context, props.position],
      def.action('reconcile', (run) => controller.reconcile(run, false))
    );
    const changed = def.action('partsChanged', (run) => {
      if (run.context.tryRead(SELECT_CONTEXT)) controller.reconcile(run, true);
    });
    for (const role of ['surface', 'viewport', 'item', 'item-text', 'trigger', 'value'] as const)
      def.anatomy.subscribeParts(SELECT_FAMILY, role, changed);
    def.lifecycle.onMounted(
      def.action('mount', (run) => {
        run.set(mounted, true);
        controller.updated(run);
      })
    );
    def.lifecycle.onUnmounted(
      def.action('unmount', (run) => {
        run.set(mounted, false);
        controller.unmounted(run);
      })
    );
    def.expose.value('setPresent', (present: boolean) => presence.setPresent(present));
    def.expose.action(
      'snapshot',
      def.action('snapshot', (run) => ({
        phase: run.get(controller.phase),
        diagnostic: run.get(diagnostic),
        value: run.context.read(SELECT_CONTEXT).value,
      }))
    );
    def.expose.value('deliverFirst', () => bindings[0]?.onAlignment({ status: 'applied' }));
    def.expose.value('deliverLast', () => bindings.at(-1)?.onAlignment({ status: 'applied' }));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
for (const part of [
  selectRoot,
  selectTrigger,
  selectValue,
  selectSurface,
  selectViewport,
  selectItem,
  selectItemText,
  owner,
])
  AdaptToWebComponent(part);
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
  bindings.length = 0;
  registrations.length = 0;
  applied = 0;
  vi.restoreAllMocks();
});

it('rejects an old applied callback after scalar collection revision changes but selected value stays the same', async () => {
  const root = document.createElement('base-select-root');
  const trigger = document.createElement('base-select-trigger');
  trigger.append(document.createElement('base-select-value'));
  const content = document.createElement(owner.name) as HTMLElement & {
    getExposes(): { deliverFirst(): void; deliverLast(): void };
  };
  const surface = document.createElement('base-select-surface'),
    viewport = document.createElement('base-select-viewport');
  const item = document.createElement('base-select-item');
  const text = document.createElement('base-select-item-text');
  text.textContent = 'Beta';
  item.append(text);
  setElementProps(item, { value: 'beta', textValue: 'Beta' });
  viewport.append(item);
  surface.append(viewport);
  content.append(surface);
  root.append(trigger, content);
  setElementProps(root, { open: true, value: 'beta' });
  document.body.append(root);
  await flush();
  expect(bindings.length).toBeGreaterThan(0);
  expect(bindings.at(-1)?.sizeMatch?.reference).toBe(bindings.at(-1)?.blockReference);
  expect(bindings.at(-1)?.sizeMatch?.targets).toEqual([bindings.at(-1)?.blockTarget]);
  setElementProps(item, { value: 'beta', textValue: 'Renamed Beta' });
  await flush();
  expect(bindings.length).toBeGreaterThan(1);
  content.getExposes().deliverFirst();
  expect(applied).toBe(0);
  content.getExposes().deliverLast();
  expect(applied).toBe(1);
});

it('replaces alignment readiness after view retirement while logical selection stays open', async () => {
  const root = document.createElement('base-select-root');
  const trigger = document.createElement('base-select-trigger');
  trigger.append(document.createElement('base-select-value'));
  const content = document.createElement(owner.name) as HTMLElement & {
    getExposes(): { setPresent(present: boolean): void };
  };
  const surface = document.createElement('base-select-surface');
  const viewport = document.createElement('base-select-viewport');
  const item = document.createElement('base-select-item');
  const text = document.createElement('base-select-item-text');
  text.textContent = 'Beta';
  item.append(text);
  setElementProps(item, { value: 'beta', textValue: 'Beta' });
  viewport.append(item);
  surface.append(viewport);
  content.append(surface);
  root.append(trigger, content);
  setElementProps(root, { open: true, value: 'beta' });
  document.body.append(root);
  await flush();
  const retired = bindings.at(-1)!;
  expect(retired).toBeDefined();
  retired.onAlignment({ status: 'applied' });
  expect(applied).toBe(1);

  content.getExposes().setPresent(false);
  await flush();
  retired.onAlignment({ status: 'applied' });
  expect(applied).toBe(1);
  content.getExposes().setPresent(true);
  await flush();
  const current = bindings.at(-1)!;
  expect(current).not.toBe(retired);
  retired.onAlignment({ status: 'applied' });
  expect(applied).toBe(1);
  current.onAlignment({ status: 'applied' });
  expect(applied).toBe(2);
});

type TestContent = HTMLElement & {
  getExposes(): {
    setPresent(present: boolean): void;
    snapshot(): { phase: string; diagnostic: string; value: string };
  };
};
function makeRow(value: string, disabled = false) {
  const row = document.createElement('base-select-item');
  const text = document.createElement('base-select-item-text');
  text.textContent = value;
  row.append(text);
  setElementProps(row, { value, textValue: value, disabled });
  return row;
}
async function mountRows(value: string | undefined = 'beta') {
  const root = document.createElement('base-select-root');
  const trigger = document.createElement('base-select-trigger');
  trigger.append(document.createElement('base-select-value'));
  const content = document.createElement(owner.name) as TestContent;
  const surface = document.createElement('base-select-surface');
  const viewport = document.createElement('base-select-viewport');
  const rows = [makeRow('alpha', true), makeRow('beta'), makeRow('gamma')];
  viewport.append(...rows);
  surface.append(viewport);
  content.append(surface);
  root.append(trigger, content);
  setElementProps(root, { open: true, ...(value === undefined ? {} : { value }) });
  document.body.append(root);
  await flush();
  expect(bindings.length).toBeGreaterThan(0);
  return { root, content, viewport, rows };
}
function rowValue(row: OverlayTargetAlignmentBinding['blockTarget']) {
  return (row.getExpose('getCollectionItem') as () => { value: string })().value;
}
function targetValues(binding: OverlayTargetAlignmentBinding) {
  return binding.sizeMatch!.targets.map(rowValue);
}
function expectWithdrawnBefore(binding: OverlayTargetAlignmentBinding) {
  const index = registrations.indexOf(binding);
  expect(index).toBeGreaterThan(0);
  expect(registrations[index - 1]).toBeNull();
}

it.each(['', 'unknown'])('等待首次定位时改为 %j 不得重新挑选首个可用行', async (value) => {
  const { root, content } = await mountRows('gamma');
  const pending = bindings.at(-1)!;
  expect(rowValue(pending.blockTarget)).toBe('gamma');
  pending.onAlignment({ status: 'pending-target', reason: 'missing-target' });
  setElementProps(root, { open: true, value });
  await flush();
  expect(content.getExposes().snapshot()).toEqual({
    phase: 'unsupported-selection',
    diagnostic: 'select.selection.open-update-compatibility',
    value,
  });
  expect(registrations.at(-1)).toBeNull();
  pending.onAlignment({ status: 'applied' });
  expect(applied).toBe(0);
  setElementProps(root, { open: true, value: 'beta' });
  await flush();
  const repaired = bindings.at(-1)!;
  expect(rowValue(repaired.blockTarget)).toBe('beta');
  repaired.onAlignment({ status: 'applied' });
  expect(applied).toBe(1);
  setElementProps(root, { open: false, value });
  await flush();
  setElementProps(root, { open: true, value });
  await flush();
  const reopened = bindings.at(-1)!;
  expect(reopened).not.toBe(repaired);
  expect(rowValue(reopened.blockTarget)).toBe('beta');
  reopened.onAlignment({ status: 'applied' });
  expect(applied).toBe(2);
  expect(content.getExposes().snapshot().value).toBe(value);
});

it('sizes every registered sibling, including disabled rows, without changing the selected alignment target', async () => {
  const { root } = await mountRows();
  const first = bindings.at(-1)!;
  expect(targetValues(first)).toEqual(['alpha', 'beta', 'gamma']);
  expect(rowValue(first.blockTarget)).toBe('beta');
  expect(first.sizeMatch!.reference).toBe(first.blockReference);
  expect(first.sizeMatch!.targets[1]).toBe(first.blockTarget);
  setElementProps(root, { open: true, value: 'gamma' });
  await flush();
  const current = bindings.at(-1)!;
  expect(current).not.toBe(first);
  expect(targetValues(current)).toEqual(['alpha', 'beta', 'gamma']);
  expect(current.sizeMatch!.targets[2]).toBe(current.blockTarget);
  expect(rowValue(current.blockTarget)).toBe('gamma');
  expectWithdrawnBefore(current);
  first.onAlignment({ status: 'applied' });
  expect(applied).toBe(0);
  current.onAlignment({ status: 'applied' });
  expect(applied).toBe(1);
});

it('keeps initially unset selection unset while sizing disabled and enabled siblings alike', async () => {
  // An empty committed value is the existing Root unset representation.
  const { content } = await mountRows('');
  const binding = bindings.at(-1)!;
  expect(targetValues(binding)).toEqual(['alpha', 'beta', 'gamma']);
  expect(rowValue(binding.blockTarget)).toBe('beta');
  expect(content.getExposes().snapshot().value).toBe('');
  binding.onAlignment({ status: 'applied' });
  expect(applied).toBe(1);
  expect(content.getExposes().snapshot().value).toBe('');
});

it('refreshes all-row targets after sibling registration, scalar updates and removal', async () => {
  const { viewport, rows } = await mountRows();
  const original = bindings.at(-1)!;
  const added = makeRow('delta');
  viewport.append(added);
  await flush();
  const registered = bindings.at(-1)!;
  expect(targetValues(registered)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
  expectWithdrawnBefore(registered);
  setElementProps(rows[2], { value: 'gamma', textValue: 'Gamma renamed', disabled: true });
  await flush();
  const updated = bindings.at(-1)!;
  expect(updated).not.toBe(registered);
  expect(targetValues(updated)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
  expect(rowValue(updated.blockTarget)).toBe('beta');
  expectWithdrawnBefore(updated);
  added.remove();
  await flush();
  const removed = bindings.at(-1)!;
  expect(targetValues(removed)).toEqual(['alpha', 'beta', 'gamma']);
  expectWithdrawnBefore(removed);
  for (const retired of [original, registered, updated]) retired.onAlignment({ status: 'applied' });
  expect(applied).toBe(0);
  removed.onAlignment({ status: 'applied' });
  expect(applied).toBe(1);
});

it('withdraws the whole row lease on close and does not reuse the old delivery on reopen', async () => {
  const { root } = await mountRows();
  const retired = bindings.at(-1)!;
  setElementProps(root, { open: false, value: 'beta' });
  await flush();
  expect(registrations.at(-1)).toBeNull();
  retired.onAlignment({ status: 'applied' });
  expect(applied).toBe(0);
  setElementProps(root, { open: true, value: 'beta' });
  await flush();
  const current = bindings.at(-1)!;
  expect(current).not.toBe(retired);
  expect(targetValues(current)).toEqual(['alpha', 'beta', 'gamma']);
  retired.onAlignment({ status: 'applied' });
  expect(applied).toBe(0);
  current.onAlignment({ status: 'applied' });
  expect(applied).toBe(1);
});

it('retains named size conflict instead of accepting stale success or automatically choosing popper', async () => {
  const { content } = await mountRows();
  const failed = bindings.at(-1)!;
  failed.onAlignment({ status: 'unavailable', reason: 'size-conflict' });
  expect(registrations.at(-1)).toBeNull();
  expect(content.getExposes().snapshot()).toMatchObject({
    phase: 'geometry-unavailable',
    diagnostic: 'select.geometry.size-conflict',
    value: 'beta',
  });
  failed.onAlignment({ status: 'applied' });
  expect(applied).toBe(0);
  const count = bindings.length;
  await flush();
  expect(bindings).toHaveLength(count);
  expect(content.getExposes().snapshot().phase).toBe('geometry-unavailable');
  // Explicit author mode change is allowed, but introduces no size binding.
  setElementProps(content, { position: 'popper' });
  await flush();
  expect(bindings).toHaveLength(count);
  expect(registrations.at(-1)).toBeNull();
  expect(content.getExposes().snapshot().phase).toBe('valid');
});

it.each(['replace-row', 'shorten-label', 'choose-popper'] as const)(
  'accepts an authored repair after detached size conflict: %s',
  async (method) => {
    const { content, rows } = await mountRows();
    const failed = bindings.at(-1)!;
    failed.onAlignment({ status: 'applied' });
    failed.onAlignment({ status: 'unavailable', reason: 'size-conflict' });
    content.getExposes().setPresent(false);
    await flush();
    const retiredCount = bindings.length;
    expect(content.getExposes().snapshot()).toMatchObject({
      phase: 'geometry-unavailable',
      diagnostic: 'select.geometry.size-conflict',
    });

    if (method === 'choose-popper') {
      setElementProps(content, { position: 'popper' });
      await flush();
      expect(content.getExposes().snapshot().phase).toBe('valid');
      expect(bindings).toHaveLength(retiredCount);
      return;
    }

    if (method === 'replace-row') rows[2].replaceWith(makeRow('gamma'));
    else setElementProps(rows[2], { value: 'gamma', textValue: 'G' });
    await flush();
    expect(content.getExposes().snapshot().phase).toBe('unsettled');
    expect(bindings).toHaveLength(retiredCount);
    content.getExposes().setPresent(true);
    await flush();
    expect(content.getExposes().snapshot().phase).toBe('full-pending');
    expect(bindings.length).toBeGreaterThan(retiredCount);
    expect(targetValues(bindings.at(-1)!)).toEqual(['alpha', 'beta', 'gamma']);
    failed.onAlignment({ status: 'applied' });
    expect(applied).toBe(1);
    bindings.at(-1)!.onAlignment({ status: 'applied' });
    expect(applied).toBe(2);
  }
);

it('replaces a same-value sibling identity and withdraws the size set when its owner is disposed', async () => {
  const { root, rows } = await mountRows();
  const retired = bindings.at(-1)!;
  rows[2].replaceWith(makeRow('gamma'));
  await flush();
  const current = bindings.at(-1)!;
  expect(current).not.toBe(retired);
  expect(targetValues(current)).toEqual(['alpha', 'beta', 'gamma']);
  expectWithdrawnBefore(current);
  retired.onAlignment({ status: 'applied' });
  expect(applied).toBe(0);
  root.remove();
  await flush();
  expect(registrations.at(-1)).toBeNull();
  current.onAlignment({ status: 'applied' });
  expect(applied).toBe(0);
});
