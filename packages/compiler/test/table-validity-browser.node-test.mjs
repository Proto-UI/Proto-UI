import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { createParts, webEmitters } from './fixtures/web-hosts.mjs';
import { inputTraces } from './fixtures/input-consumer.mjs';
import { tableValiditySource } from './fixtures/table-validity.mjs';
async function traceValidity({ target }) {
  const a = window.consumer,
    host = document.body.appendChild(document.createElement('main'));
  let state = {
    dup: false,
    heads: true,
    span: 1,
    extraCaption: false,
    aRefs: [],
    cellRefs: ['a'],
    aKind: 'column',
    reverse: false,
    orphan: false,
  };
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  };
  let draw, dispose;
  const headers = (s) => {
    const items = [
      { name: 'a', rowSpan: s.span, headers: s.aRefs, kind: s.aKind, text: 'Alpha' },
      { name: 'b', rowSpan: 1, text: 'Beta' },
      { name: s.dup ? 'b' : 'c', rowSpan: 1, text: 'Gamma' },
    ];
    return s.heads ? (s.reverse ? [items[1], items[0], items[2]] : items) : [];
  };
  if (target === 'react') {
    const { createRoot, createElement: h, flushSync, Root, Row, Header, Cell, Caption } = a;
    const root = createRoot(host);
    draw = () =>
      flushSync(() =>
        root.render(
          h(Root, {}, [
            h(Caption, { key: 'cap' }, 'Caption'),
            ...(state.extraCaption ? [h(Caption, { key: 'dup' }, 'Extra')] : []),
            h(
              Row,
              { key: 'r1' },
              headers(state).map((h1, i) =>
                h(
                  Header,
                  {
                    key: h1.text,
                    name: h1.name,
                    rowSpan: h1.rowSpan,
                    headers: h1.headers ?? [],
                    kind: h1.kind ?? 'column',
                  },
                  h1.text
                )
              )
            ),
            h(Row, { key: 'r2' }, h(Cell, { headers: state.cellRefs }, 'Value 42')),
          ])
        )
      );
    dispose = () => flushSync(() => root.unmount());
  } else if (target === 'vue3') {
    const { createApp, h, ref, nextTick, Root, Row, Header, Cell, Caption } = a;
    const v = ref(state);
    const app = createApp({
      render: () =>
        h(Root, {}, () => [
          h(Caption, { key: 'cap' }, () => 'Caption'),
          ...(v.value.extraCaption ? [h(Caption, { key: 'dup' }, () => 'Extra')] : []),
          h(Row, { key: 'r1' }, () =>
            headers(v.value).map((h1, i) =>
              h(
                Header,
                {
                  key: h1.text,
                  name: h1.name,
                  rowSpan: h1.rowSpan,
                  headers: h1.headers ?? [],
                  kind: h1.kind ?? 'column',
                },
                () => h1.text
              )
            )
          ),
          h(Row, { key: 'r2' }, () => h(Cell, { headers: v.value.cellRefs }, () => 'Value 42')),
        ]),
    });
    app.mount(host);
    draw = async () => {
      v.value = state;
      await nextTick();
    };
    dispose = () => app.unmount();
  } else if (target === 'vue2') {
    const { Vue, Root, Row, Header, Cell, Caption } = a;
    const vm = new Vue({
      data: () => ({ v: state }),
      render(h) {
        return h(Root, {}, [
          h(Caption, { key: 'cap' }, ['Caption']),
          ...(this.v.extraCaption ? [h(Caption, { key: 'dup' }, ['Extra'])] : []),
          h(
            Row,
            { key: 'r1' },
            headers(this.v).map((h1, i) =>
              h(
                Header,
                {
                  key: h1.text,
                  props: {
                    name: h1.name,
                    rowSpan: h1.rowSpan,
                    headers: h1.headers ?? [],
                    kind: h1.kind ?? 'column',
                  },
                },
                [h1.text]
              )
            )
          ),
          h(Row, { key: 'r2' }, [h(Cell, { props: { headers: this.v.cellRefs } }, ['Value 42'])]),
        ]);
      },
    }).$mount(host);
    draw = async () => {
      vm.v = state;
      await vm.$nextTick();
    };
    dispose = () => {
      vm.$destroy();
      vm.$el.remove();
    };
  } else {
    const adapter = target === 'adapter',
      parts = { Root: a.Root, Row: a.Row, Header: a.Header, Cell: a.Cell, Caption: a.Caption };
    for (const [k, p] of Object.entries(parts)) {
      const tag = 'global-validity-probe-' + k.toLowerCase();
      if (adapter) parts[k] = a.AdaptToWebComponent(p, { registerAs: tag });
      else customElements.define(tag, p);
    }
    const root = new parts.Root(),
      row1 = new parts.Row(),
      row2 = new parts.Row(),
      cap = new parts.Caption(),
      extra = new parts.Caption(),
      cell = new parts.Cell(),
      hs = [new parts.Header(), new parts.Header(), new parts.Header()];
    const set = (el, values) => (adapter ? a.setElementProps(el, values) : el.setProps(values));
    hs.forEach((h, i) => (h.textContent = ['Alpha', 'Beta', 'Gamma'][i]));
    cap.textContent = 'Caption';
    extra.textContent = 'Extra';
    cell.textContent = 'Value 42';
    set(cell, { headers: ['a'] });
    root.append(cap, row1, row2);
    row2.append(cell);
    host.append(root);
    draw = () => {
      const wanted = headers(state);
      if (wanted.length && !row1.contains(hs[0])) row1.append(...hs);
      if (!wanted.length) hs.forEach((h) => h.remove());
      const nodeFor = (v) => hs[['Alpha', 'Beta', 'Gamma'].indexOf(v.text)];
      wanted.forEach((v) =>
        set(nodeFor(v), {
          name: v.name,
          rowSpan: v.rowSpan,
          headers: v.headers ?? [],
          kind: v.kind ?? 'column',
        })
      );
      if (wanted.length) {
        if (state.reverse && row1.firstElementChild !== hs[1]) row1.insertBefore(hs[1], hs[0]);
        if (!state.reverse && row1.firstElementChild !== hs[0]) row1.insertBefore(hs[0], hs[1]);
      }
      if (state.orphan && cell.parentElement !== root) root.append(cell);
      if (!state.orphan && cell.parentElement !== row2) row2.append(cell);
      if (state.extraCaption && !root.contains(extra)) root.append(extra);
      if (!state.extraCaption) extra.remove();
      set(cell, { headers: state.cellRefs });
    };
    dispose = () => root.remove();
  }
  let cell;
  const observations = {};
  const assess = () => {
    const roles = ['table', 'row', 'caption', 'columnheader', 'cell'].map(
      (role) => document.querySelectorAll('[role=' + role + ']').length
    );
    const current = document.querySelector('[role=cell]');
    if (current && !cell) cell = current;
    return {
      roles,
      relation: cell?.getAttribute('aria-labelledby') ?? null,
      identity: current === cell,
      text: cell?.textContent ?? null,
    };
  };
  async function step(label, next) {
    state = { ...state, ...next };
    await draw();
    const immediate = assess();
    await settle();
    observations[label] = { immediate, settled: assess() };
  }
  await step('valid', {});
  await step('duplicate-unreferenced', { dup: true });
  await step('dup-restored', { dup: false });
  await step('missing-header', { heads: false });
  await step('headers-restored', { heads: true });
  await step('overspan', { span: 3 });
  await step('span-restored', { span: 1 });
  await step('multiple-captions', { extraCaption: true });
  await step('caption-restored', { extraCaption: false });
  await step('downstream-header', { aRefs: ['b'] });
  await step('reordered-upstream', { reverse: true });
  await step('reordered-downstream', { reverse: false });
  await step('downstream-restored', { aRefs: [] });
  await step('self-header', { aRefs: ['a'] });
  await step('self-restored', { aRefs: [] });
  await step('bad-kind', { aKind: '' });
  await step('kind-restored', { aKind: 'column' });
  await step('missing-ref', { cellRefs: ['not-present'] });
  await step('missing-ref-restored', { cellRefs: ['a'] });
  await step('duplicate-ref', { cellRefs: ['a', 'a'] });
  await step('duplicate-ref-restored', { cellRefs: ['a'] });
  await step('empty-ref', { cellRefs: [] });
  await step('empty-ref-restored', { cellRefs: ['a'] });
  if (target === 'web-components' || target === 'adapter') {
    await step('actual-orphan', { orphan: true });
    await step('actual-orphan-restored', { orphan: false });
  }
  await dispose();
  await settle();
  return observations;
}
test('one actual Root validity governs all Table roles and relations', async (t) => {
  const id = 'base/global-table-validity-browser';
  const component = createParts([], { [id]: tableValiditySource })(id);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of [...Object.keys(webEmitters), 'adapter'])
    await t.test(target, async () => {
      const names = ['Root', 'Row', 'Header', 'Cell', 'Caption'];
      const code =
        target === 'adapter'
          ? tableValiditySource +
            "\nexport {AdaptToWebComponent,setElementProps} from '@proto.ui/adapter-web-component';"
          : webEmitters[target](component);
      const values = await inputTraces(
        browser,
        target,
        target === 'adapter' ? [...names, 'AdaptToWebComponent', 'setElementProps'] : names,
        { probe: code },
        traceValidity
      );
      for (const [label, entry] of Object.entries(values.probe)) {
        const valid =
          label === 'valid' || label.includes('restored') || label === 'reordered-upstream';
        const expected = valid ? [1, 2, 1, 3, 1] : [0, 0, 0, 0, 0];
        assert.deepEqual(entry.settled.roles, expected, label);
        assert.equal(Boolean(entry.settled.relation), valid, label);
        assert.equal(entry.settled.text, 'Value 42', label);
        if (valid) assert.equal(entry.settled.identity, true, label);
        if (
          [
            'duplicate-unreferenced',
            'overspan',
            'downstream-header',
            'self-header',
            'bad-kind',
            'missing-ref',
            'duplicate-ref',
            'empty-ref',
          ].includes(label)
        ) {
          assert.deepEqual(entry.immediate.roles, [0, 0, 0, 0, 0], label);
          assert.equal(entry.immediate.relation, null, label);
        }
      }
      assert.equal(
        Object.keys(values.probe).length,
        ['web-components', 'adapter'].includes(target) ? 25 : 23
      );
    });
});
