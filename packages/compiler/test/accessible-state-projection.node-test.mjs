import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { PROTO_TARGETS } from '../src/ir.ts';
import { TARGET_DESCRIPTIONS } from '../src/target-description.ts';
import { emitTargetSync } from '../src/target-dispatch.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { loadGenerated } from './fixtures/load-generated.mjs';
import { guardedMultiSelectableSource } from './fixtures/a11y-programs.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');

function produce(source, publicName, { expectProduced = true } = {}) {
  const entry = path.join(import.meta.dirname, `__fr1_${publicName}.proto.ts`);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
  });
  if (expectProduced) {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result.component;
  }
  return result;
}

const loadReactComponent = (text, exportName) => loadGenerated(text)[exportName];

const ARCHETYPES = {
  ButtonToggle: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-button-toggle',
      setup(def) {
        const props = def.props.define({
          pressed: { type: 'boolean', default: false },
          disabled: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.role('button');
        a11y.state('pressed', props.pressed);
        a11y.state('disabled', props.disabled);
        return (r) => r.el('button', {}, ['Mute']);
      },
    });
  `,
  CheckboxTriState: `
    import { asAccessible, definePrototype, type AccessibleCheckedValue } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-checkbox-tristate',
      setup(def) {
        const props = def.props.define({
          checked: { type: 'enum', options: ['true', 'false', 'mixed'], default: 'false' },
          disabled: { type: 'boolean', default: false },
          readOnly: { type: 'boolean', default: false },
          required: { type: 'boolean', default: true },
        });
        const checkedView = def.derive<AccessibleCheckedValue>('checkedView', (read) => read.get(props.checked));
        const a11y = asAccessible();
        a11y.role('checkbox');
        a11y.state('checked', checkedView);
        a11y.state('disabled', props.disabled);
        a11y.state('readOnly', props.readOnly);
        a11y.state('required', props.required);
        return (r) => r.el('div', {}, ['Accept']);
      },
    });
  `,
  SwitchBooleanChecked: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-switch-bool',
      setup(def) {
        const props = def.props.define({
          checked: { type: 'boolean', default: false },
          disabled: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.role('switch');
        a11y.state('checked', props.checked);
        a11y.state('disabled', props.disabled);
        return (r) => r.el('button', {}, ['Wi-Fi']);
      },
    });
  `,
  TabItem: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-tab-item',
      setup(def) {
        const props = def.props.define({
          selected: { type: 'boolean', default: false },
          disabled: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.role('tab');
        a11y.state('selected', props.selected);
        a11y.state('disabled', props.disabled);
        return (r) => r.el('button', {}, ['Overview']);
      },
    });
  `,
  DialogTrigger: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-dialog-trigger',
      setup(def) {
        const props = def.props.define({
          expanded: { type: 'boolean', default: false },
          popup: { type: 'enum', options: ['false', 'true', 'menu', 'listbox', 'tree', 'grid', 'dialog'], default: 'dialog' },
        });
        const a11y = asAccessible();
        a11y.role('button');
        a11y.state('expanded', props.expanded);
        a11y.state('hasPopup', props.popup);
        return (r) => r.el('button', {}, ['Open']);
      },
    });
  `,
  DialogContent: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-dialog-content',
      setup(def) {
        const props = def.props.define({ modal: { type: 'boolean', default: true } });
        const a11y = asAccessible();
        a11y.role('dialog');
        a11y.state('modal', props.modal);
        return (r) => r.el('div', {}, ['Dialog']);
      },
    });
  `,
  FormLiveStatus: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-form-live-status',
      setup(def) {
        const props = def.props.define({
          busy: { type: 'boolean', default: false },
          live: { type: 'enum', options: ['off', 'polite', 'assertive'], default: 'polite' },
          atomic: { type: 'boolean', default: true },
        });
        const a11y = asAccessible();
        a11y.role('status');
        a11y.state('busy', props.busy);
        a11y.state('live', props.live);
        a11y.state('atomic', props.atomic);
        return (r) => r.el('div', {}, ['Saving']);
      },
    });
  `,
  DataTableRoot: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-table-root',
      setup(def) {
        const props = def.props.define({
          rowCount: { type: 'number', default: 5 },
          columnCount: { type: 'number', default: 3 },
        });
        const a11y = asAccessible();
        a11y.role('table');
        a11y.state('rowCount', props.rowCount);
        a11y.state('columnCount', props.columnCount);
        return (r) => r.el('div', {}, ['Table']);
      },
    });
  `,
  DataTableCell: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-table-cell',
      setup(def) {
        const props = def.props.define({
          rowIndex: { type: 'number', default: 2 },
          columnIndex: { type: 'number', default: 3 },
          rowSpan: { type: 'number', default: 1 },
          columnSpan: { type: 'number', default: 2 },
        });
        const a11y = asAccessible();
        a11y.role('cell');
        a11y.state('rowIndex', props.rowIndex);
        a11y.state('columnIndex', props.columnIndex);
        a11y.state('rowSpan', props.rowSpan);
        a11y.state('columnSpan', props.columnSpan);
        return (r) => r.el('div', {}, ['Cell']);
      },
    });
  `,
  ComboboxInput: `
    import { asAccessible, definePrototype, type AccessibleAutocompleteValue } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-combobox-input',
      setup(def) {
        const props = def.props.define({
          expanded: { type: 'boolean', default: false },
          autocomplete: { type: 'enum', options: ['none', 'inline', 'list', 'both'], default: 'list' },
        });
        const mode = def.derive<AccessibleAutocompleteValue>('mode', (read) => read.get(props.autocomplete));
        const a11y = asAccessible();
        a11y.role('combobox');
        a11y.state('expanded', props.expanded);
        a11y.state('autocomplete', mode);
        return (r) => r.el('div', {}, ['Search']);
      },
    });
  `,
  MultiSelectListbox: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'fr1-multiselect-listbox',
      setup(def) {
        const props = def.props.define({
          multiSelectable: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.role('listbox');
        a11y.state('multiSelectable', props.multiSelectable);
        return (r) => r.el('div', {}, ['Options']);
      },
    });
  `,
};

test('FR-1 positive: all 6 archetypes emit and typecheck cleanly across React, Vue 3, Vue 2, and Web Components', () => {
  const irs = Object.fromEntries(
    Object.entries(ARCHETYPES).map(([name, source]) => [name, produce(source, name)])
  );

  for (const [target, emit] of [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
    ['web-components', emitWebComponents],
  ]) {
    const modules = Object.values(irs).map((ir) => emit(ir));
    typecheckNativeModule(modules, target);
  }

  // Verify exact React SSR DOM output across all archetypes including numeric omission rules.
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');

  const Checkbox = loadReactComponent(emitReact(irs.CheckboxTriState), 'CheckboxTriState');
  assert.equal(
    renderToStaticMarkup(
      createElement(Checkbox, { checked: 'mixed', readOnly: true, required: false })
    ),
    '<div role="checkbox" aria-disabled="false" aria-checked="mixed" aria-readonly="true" aria-required="false">Accept</div>'
  );

  const Switch = loadReactComponent(emitReact(irs.SwitchBooleanChecked), 'SwitchBooleanChecked');
  assert.equal(
    renderToStaticMarkup(createElement(Switch, { checked: true })),
    '<button type="button" role="switch" aria-disabled="false" aria-checked="true">Wi-Fi</button>'
  );

  const Tab = loadReactComponent(emitReact(irs.TabItem), 'TabItem');
  assert.equal(
    renderToStaticMarkup(createElement(Tab, { selected: true })),
    '<button type="button" role="tab" aria-disabled="false" aria-selected="true">Overview</button>'
  );

  const Trigger = loadReactComponent(emitReact(irs.DialogTrigger), 'DialogTrigger');
  assert.equal(
    renderToStaticMarkup(createElement(Trigger, { expanded: true, popup: 'menu' })),
    '<button type="button" role="button" aria-expanded="true" aria-haspopup="menu">Open</button>'
  );

  const Dialog = loadReactComponent(emitReact(irs.DialogContent), 'DialogContent');
  assert.equal(
    renderToStaticMarkup(createElement(Dialog, { modal: false })),
    '<div role="dialog" aria-modal="false">Dialog</div>'
  );

  const FormStatus = loadReactComponent(emitReact(irs.FormLiveStatus), 'FormLiveStatus');
  assert.equal(
    renderToStaticMarkup(
      createElement(FormStatus, { busy: true, live: 'assertive', atomic: false })
    ),
    '<div role="status" aria-busy="true" aria-live="assertive" aria-atomic="false">Saving</div>'
  );

  const TableRoot = loadReactComponent(emitReact(irs.DataTableRoot), 'DataTableRoot');
  assert.equal(
    renderToStaticMarkup(createElement(TableRoot, { rowCount: -1, columnCount: 0 })),
    '<div role="table" aria-rowcount="-1">Table</div>'
  );

  const TableCell = loadReactComponent(emitReact(irs.DataTableCell), 'DataTableCell');
  assert.equal(
    renderToStaticMarkup(
      createElement(TableCell, { rowIndex: 2, columnIndex: 0, rowSpan: 1, columnSpan: -1 })
    ),
    '<div role="cell" aria-rowindex="2" aria-rowspan="1">Cell</div>'
  );

  const Combobox = loadReactComponent(emitReact(irs.ComboboxInput), 'ComboboxInput');
  assert.equal(
    renderToStaticMarkup(createElement(Combobox, { expanded: true, autocomplete: 'both' })),
    '<div role="combobox" aria-expanded="true" aria-autocomplete="both">Search</div>'
  );

  const Listbox = loadReactComponent(emitReact(irs.MultiSelectListbox), 'MultiSelectListbox');
  assert.equal(
    renderToStaticMarkup(createElement(Listbox, { multiSelectable: true })),
    '<div role="listbox" aria-multiselectable="true">Options</div>'
  );

  // Verify Web Components host emits aria-autocomplete, aria-multiselectable, and numeric table states.
  const wcCombobox = emitWebComponents(irs.ComboboxInput);
  assert.match(wcCombobox, /setAttribute\("aria-autocomplete",/);
  const wcListbox = emitWebComponents(irs.MultiSelectListbox);
  assert.match(wcListbox, /setAttribute\("aria-multiselectable",/);
  const wcTable = emitWebComponents(irs.DataTableRoot);
  assert.match(wcTable, /removeAttribute\("aria-rowcount"\)/);
  assert.match(wcTable, /setAttribute\("aria-rowcount", String\(/);
  assert.match(wcTable, /removeAttribute\("aria-colcount"\)/);
});

test('FR-1 non-web targets: GPUI and Flutter map supported semantics and fail closed on unsupported web-only ARIA states', () => {
  const gpuiCheckedTriIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'gpui-checked-tri',
      setup(def) {
        const props = def.props.define({
          checked: { type: 'enum', options: ['true', 'false', 'mixed'], default: 'false' },
        });
        asAccessible().state('checked', props.checked);
        return (r) => r.el('div', {}, ['Check']);
      },
    });
  `,
    'GpuiCheckedTri'
  );
  const gpuiCheckedRust = emitGpui(gpuiCheckedTriIr);
  assert.match(gpuiCheckedRust, /\.aria_toggled\(/);
  assert.match(gpuiCheckedRust, /g::Toggled::Mixed/);

  const gpuiSelectedIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'gpui-selected',
      setup(def) {
        const props = def.props.define({ selected: { type: 'boolean', default: false } });
        asAccessible().state('selected', props.selected);
        return (r) => r.el('div', {}, ['Tab']);
      },
    });
  `,
    'GpuiSelected'
  );
  const gpuiSelectedRust = emitGpui(gpuiSelectedIr);
  assert.match(gpuiSelectedRust, /\.aria_selected\(/);

  const gpuiPopupIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'gpui-popup',
      setup(def) {
        const props = def.props.define({
          hasPopup: {
            type: 'enum',
            options: ['false', 'true', 'menu', 'listbox', 'tree', 'grid', 'dialog'],
            default: 'menu',
          },
        });
        asAccessible().state('hasPopup', props.hasPopup);
        return (r) => r.el('div', {}, ['Trigger']);
      },
    });
  `,
    'GpuiPopup'
  );
  const gpuiPopupRust = emitGpui(gpuiPopupIr);
  assert.match(gpuiPopupRust, /p::accessible_has_popup\(/);
  assert.match(gpuiPopupRust, /g::accesskit::HasPopup::Menu/);

  const gpuiAutocompleteIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'gpui-autocomplete-multi',
      setup(def) {
        const props = def.props.define({
          autocomplete: { type: 'enum', options: ['none', 'inline', 'list', 'both'], default: 'list' },
          multiSelectable: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.state('autocomplete', props.autocomplete);
        a11y.state('multiSelectable', props.multiSelectable);
        return (r) => r.el('div', {}, ['Combo']);
      },
    });
  `,
    'GpuiAutocompleteMulti'
  );
  const gpuiAutocompleteRust = emitGpui(gpuiAutocompleteIr);
  assert.match(gpuiAutocompleteRust, /p::accessible_auto_complete\(/);
  assert.match(gpuiAutocompleteRust, /g::accesskit::AutoComplete::Inline/);
  assert.match(gpuiAutocompleteRust, /g::accesskit::AutoComplete::List/);
  assert.match(gpuiAutocompleteRust, /g::accesskit::AutoComplete::Both/);
  assert.match(gpuiAutocompleteRust, /p::accessible_multi_selectable\(/);

  const gpuiCheckboxFlagsIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'gpui-checkbox-flags',
      setup(def) {
        const props = def.props.define({
          readOnly: { type: 'boolean', default: false },
          required: { type: 'boolean', default: true },
          expanded: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.state('readOnly', props.readOnly);
        a11y.state('required', props.required);
        a11y.state('expanded', props.expanded);
        return (r) => r.el('div', {}, ['Check']);
      },
    });
  `,
    'GpuiCheckboxFlags'
  );
  const gpuiCheckboxFlagsRust = emitGpui(gpuiCheckboxFlagsIr);
  assert.match(gpuiCheckboxFlagsRust, /p::accessible_read_only\(/);
  assert.match(gpuiCheckboxFlagsRust, /p::accessible_required\(/);
  assert.match(gpuiCheckboxFlagsRust, /\.aria_expanded\(/);

  // GPUI fails closed when both pressed and checked compete for aria_toggled.
  const gpuiConflictIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'gpui-conflict',
      setup(def) {
        const props = def.props.define({
          pressed: { type: 'boolean', default: false },
          checked: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.state('pressed', props.pressed);
        a11y.state('checked', props.checked);
        return (r) => r.el('button', {}, ['Conflict']);
      },
    });
  `,
    'GpuiConflict'
  );
  assert.throws(
    () => emitGpui(gpuiConflictIr),
    (error) =>
      error.code === 'host-lowering' &&
      error.category === 'backend-missing' &&
      /pressed and checked/.test(error.message)
  );

  // GPUI fails closed cleanly on web-only ARIA states.
  const ir = produce(ARCHETYPES.DataTableRoot, 'GpuiReject_rowCount');
  // Strip role metadata so we specifically exercise the input rejection boundary on GPUI.
  delete ir.capabilities[0].meta;
  assert.throws(
    () => analyzeComponent(ir, 'gpui'),
    (error) =>
      error.code === 'host-lowering' &&
      error.category === 'backend-missing' &&
      /gpui does not implement accessible input/.test(error.message)
  );
  assert.match(emitGpui(produce(ARCHETYPES.DialogContent, 'GpuiModal')), /accessible_modal/);

  // Flutter maps checked (bool & tri-state), readOnly, expanded, selected natively to Semantics.
  const flutterSupportedIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'flutter-a11y',
      setup(def) {
        const props = def.props.define({
          checked: { type: 'enum', options: ['true', 'false', 'mixed'], default: 'false' },
          readOnly: { type: 'boolean', default: false },
          expanded: { type: 'boolean', default: false },
          selected: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.state('checked', props.checked);
        a11y.state('readOnly', props.readOnly);
        a11y.state('expanded', props.expanded);
        a11y.state('selected', props.selected);
        return (r) => r.el('div', {}, ['Item']);
      },
    });
  `,
    'FlutterA11y'
  );
  const flutterDart = emitFlutter(flutterSupportedIr);
  assert.match(flutterDart, /checked:/);
  assert.match(flutterDart, /mixed:/);
  assert.match(flutterDart, /readOnly:/);
  assert.match(flutterDart, /expanded:/);
  assert.match(flutterDart, /selected:/);

  // Flutter lowers polite/off live to Semantics.liveRegion and refuses assertive live.
  const politeLiveIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'flutter-polite-live',
      setup(def) {
        const props = def.props.define({
          live: { type: 'enum', options: ['off', 'polite'], default: 'polite' },
        });
        asAccessible().state('live', props.live);
        return (r) => r.el('div', {}, ['Notice']);
      },
    });
  `,
    'FlutterPoliteLive'
  );
  assert.match(emitFlutter(politeLiveIr), /liveRegion:\s*widget\.live == 'polite'/);

  // Flutter warns on hasPopup (no Semantics property) while keeping native expanded state.
  const hasPopupIr = produce(ARCHETYPES.DialogTrigger, 'FlutterHasPopup');
  delete hasPopupIr.capabilities[0].meta;
  const hasPopupWarnings = [];
  const hasPopupDart = emitFlutter(hasPopupIr, {
    onWarning: (warning) => hasPopupWarnings.push(warning),
  });
  assert.deepEqual(
    hasPopupWarnings.map(({ code, category }) => [code, category]),
    [['host-unexpressed', 'host-limit']]
  );
  assert.match(hasPopupWarnings[0].message, /without its accessible hasPopup\./);
  assert.match(hasPopupDart, /expanded:/);
  assert.doesNotMatch(hasPopupDart, /hasPopup/);

  // Flutter warns on autocomplete and multiSelectable (no Semantics property) while keeping native states.
  const flutterAutoMultiIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'flutter-auto-multi',
      setup(def) {
        const props = def.props.define({
          expanded: { type: 'boolean', default: false },
          mode: { type: 'enum', options: ['none', 'inline', 'list', 'both'], default: 'list' },
          multiple: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.state('expanded', props.expanded);
        a11y.state('autocomplete', props.mode);
        a11y.state('multiSelectable', props.multiple);
        return (r) => r.el('div', {}, ['Search']);
      },
    });
  `,
    'FlutterAutoMulti'
  );
  const autoMultiWarnings = [];
  const autoMultiDart = emitFlutter(flutterAutoMultiIr, {
    onWarning: (warning) => autoMultiWarnings.push(warning),
  });
  assert.deepEqual(
    autoMultiWarnings.map(({ code, category }) => [code, category]),
    [
      ['host-unexpressed', 'host-limit'],
      ['host-unexpressed', 'host-limit'],
    ]
  );
  assert.match(autoMultiWarnings[0].message, /without its accessible autocomplete\./);
  assert.match(autoMultiWarnings[1].message, /without its accessible multiSelectable\./);
  assert.match(autoMultiDart, /expanded:/);
  assert.doesNotMatch(autoMultiDart, /autocomplete|multiSelectable/);

  // Flutter fails closed cleanly on unsupported web-only states.
  const tableIr = produce(ARCHETYPES.DataTableRoot, 'FlutterRejectsTableCounts');
  delete tableIr.capabilities[0].meta;
  assert.throws(
    () => analyzeComponent(tableIr, 'flutter'),
    (error) =>
      error.code === 'host-lowering' &&
      error.category === 'backend-missing' &&
      /flutter does not implement accessible input/.test(error.message)
  );

  const assertiveLiveIr = produce(ARCHETYPES.FormLiveStatus, 'FlutterAssertiveLive');
  delete assertiveLiveIr.capabilities[0].meta;
  assert.throws(
    () => emitFlutter(assertiveLiveIr, { onWarning: () => {} }),
    (error) =>
      error.code === 'host-lowering' &&
      /liveRegion is polite only and cannot express accessible live assertive/.test(error.message),
    'Flutter must fail closed on assertive live'
  );
});

test('FR-1 negative: producer and IR validation reject unknown keys, invalid domains, duplicates, non-handles, and non-setup calls', () => {
  const negativeCases = [
    ...[
      '',
      "def.event.onGlobal('press.commit', activate);",
      "def.event.on('press.commit', other);",
      "def.event.on('pointer.down', activate);",
    ].map((binding) => [
      `mismatched activate route ${binding}`,
      `const activate = def.action('activate', () => {});
       const other = def.action('other', () => {});
       ${binding}
       asAccessible().action('activate', activate, {event: 'press.commit'});`,
    ]),
    [
      'unknown key colCount',
      `const n = def.state.define<number>('n', { initialize: () => 2 });
       asAccessible().state('colCount' as any, n);`,
    ],
    [
      'invalid live value loud',
      `const live = def.state.define<'loud'>('live', { initialize: () => 'loud' });
       asAccessible().state('live', live as any);`,
    ],
    [
      'unconstrained string for live',
      `const live = def.state.define<string>('live', { initialize: () => 'polite' });
       asAccessible().state('live', live as any);`,
    ],
    [
      'number handle for checked',
      `const n = def.state.define<number>('n', { initialize: () => 123 });
       asAccessible().state('checked', n as any);`,
    ],
    [
      'invalid string literal for checked',
      `const c = def.state.define<'yes'>('c', { initialize: () => 'yes' });
       asAccessible().state('checked', c as any);`,
    ],
    [
      'invalid hasPopup token foo',
      `const p = def.state.define<'foo'>('p', { initialize: () => 'foo' });
       asAccessible().state('hasPopup', p as any);`,
    ],
    [
      'invalid autocomplete token all',
      `const ac = def.state.define<'all'>('ac', { initialize: () => 'all' });
       asAccessible().state('autocomplete', ac as any);`,
    ],
    [
      'unconstrained string for autocomplete',
      `const ac = def.state.define<string>('ac', { initialize: () => 'list' });
       asAccessible().state('autocomplete', ac as any);`,
    ],
    [
      'string handle for multiSelectable',
      `const ms = def.state.define<string>('ms', { initialize: () => 'true' });
       asAccessible().state('multiSelectable', ms as any);`,
    ],
    [
      'boolean handle for rowCount',
      `const b = def.state.define<boolean>('b', { initialize: () => true });
       asAccessible().state('rowCount', b as any);`,
    ],
    ['raw literal instead of read handle', `asAccessible().state('expanded', true as any);`],
    [
      'duplicate accessible state declaration',
      `const a = def.state.define<boolean>('a', { initialize: () => false });
       const b = def.state.define<boolean>('b', { initialize: () => true });
       asAccessible().state('selected', a);
       asAccessible().state('selected', b);`,
    ],
    [
      'non-setup accessible state call inside action',
      `const s = def.state.define<boolean>('s', { initialize: () => false });
       const a11y = asAccessible();
       def.action('late', () => { a11y.state('busy', s); });`,
    ],
  ];

  for (const [label, body] of negativeCases) {
    const result = produce(
      `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'fr1-negative',
        setup(def) {
          ${body}
          return (r) => r.el('div');
        },
      });
    `,
      `Neg_${label.replace(/\W+/g, '_')}`,
      { expectProduced: false }
    );
    assert.equal(result.status, 'unavailable', `expected rejection for: ${label}`);
    assert.ok(result.diagnostics.length > 0, `expected diagnostic for: ${label}`);
  }

  // Direct-IR negative test: malformed enum return value in IR fails closed in validateComponent.
  const validLiveIr = produce(ARCHETYPES.FormLiveStatus, 'MalformedLiveIr');
  const badIr = structuredClone(validLiveIr);
  const liveProp = badIr.props.find((p) => p.name === 'live');
  liveProp.options = ['loud', 'polite'];
  assert.throws(
    () => validateComponent(badIr),
    (error) =>
      error.code === 'type-mismatch' &&
      error.category === 'invalid-ir' &&
      /invalid enum value "loud"/.test(error.message)
  );
});

test('checked conditional multiSelectable retains two booleans and rejects malformed IR', () => {
  const ir = produce(guardedMultiSelectableSource, 'GuardedListbox');
  const capability = ir.capabilities.find((c) => c.kind === 'accessible');
  const value = capability.inputs.find((i) => i.name === 'multiSelectable');
  const guard = capability.inputs.find((i) => i.name === 'multiSelectableWhen');
  const name = capability.inputs.find((i) => i.name === 'name');
  assert.ok(value && guard && name);
  assert.notEqual(value.fn, guard.fn);
  for (const input of [value, guard])
    assert.equal(ir.behaviors.find((f) => f.binding.id === input.fn).binding.type, 'bool');
  for (const target of PROTO_TARGETS.filter(
    (target) => TARGET_DESCRIPTIONS[target].language === 'typescript'
  ))
    typecheckNativeModule(emitTargetSync(target, ir, {}), target);

  // Compiled Rust is verified here; the external native consumer test is
  // separately responsible for exercising actual GPUI accessibility nodes.
  const rust = emitGpui(ir);
  assert.ok(rust.includes('p::accessible_multi_selectable_when('));
  const missingValue = structuredClone(ir);
  const missing = missingValue.capabilities.find((c) => c.kind === 'accessible');
  missing.inputs = missing.inputs.filter((i) => i.name !== 'multiSelectable');
  assert.throws(
    () => validateComponent(missingValue),
    (e) =>
      e.category === 'invalid-ir' &&
      /multiSelectableWhen requires input multiSelectable/.test(e.message)
  );
  const wrongType = structuredClone(ir);
  wrongType.capabilities
    .find((c) => c.kind === 'accessible')
    .inputs.find((i) => i.name === 'multiSelectableWhen').fn = name.fn;
  assert.throws(
    () => validateComponent(wrongType),
    (e) => e.category === 'invalid-ir' && /multiSelectableWhen/.test(e.message)
  );
});

test.skip('Flutter conditional listbox multiselection behavior is not implemented (#3897)', () => {});
