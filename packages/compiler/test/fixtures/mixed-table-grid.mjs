import { readFileSync } from 'node:fs';

export const MIXED_TABLE_SOURCE = readFileSync(
  new URL('./mixed-table-grid.proto.ts', import.meta.url),
  'utf8'
);

export async function mountMixedGrid({ target }) {
  const { Grid, Row, Header, Data } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  if (target === 'react') {
    const { createRoot, createElement: e, flushSync } = window.consumer;
    const root = createRoot(host);
    const rows = [];
    flushSync(() =>
      root.render(
        e(
          Grid,
          null,
          e(
            Row,
            {
              ref: (row) => {
                rows[0] = row;
              },
            },
            e(Header, null, 'H'),
            e(Data, null, 'D1')
          ),
          e(
            Row,
            {
              ref: (row) => {
                rows[1] = row;
              },
            },
            e(Data, null, 'D2')
          )
        )
      )
    );
    await Promise.resolve();
    flushSync(() => rows.forEach((row) => row.syncRow()));
    window.retireGrid = () => flushSync(() => root.unmount());
  } else if (target === 'vue3') {
    const { createApp, h, nextTick } = window.consumer;
    const rows = [];
    const app = createApp({
      render: () =>
        h(Grid, null, () => [
          h(
            Row,
            {
              ref: (row) => {
                rows[0] = row;
              },
            },
            () => [h(Header, null, () => 'H'), h(Data, null, () => 'D1')]
          ),
          h(
            Row,
            {
              ref: (row) => {
                rows[1] = row;
              },
            },
            () => [h(Data, null, () => 'D2')]
          ),
        ]),
    });
    app.mount(host);
    await nextTick();
    rows.forEach((row) => row.syncRow());
    await nextTick();
    window.retireGrid = () => app.unmount();
  } else if (target === 'vue2') {
    const { Vue } = window.consumer;
    const vm = new Vue({
      render: (h) =>
        h(Grid, [
          h(Row, { ref: 'row1' }, [h(Header, ['H']), h(Data, ['D1'])]),
          h(Row, { ref: 'row2' }, [h(Data, ['D2'])]),
        ]),
    }).$mount(host);
    await vm.$nextTick();
    vm.$refs.row1.handle.syncRow();
    vm.$refs.row2.handle.syncRow();
    await vm.$nextTick();
    window.retireGrid = () => {
      vm.$destroy();
      vm.$el.remove();
    };
  } else {
    for (const [name, part] of Object.entries({ Grid, Row, Header, Data }))
      customElements.define('grid-fixture-' + name.toLowerCase(), part);
    const grid = new Grid(),
      row1 = new Row(),
      row2 = new Row();
    const header = new Header(),
      data1 = new Data(),
      data2 = new Data();
    header.textContent = 'H';
    data1.textContent = 'D1';
    data2.textContent = 'D2';
    row1.append(header, data1);
    row2.append(data2);
    grid.append(row1, row2);
    host.append(grid);
    await Promise.resolve();
    row1.syncRow();
    row2.syncRow();
    window.retireGrid = () => host.remove();
  }
}
