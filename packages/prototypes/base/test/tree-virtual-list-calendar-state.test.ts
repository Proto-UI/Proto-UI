import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { createRuntimeSession } from '@proto.ui/runtime';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import {
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { treeItem, treeRoot, treeToggle } from '../src/tree';
import { createWindowedCollection } from '../src/virtual-list/model';
import { attachWebVirtualList } from '../src/virtual-list/web';
import { calendarDay, calendarGrid, calendarRoot } from '../src/calendar';
import { DATA_TABLE_CONTEXT, dataTableNext, dataTableRoot } from '../src/data-table';
import { resizableHandle, resizablePanel, resizableRoot } from '../src/resizable';

for (const proto of [
  treeRoot,
  treeItem,
  treeToggle,
  calendarRoot,
  calendarGrid,
  calendarDay,
  dataTableRoot,
  dataTableNext,
  resizableRoot,
  resizablePanel,
  resizableHandle,
]) {
  AdaptToWebComponent(proto as any);
}

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

function makeSessionTree(
  nodes: Array<{ proto: any; props: Record<string, unknown>; parent?: number }>
) {
  const tokens = nodes.map(() => new EventTarget());
  const protos = new Map<object, any>(nodes.map((n, i) => [tokens[i]!, n.proto]));
  const exposes: any[] = nodes.map(() => ({}));
  const getParent = (inst: object) => {
    const idx = tokens.indexOf(inst as EventTarget);
    if (idx < 0) return null;
    const p = nodes[idx]!.parent;
    return p === undefined ? null : tokens[p]!;
  };
  const sessions = nodes.map((n, i) =>
    createRuntimeSession(n.proto, {
      prototypeName: n.proto.name,
      getRawProps: () => n.props,
      commit(_children, signal) {
        signal?.done();
      },
      schedule: (task) => task(),
      onRuntimeReady(wiring) {
        wiring.attach('event', [
          [EVENT_ROOT_TARGET_CAP, () => tokens[i]!],
          [EVENT_GLOBAL_TARGET_CAP, () => tokens[0]!],
        ]);
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, tokens[i]!],
          [CONTEXT_PARENT_CAP, getParent],
        ]);
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, tokens[i]!],
          [ANATOMY_PARENT_CAP, getParent],
          [ANATOMY_GET_PROTO_CAP, (inst: object) => protos.get(inst) ?? null],
        ]);
        wiring.attach('as-trigger', [
          [AS_TRIGGER_INSTANCE_CAP, tokens[i]!],
          [AS_TRIGGER_PARENT_CAP, getParent],
          [AS_TRIGGER_GET_PROTO_CAP, (inst: object) => protos.get(inst) ?? null],
        ]);
        wiring.attach('expose-state', [
          [EXPOSES_RECORD_SINK_CAP, (next: any) => (exposes[i] = next)],
        ]);
      },
    })
  );
  return {
    sessions,
    exposes,
    async disposeAll() {
      for (const s of [...sessions].reverse()) await s.dispose();
    },
  };
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('Tree, virtual list, calendar, data table, and resizable state', () => {
  it('treeItem repeatable unmount preserves node metadata instead of poisoning the tree with invalid=true', async () => {
    const tree = makeSessionTree([
      { proto: treeRoot, props: {} },
      { proto: treeItem, props: { nodeKey: 'a', textValue: 'Alpha' }, parent: 0 },
      { proto: treeItem, props: { nodeKey: 'b', textValue: 'Beta' }, parent: 0 },
    ]);
    try {
      for (const s of tree.sessions) s.mount();
      expect(tree.exposes[0].invalid.get()).toBe(false);
      expect(tree.exposes[1].hidden.get()).toBe(false);

      await tree.sessions[2]!.unmount();
      expect(tree.exposes[0].invalid.get()).toBe(false);
      expect(tree.exposes[1].hidden.get()).toBe(false);
    } finally {
      await tree.disposeAll();
    }
  });

  it('treeItem prevents default page scroll on Space selection', async () => {
    const root = document.createElement('base-tree-root') as any;
    const item = document.createElement('base-tree-item') as any;
    setElementProps(item, { nodeKey: 'a', textValue: 'Alpha' });
    root.append(item);
    document.body.appendChild(root);
    await flush();

    item.focus();
    await flush();
    const spaceDown = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    item.dispatchEvent(spaceDown);
    expect(spaceDown.defaultPrevented).toBe(true);
  });

  it('attachWebVirtualList keeps in-order visible DOM nodes stationary on scroll/refresh to preserve focus', () => {
    const collection = createWindowedCollection({ overscanItems: 1, maxMaterializedItems: 10 });
    collection.setItems(Array.from({ length: 20 }, (_, i) => `k${i}`));
    const viewport = document.createElement('div');
    const content = document.createElement('div');
    viewport.append(content);
    document.body.appendChild(viewport);
    Object.defineProperty(viewport, 'clientHeight', { value: 120, configurable: true });

    const buttons = new Map<string, HTMLButtonElement>();
    const host = attachWebVirtualList({
      viewport,
      content,
      collection,
      estimateSize: 36,
      renderItem: (key) => {
        const row = document.createElement('div');
        const btn = document.createElement('button');
        btn.textContent = key;
        buttons.set(key, btn);
        row.append(btn);
        return row;
      },
    });
    try {
      const btn = buttons.get('k1')!;
      btn.focus();
      expect(document.activeElement).toBe(btn);

      const insertSpy = vi.spyOn(content, 'insertBefore');
      // 10px scroll keeps the exact same visible window -> 0 insertBefore moves.
      viewport.scrollTop = 10;
      host.refresh();
      expect(insertSpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(btn);

      // 40px scroll appends a new row at the end -> only the newly created row is inserted.
      viewport.scrollTop = 40;
      host.refresh();
      expect(insertSpy.mock.calls.every(([node]) => node !== btn.parentElement)).toBe(true);
      expect(document.activeElement).toBe(btn);
    } finally {
      host.dispose();
    }
  });

  it('calendar outside-month range selection keeps the selected date active and moves keyboard focus to it', async () => {
    const root = document.createElement('base-calendar-root') as any;
    const grid = document.createElement('base-calendar-grid') as any;
    setElementProps(root, {
      mode: 'range',
      defaultMonth: '2026-10',
      defaultRange: { from: '2026-10-28' },
      fixedWeeks: true,
    });
    const dates = ['2026-10-28', '2026-11-01', '2026-11-05'];
    const days = dates.map((date) => {
      const day = document.createElement('base-calendar-day') as any;
      setElementProps(day, { date });
      grid.append(day);
      return day;
    });
    root.append(grid);
    document.body.appendChild(root);
    await flush();

    const outsideDay = days[2]!;
    outsideDay.focus();
    await flush();
    outsideDay.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    outsideDay.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    await flush();

    expect(root.getExposes().month.get()).toBe('2026-11');
    expect(outsideDay.tabIndex).toBe(0);
    expect(days[1]!.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(outsideDay);
  });

  it('dataTableRoot guards publish() against reentrant prop overwrites and clones emitted selectedKeys', async () => {
    const rows = [{ id: 'a', name: 'Alpha' }];
    const root = document.createElement('base-data-table-root') as any;
    setElementProps(root, { rows });

    let latestCtx: any = null;
    const probeProto = {
      name: 'wave5-data-table-ctx-probe',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup(def: any) {
        def.context.subscribe(DATA_TABLE_CONTEXT, (_run: any, next: any) => {
          latestCtx = next;
        });
      },
    };
    AdaptToWebComponent(probeProto as any);
    const probe = document.createElement('wave5-data-table-ctx-probe');
    root.append(probe);
    document.body.appendChild(root);
    await flush();

    // Mutating selectionChange detail.selectedKeys must not corrupt internal selected state.
    root.addEventListener('selectionChange', (e: CustomEvent<{ selectedKeys: string[] }>) => {
      e.detail.selectedKeys.push('mutated');
    });
    expect(root.getExposes().requestSelection('a')).toBe(true);
    expect(root.getExposes().getSelectedKeys()).toEqual(['a']);

    // Reentrant prop update inside filteredCount observer must not be clobbered by outer publish().
    const unsub = root.getExposes().filteredCount.subscribe((e: any) => {
      if (e.type === 'next' && e.next === 0) {
        setElementProps(root, {
          rows,
          filter: 'nomatch',
          disabled: true,
          columnVisibility: { name: false },
        });
      }
    });
    try {
      setElementProps(root, { rows, filter: 'nomatch' });
      await flush();
      expect(latestCtx?.disabled).toBe(true);
      expect(latestCtx?.columnVisibility).toEqual({ name: false });
    } finally {
      unsub?.();
    }
  });

  it('treeToggle, dataTableNext, and resizableHandle sync initial state in onCreated before mount', async () => {
    const t = makeSessionTree([
      { proto: treeRoot, props: { disabled: true } },
      { proto: treeToggle, props: { nodeKey: 'a' }, parent: 0 },
    ]);
    const dt = makeSessionTree([
      { proto: dataTableRoot, props: { disabled: true, rows: [] } },
      { proto: dataTableNext, props: {}, parent: 0 },
    ]);
    const rz = makeSessionTree([
      {
        proto: resizableRoot,
        props: { orientation: 'vertical', disabled: true, defaultSizes: [30, 70] },
      },
      { proto: resizableHandle, props: { index: 0 }, parent: 0 },
    ]);
    try {
      expect(t.exposes[1].disabled.get()).toBe(true);
      expect(dt.exposes[1].disabled.get()).toBe(true);
      expect(rz.exposes[1].disabled.get()).toBe(true);
      expect(rz.exposes[1].value.get()).toBe(30);
    } finally {
      await rz.disposeAll();
      await dt.disposeAll();
      await t.disposeAll();
    }
  });
});
