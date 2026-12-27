import { describe, expect, it } from 'vitest';
import {
  asAccessible,
  definePrototype,
  type AccessibleCheckedValue,
  type AccessibleHasPopupValue,
  type AccessibleLiveValue,
} from '@proto.ui/core/authoring';
import { createMountedReactAdapter } from './utils/fake-react';

describe('FR-1: React adapter typed accessible state projection', () => {
  it('projects Button/Toggle, Checkbox (boolean + tri-state), Tabs, Dialog, Form, and Data Table states to DOM ARIA attributes', () => {
    // 1. Button / Toggle
    const ToggleProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'fr1-toggle',
      setup(def) {
        const props = def.props.define({ disabled: { type: 'boolean', default: false } });
        const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
        const toggle = def.action('toggle', (run) => {
          if (!run.get(props.disabled)) run.set(pressed, !run.get(pressed));
        });
        const a11y = asAccessible();
        a11y.role('button');
        a11y.state('pressed', pressed);
        a11y.state('disabled', props.disabled);
        a11y.action('activate', toggle);
        def.expose.action('toggle', toggle);
        return (r) => r.el('button', {}, ['Mute']);
      },
    });
    const toggleView = createMountedReactAdapter(ToggleProto, { disabled: false });
    expect(toggleView.root!.getAttribute('role')).toBe('button');
    expect(toggleView.root!.getAttribute('aria-pressed')).toBe('false');
    expect(toggleView.root!.getAttribute('aria-disabled')).toBe('false');
    (toggleView.ref.current.getExposes().toggle as () => void)();
    expect(toggleView.root!.getAttribute('aria-pressed')).toBe('true');
    toggleView.update({ disabled: true });
    expect(toggleView.root!.getAttribute('aria-disabled')).toBe('true');
    toggleView.unmount();

    // 2. Checkbox (tri-state checked + readOnly + required + disabled)
    const CheckboxProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'fr1-checkbox',
      setup(def) {
        const checked = def.state.define<AccessibleCheckedValue>('checked', {
          initialize: () => 'false',
        });
        const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
        const required = def.state.define<boolean>('required', { initialize: () => true });
        const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
        const a11y = asAccessible();
        a11y.role('checkbox');
        a11y.state('checked', checked);
        a11y.state('readOnly', readOnly);
        a11y.state('required', required);
        a11y.state('disabled', disabled);
        def.expose.action(
          'setMixed',
          def.action('setMixed', (run) => {
            run.set(checked, 'mixed');
            run.set(readOnly, true);
          })
        );
        def.expose.action(
          'setChecked',
          def.action('setChecked', (run) => {
            run.set(checked, 'true');
            run.set(required, false);
          })
        );
        return (r) => r.el('div', {}, ['Accept']);
      },
    });
    const cbView = createMountedReactAdapter(CheckboxProto);
    expect(cbView.root!.getAttribute('role')).toBe('checkbox');
    expect(cbView.root!.getAttribute('aria-checked')).toBe('false');
    expect(cbView.root!.getAttribute('aria-readonly')).toBe('false');
    expect(cbView.root!.getAttribute('aria-required')).toBe('true');
    expect(cbView.root!.getAttribute('aria-disabled')).toBe('false');
    (cbView.ref.current.getExposes().setMixed as () => void)();
    expect(cbView.root!.getAttribute('aria-checked')).toBe('mixed');
    expect(cbView.root!.getAttribute('aria-readonly')).toBe('true');
    (cbView.ref.current.getExposes().setChecked as () => void)();
    expect(cbView.root!.getAttribute('aria-checked')).toBe('true');
    expect(cbView.root!.getAttribute('aria-required')).toBe('false');
    cbView.unmount();

    // 3. Tabs (selected + disabled)
    const TabProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'fr1-tab',
      setup(def) {
        const selected = def.state.define<boolean>('selected', { initialize: () => false });
        const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
        const a11y = asAccessible();
        a11y.role('tab');
        a11y.state('selected', selected);
        a11y.state('disabled', disabled);
        def.expose.action(
          'select',
          def.action('select', (run) => run.set(selected, true))
        );
        return (r) => r.el('button', {}, ['Overview']);
      },
    });
    const tabView = createMountedReactAdapter(TabProto);
    expect(tabView.root!.getAttribute('role')).toBe('tab');
    expect(tabView.root!.getAttribute('aria-selected')).toBe('false');
    (tabView.ref.current.getExposes().select as () => void)();
    expect(tabView.root!.getAttribute('aria-selected')).toBe('true');
    tabView.unmount();

    // 4. Dialog Trigger (expanded + hasPopup) & Dialog Content (modal)
    const DialogTriggerProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'fr1-dialog-trigger',
      setup(def) {
        const expanded = def.state.define<boolean>('expanded', { initialize: () => false });
        const hasPopup = def.state.define<AccessibleHasPopupValue>('hasPopup', {
          initialize: () => 'dialog',
        });
        const a11y = asAccessible();
        a11y.role('button');
        a11y.state('expanded', expanded);
        a11y.state('hasPopup', hasPopup);
        def.expose.action(
          'open',
          def.action('open', (run) => {
            run.set(expanded, true);
            run.set(hasPopup, 'menu');
          })
        );
        return (r) => r.el('button', {}, ['Open']);
      },
    });
    const triggerView = createMountedReactAdapter(DialogTriggerProto);
    expect(triggerView.root!.getAttribute('aria-expanded')).toBe('false');
    expect(triggerView.root!.getAttribute('aria-haspopup')).toBe('dialog');
    (triggerView.ref.current.getExposes().open as () => void)();
    expect(triggerView.root!.getAttribute('aria-expanded')).toBe('true');
    expect(triggerView.root!.getAttribute('aria-haspopup')).toBe('menu');
    triggerView.unmount();

    const DialogContentProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'fr1-dialog-content',
      setup(def) {
        const modal = def.state.define<boolean>('modal', { initialize: () => true });
        const a11y = asAccessible();
        a11y.role('dialog');
        a11y.state('modal', modal);
        def.expose.action(
          'setNonModal',
          def.action('setNonModal', (run) => run.set(modal, false))
        );
        return (r) => r.el('div', {}, ['Content']);
      },
    });
    const dialogView = createMountedReactAdapter(DialogContentProto);
    expect(dialogView.root!.getAttribute('role')).toBe('dialog');
    expect(dialogView.root!.getAttribute('aria-modal')).toBe('true');
    (dialogView.ref.current.getExposes().setNonModal as () => void)();
    expect(dialogView.root!.getAttribute('aria-modal')).toBe('false');
    dialogView.unmount();

    // 5. Form / Live Status (busy + live + atomic + required + readOnly)
    const FormStatusProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'fr1-form-status',
      setup(def) {
        const busy = def.state.define<boolean>('busy', { initialize: () => false });
        const live = def.state.define<AccessibleLiveValue>('live', { initialize: () => 'polite' });
        const atomic = def.state.define<boolean>('atomic', { initialize: () => true });
        const a11y = asAccessible();
        a11y.role('status');
        a11y.state('busy', busy);
        a11y.state('live', live);
        a11y.state('atomic', atomic);
        def.expose.action(
          'submit',
          def.action('submit', (run) => {
            run.set(busy, true);
            run.set(live, 'assertive');
            run.set(atomic, false);
          })
        );
        return (r) => r.el('div', {}, ['Ready']);
      },
    });
    const formView = createMountedReactAdapter(FormStatusProto);
    expect(formView.root!.getAttribute('aria-busy')).toBe('false');
    expect(formView.root!.getAttribute('aria-live')).toBe('polite');
    expect(formView.root!.getAttribute('aria-atomic')).toBe('true');
    (formView.ref.current.getExposes().submit as () => void)();
    expect(formView.root!.getAttribute('aria-busy')).toBe('true');
    expect(formView.root!.getAttribute('aria-live')).toBe('assertive');
    expect(formView.root!.getAttribute('aria-atomic')).toBe('false');
    formView.unmount();

    // 6. Data Table Root (rowCount, columnCount) & Cell (rowIndex, columnIndex, rowSpan, columnSpan)
    const TableRootProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'fr1-table-root',
      setup(def) {
        const rowCount = def.state.define<number>('rowCount', { initialize: () => 5 });
        const columnCount = def.state.define<number>('columnCount', { initialize: () => 3 });
        const a11y = asAccessible();
        a11y.role('table');
        a11y.state('rowCount', rowCount);
        a11y.state('columnCount', columnCount);
        def.expose.action(
          'setUnknownAndEmpty',
          def.action('setUnknownAndEmpty', (run) => {
            run.set(rowCount, -1);
            run.set(columnCount, 0);
          })
        );
        return (r) => r.el('div', {}, ['Table']);
      },
    });
    const tableView = createMountedReactAdapter(TableRootProto);
    expect(tableView.root!.getAttribute('role')).toBe('table');
    expect(tableView.root!.getAttribute('aria-rowcount')).toBe('5');
    expect(tableView.root!.getAttribute('aria-colcount')).toBe('3');
    (tableView.ref.current.getExposes().setUnknownAndEmpty as () => void)();
    expect(tableView.root!.getAttribute('aria-rowcount')).toBe('-1');
    expect(tableView.root!.hasAttribute('aria-colcount')).toBe(false);
    tableView.unmount();

    const TableCellProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'fr1-table-cell',
      setup(def) {
        const rowIndex = def.state.define<number>('rowIndex', { initialize: () => 2 });
        const columnIndex = def.state.define<number>('columnIndex', { initialize: () => 3 });
        const rowSpan = def.state.define<number>('rowSpan', { initialize: () => 1 });
        const columnSpan = def.state.define<number>('columnSpan', { initialize: () => 2 });
        const a11y = asAccessible();
        a11y.role('cell');
        a11y.state('rowIndex', rowIndex);
        a11y.state('columnIndex', columnIndex);
        a11y.state('rowSpan', rowSpan);
        a11y.state('columnSpan', columnSpan);
        def.expose.action(
          'clearInvalid',
          def.action('clearInvalid', (run) => {
            run.set(rowIndex, 0);
            run.set(columnIndex, -1);
            run.set(rowSpan, 1.5);
            run.set(columnSpan, Number.NaN);
          })
        );
        return (r) => r.el('div', {}, ['Cell']);
      },
    });
    const cellView = createMountedReactAdapter(TableCellProto);
    expect(cellView.root!.getAttribute('aria-rowindex')).toBe('2');
    expect(cellView.root!.getAttribute('aria-colindex')).toBe('3');
    expect(cellView.root!.getAttribute('aria-rowspan')).toBe('1');
    expect(cellView.root!.getAttribute('aria-colspan')).toBe('2');
    (cellView.ref.current.getExposes().clearInvalid as () => void)();
    expect(cellView.root!.hasAttribute('aria-rowindex')).toBe(false);
    expect(cellView.root!.hasAttribute('aria-colindex')).toBe(false);
    expect(cellView.root!.hasAttribute('aria-rowspan')).toBe(false);
    expect(cellView.root!.hasAttribute('aria-colspan')).toBe(false);
    cellView.unmount();
  });
});
