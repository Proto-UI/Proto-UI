// @vitest-environment node
import { expect, it } from 'vitest';
import { useShadowBrowserHarness } from '../../../adapters/web-component/test/helpers/shadow-browser-harness';
import {
  renderProtoShadowSplitStyleArtifact,
  renderProtoStyleTokenCss,
} from '../../../cli/src/services/proto-style-css';

const harness = useShadowBrowserHarness(`
  export { setElementProps as setProps } from './packages/adapters/web-component/src';
  export { default as button } from './packages/prototypes/base/src/button/button.proto';
  export { default as text } from './packages/prototypes/base/src/text/root.proto';
  export { default as input } from './packages/prototypes/base/src/input/root.proto';
  export { default as textarea } from './packages/prototypes/base/src/textarea/root.proto';
  export { tableRoot, tableRow, tableCell, tableHeaderCell } from './packages/prototypes/base/src/table';
  export { popoverRoot, popoverContent } from './packages/prototypes/base/src/popover';
`);
it('migrated corpus uses the sole carrier in native browser layout, controls and portal movement', async () => {
  const page = await harness.browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.addScriptTag({ content: harness.script });
    await page.addStyleTag({
      content: renderProtoStyleTokenCss(['hidden', 'z-50', 'overflow-y-auto', 'select-none']),
    });
    const result = await page.evaluate(
      async (artifact) => {
        const p = (window as any).Closeout;
        const settle = () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          );
        let seq = 0;
        const owned: HTMLElement[] = [];
        const make = (proto: any, props = {}, shadow: any = false): any => {
          const Element = p.adapt(proto, { registerAs: `pilot-native-${++seq}`, shadow });
          const element = new Element();
          p.setProps(element, props);
          owned.push(element);
          return element;
        };
        try {
          const splitButton = make(
            p.button,
            {},
            { mode: 'open', presentation: 'split', styleArtifact: artifact }
          );
          document.body.append(splitButton);
          await settle();
          const hostSplitRefined =
            splitButton.shadowRoot.querySelector('[part="surface"]')?.getAttribute('role') ===
              'button' && !splitButton.hasAttribute('role');
          const button = make(p.button),
            text = make(p.text);
          const content = document.createElement('span');
          content.textContent = 'Action';
          button.append(content);
          text.append('Text');
          document.body.append(button, text);
          await settle();
          button.getExposes().focusSelf();
          const action = {
            role: button.getAttribute('role'),
            focused: document.activeElement === button,
            children: button.children.length,
            caller: button.firstElementChild === content,
            display: getComputedStyle(button).display,
            childRole: content.getAttribute('role'),
          };
          const neutral = {
            display: getComputedStyle(text).display,
            width: text.getBoundingClientRect().width,
            content: text.textContent,
          };
          const controls: any[] = [];
          for (const proto of [p.input, p.textarea])
            for (const shadow of [
              false,
              true,
              { mode: 'open', presentation: 'split', styleArtifact: artifact },
            ]) {
              const host = make(proto, { defaultValue: 'Draft' }, shadow);
              document.body.append(host);
              await settle();
              const surface = (host.shadowRoot ?? host).querySelector('[part="surface"]');
              host.getExposes().focusSelf();
              await settle();
              controls.push({
                tag: surface.localName,
                value: surface.value,
                display: getComputedStyle(surface).display,
                focused: (host.shadowRoot?.activeElement ?? document.activeElement) === surface,
                parts: (host.shadowRoot ?? host).querySelectorAll('[part="surface"]').length,
                shellRole: host.getAttribute('role'),
                shellTab: host.getAttribute('tabindex'),
                children: surface.children.length,
              });
            }
          const table = make(p.tableRoot),
            row = make(p.tableRow),
            header = make(p.tableHeaderCell, { headerKey: 'name', headerKind: 'column' }),
            cell = make(p.tableCell, { headers: ['name'] });
          cell.append('Ada');
          header.append('Name');
          row.append(header, cell);
          table.append(row);
          document.body.append(table);
          await settle();
          const tr = row.querySelector('tr'),
            td = cell.querySelector('td'),
            th = header.querySelector('th');
          const tableFacts = {
            valid: table.getExposes().getStructure().valid,
            rowDisplay: getComputedStyle(tr).display,
            cellDisplay: getComputedStyle(td).display,
            headerDisplay: getComputedStyle(th).display,
            rowRole: tr.getAttribute('role'),
            cellRole: td.getAttribute('role'),
            headerRole: th.getAttribute('role'),
            shellRoles: [row, cell, header].map((x) => x.getAttribute('role')),
            text: td.textContent,
          };
          const panels = [];
          for (const shadow of [
            false,
            { mode: 'open', presentation: 'split', styleArtifact: artifact },
          ]) {
            const popover = make(p.popoverRoot, { open: true }),
              panel = make(p.popoverContent, {}, shadow);
            const caller = document.createElement('span');
            caller.textContent = 'Panel child';
            panel.append(caller);
            popover.append(panel);
            document.body.append(popover);
            await settle();
            const owner = shadow ? panel.shadowRoot.querySelector('[part="surface"]') : panel;
            const openPanel = {
              role: owner.getAttribute('role'),
              display: getComputedStyle(owner).display,
              overflow: getComputedStyle(owner).overflowY,
              caller: panel.contains(caller),
              childRole: caller.getAttribute('role'),
              parts: (panel.shadowRoot ?? panel).querySelectorAll('[part="surface"]').length,
              portalled: !popover.contains(panel) && document.body.contains(panel),
              tokens: owner.getAttribute('data-pui-style'),
              shellRole: shadow ? panel.getAttribute('role') : null,
              callerProjected: shadow
                ? owner.querySelector('slot').assignedNodes().includes(caller)
                : owner.contains(caller),
            };
            p.setProps(popover, { open: false });
            await new Promise((resolve) => setTimeout(resolve, 260));
            await settle();
            panels.push({
              split: !!shadow,
              openPanel,
              closedPanel: {
                connected: panel.isConnected,
                display: getComputedStyle(panel).display,
                caller: panel.contains(caller),
              },
            });
          }
          return { action, neutral, controls, tableFacts, panels, hostSplitRefined };
        } finally {
          for (const element of owned.reverse()) element.remove();
          await settle();
        }
      },
      renderProtoShadowSplitStyleArtifact([
        'select-none',
        'hidden',
        'z-50',
        'overflow-y-auto',
        'max-w-[var(--proto-ui-available-width)]',
        'max-h-[var(--proto-ui-available-height)]',
      ])
    );
    expect(errors).toEqual([]);
    expect(result.hostSplitRefined).toBe(true);
    expect(result.action).toEqual({
      role: 'button',
      focused: true,
      children: 1,
      caller: true,
      display: 'block',
      childRole: null,
    });
    expect(result.neutral).toEqual({ display: 'contents', width: 0, content: 'Text' });
    expect(result.controls).toHaveLength(6);
    for (const control of result.controls)
      expect(control).toMatchObject({
        value: 'Draft',
        display: 'inline-block',
        focused: true,
        parts: 1,
        shellRole: null,
        shellTab: null,
        children: 0,
      });
    expect(result.tableFacts).toEqual({
      valid: true,
      rowDisplay: 'table-row',
      cellDisplay: 'table-cell',
      headerDisplay: 'table-cell',
      rowRole: 'row',
      cellRole: 'cell',
      headerRole: 'columnheader',
      shellRoles: [null, null, null],
      text: 'Ada',
    });
    for (const { split, openPanel, closedPanel } of result.panels) {
      expect(openPanel).toMatchObject({
        role: 'dialog',
        display: 'block',
        overflow: 'auto',
        caller: true,
        childRole: null,
        parts: split ? 1 : 0,
        portalled: true,
        shellRole: null,
        callerProjected: true,
      });
      expect(openPanel.tokens).toContain('overflow-y-auto');
      expect(closedPanel.display === 'none' || !closedPanel.connected).toBe(true);
    }
  } finally {
    await page.close();
  }
});
