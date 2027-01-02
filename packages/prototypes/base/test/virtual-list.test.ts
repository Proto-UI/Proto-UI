import { it, expect } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { definePrototype } from '@proto.ui/core/authoring';
import { asVirtualListViewport } from '@proto.ui/prototypes-base/virtual-list/viewport/proto';
import { createWindowedCollection } from '../src/virtual-list/model';
import { attachWebVirtualList } from '../src/virtual-list/web';
import virtualDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-base-virtual-list.demo';
it('keeps complete identity while committing only bounded ranges and rejecting stale work', () => {
  const c = createWindowedCollection({ overscanItems: 2, maxMaterializedItems: 8 });
  c.setItems(Array.from({ length: 100 }, (_, i) => `k${i}`));
  const first = c.propose(10, 14)!;
  expect(first.keys).toHaveLength(8);
  const next = c.propose(20, 23)!;
  expect(c.commit(first, first.keys)).toBe(false);
  expect(c.commit(next, next.keys)).toBe(true);
  expect(c.snapshot().keys).toHaveLength(100);
  c.setItems(['new', ...c.snapshot().keys]);
  expect(c.commit(next, next.keys)).toBe(false);
  expect(() => c.setItems(['a', 'a'])).toThrow();
  expect(c.propose(0, 20)).toBe(null);
});
it('materializes actual bounded Web elements, keeps keyed identity and cleans up', () => {
  const c = createWindowedCollection({ overscanItems: 1, maxMaterializedItems: 20 });
  c.setItems(Array.from({ length: 100 }, (_, i) => `k${i}`));
  const viewport = document.createElement('div'),
    content = document.createElement('div');
  viewport.append(content);
  Object.defineProperty(viewport, 'clientHeight', { value: 100 });
  const host = attachWebVirtualList({
    viewport,
    content,
    collection: c,
    estimateSize: 20,
    renderItem: (key) => {
      const row = document.createElement('div');
      row.textContent = key;
      return row;
    },
  });
  expect(content.querySelectorAll('[role=listitem]').length).toBeLessThan(20);
  expect(c.snapshot().status).toBe('committed');
  const first = content.querySelector('[role=listitem]');
  host.refresh();
  expect(content.querySelector('[role=listitem]')).toBe(first);
  expect(host.ensureVisible('k90', 'start')).toBe(true);
  expect(c.snapshot().materializedKeys).toContain('k90');
  host.dispose();
  expect(content.children.length).toBe(0);
  expect(c.snapshot().status).toBe('idle');
});

it('rejects forged logical contents and invalidates in-flight work on policy change', () => {
  const collection = createWindowedCollection();
  collection.setItems(['a', 'b', 'c']);
  const request = collection.propose(0, 2)!;
  expect(collection.commit({ ...request, keys: ['foreign'] }, ['foreign'])).toBe(false);
  collection.configure({ maxMaterializedItems: 1 });
  expect(collection.commit(request, request.keys)).toBe(false);
  expect(collection.propose(0, 2)).toBe(null);
});

it('authors the full thousand-key DemoSpec without expanding physical views', () => {
  expect(virtualDemo.root.props.itemKeys).toHaveLength(1000);
  expect(new Set(virtualDemo.root.props.itemKeys).size).toBe(1000);
  expect(virtualDemo.root.props.itemKeys.at(-1)).toBe('row-1000');
});

it('uses the native viewport focus handles and inherited ScrollArea exposures on one host', async () => {
  const consumer = definePrototype({
    name: 'test-authoring-virtual-list-viewport',
    setup() {
      const viewport = asVirtualListViewport();
      return (r) =>
        r.el('div', {}, [
          r.get(viewport.focusVisible) ? 'keyboard focused' : 'not focused',
          r.slot(),
        ]);
    },
  });
  AdaptToWebComponent(consumer);
  const viewport = document.createElement(consumer.name) as HTMLElement & {
    getExposes(): Record<string, { get(): unknown }>;
  };
  viewport.append(document.createTextNode('slotted row'));
  document.body.append(viewport);
  try {
    for (let i = 0; i < 12; i++) await Promise.resolve();
    const facts = viewport.getExposes();
    expect(facts.focused.get()).toBe(false);
    expect(facts.focusVisible.get()).toBe(false);
    expect(facts.scrollYPosition.get()).toBe(0);
    expect(facts.scrollXPosition.get()).toBe(0);
    expect(viewport.textContent).toContain('not focused');
    expect(viewport.textContent).toContain('slotted row');
  } finally {
    viewport.remove();
  }
});
