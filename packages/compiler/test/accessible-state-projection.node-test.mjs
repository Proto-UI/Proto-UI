import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { loadGenerated } from './fixtures/load-generated.mjs';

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
      rootSurface: {resolution:{kind:'declared',tag:'button'}, layout:{kind:'explicit', targets:{react:'inline-block',vue3:'inline-block',vue2:'inline-block','web-components':'inline-block',gpui:'box',flutter:'box'}}}, name: 'fr1-button-toggle',
      setup(def) {
        const props = def.props.define({
          pressed: { type: 'boolean', default: false },
          disabled: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.role('button');
        a11y.state('pressed', props.pressed);
        a11y.state('disabled', props.disabled);
        return (r) => ['Mute'];
      },
    });
  `,
  CheckboxTriState: `
    import { asAccessible, definePrototype, type AccessibleCheckedValue } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'fr1-checkbox-tristate',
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
        return (r) => ['Accept'];
      },
    });
  `,
  SwitchBooleanChecked: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'declared',tag:'button'}, layout:{kind:'explicit', targets:{react:'inline-block',vue3:'inline-block',vue2:'inline-block','web-components':'inline-block',gpui:'box',flutter:'box'}}}, name: 'fr1-switch-bool',
      setup(def) {
        const props = def.props.define({
          checked: { type: 'boolean', default: false },
          disabled: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.role('switch');
        a11y.state('checked', props.checked);
        a11y.state('disabled', props.disabled);
        return (r) => ['Wi-Fi'];
      },
    });
  `,
  TabItem: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'declared',tag:'button'}, layout:{kind:'explicit', targets:{react:'inline-block',vue3:'inline-block',vue2:'inline-block','web-components':'inline-block',gpui:'box',flutter:'box'}}}, name: 'fr1-tab-item',
      setup(def) {
        const props = def.props.define({
          selected: { type: 'boolean', default: false },
          disabled: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.role('tab');
        a11y.state('selected', props.selected);
        a11y.state('disabled', props.disabled);
        return (r) => ['Overview'];
      },
    });
  `,
  DialogTrigger: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'declared',tag:'button'}, layout:{kind:'explicit', targets:{react:'inline-block',vue3:'inline-block',vue2:'inline-block','web-components':'inline-block',gpui:'box',flutter:'box'}}}, name: 'fr1-dialog-trigger',
      setup(def) {
        const props = def.props.define({
          expanded: { type: 'boolean', default: false },
          popup: { type: 'enum', options: ['false', 'true', 'menu', 'listbox', 'tree', 'grid', 'dialog'], default: 'dialog' },
        });
        const a11y = asAccessible();
        a11y.role('button');
        a11y.state('expanded', props.expanded);
        a11y.state('hasPopup', props.popup);
        return (r) => ['Open'];
      },
    });
  `,
  DialogContent: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'fr1-dialog-content',
      setup(def) {
        const props = def.props.define({ modal: { type: 'boolean', default: true } });
        const a11y = asAccessible();
        a11y.role('dialog');
        a11y.state('modal', props.modal);
        return (r) => ['Dialog'];
      },
    });
  `,
  FormLiveStatus: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'fr1-form-live-status',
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
        return (r) => ['Saving'];
      },
    });
  `,
  DataTableRoot: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'fr1-table-root',
      setup(def) {
        const props = def.props.define({
          rowCount: { type: 'number', default: 5 },
          columnCount: { type: 'number', default: 3 },
        });
        const a11y = asAccessible();
        a11y.role('table');
        a11y.state('rowCount', props.rowCount);
        a11y.state('columnCount', props.columnCount);
        return (r) => ['Table'];
      },
    });
  `,
  DataTableCell: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'fr1-table-cell',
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
        return (r) => ['Cell'];
      },
    });
  `,
  ComboboxInput: `
    import { asAccessible, definePrototype, type AccessibleAutocompleteValue } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'fr1-combobox-input',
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
        return (r) => ['Search'];
      },
    });
  `,
  MultiSelectListbox: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'fr1-multiselect-listbox',
      setup(def) {
        const props = def.props.define({
          multiSelectable: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.role('listbox');
        a11y.state('multiSelectable', props.multiSelectable);
        return (r) => ['Options'];
      },
    });
  `,
};

test('FR-1 positive: all 6 archetypes emit and typecheck cleanly across React, Vue 3, Vue 2, and Web Components', async () => {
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
    '<div role="checkbox" aria-disabled="false" aria-checked="mixed" aria-readonly="true" aria-required="false" data-pui-root-layout="block">Accept</div>'
  );

  const Switch = loadReactComponent(emitReact(irs.SwitchBooleanChecked), 'SwitchBooleanChecked');
  assert.equal(
    renderToStaticMarkup(createElement(Switch, { checked: true })),
    '<button type="button" role="switch" aria-disabled="false" aria-checked="true" data-pui-root-layout="inline-block">Wi-Fi</button>'
  );

  const Tab = loadReactComponent(emitReact(irs.TabItem), 'TabItem');
  assert.equal(
    renderToStaticMarkup(createElement(Tab, { selected: true })),
    '<button type="button" role="tab" aria-disabled="false" aria-selected="true" data-pui-root-layout="inline-block">Overview</button>'
  );

  const Trigger = loadReactComponent(emitReact(irs.DialogTrigger), 'DialogTrigger');
  assert.equal(
    renderToStaticMarkup(createElement(Trigger, { expanded: true, popup: 'menu' })),
    '<button type="button" role="button" aria-expanded="true" aria-haspopup="menu" data-pui-root-layout="inline-block">Open</button>'
  );

  const Dialog = loadReactComponent(emitReact(irs.DialogContent), 'DialogContent');
  assert.equal(
    renderToStaticMarkup(createElement(Dialog, { modal: false })),
    '<div role="dialog" aria-modal="false" data-pui-root-layout="block">Dialog</div>'
  );

  const FormStatus = loadReactComponent(emitReact(irs.FormLiveStatus), 'FormLiveStatus');
  assert.equal(
    renderToStaticMarkup(
      createElement(FormStatus, { busy: true, live: 'assertive', atomic: false })
    ),
    '<div role="status" aria-busy="true" aria-live="assertive" aria-atomic="false" data-pui-root-layout="block">Saving</div>'
  );

  const TableRoot = loadReactComponent(emitReact(irs.DataTableRoot), 'DataTableRoot');
  assert.equal(
    renderToStaticMarkup(createElement(TableRoot, { rowCount: -1, columnCount: 0 })),
    '<div role="table" aria-rowcount="-1" data-pui-root-layout="block">Table</div>'
  );

  const TableCell = loadReactComponent(emitReact(irs.DataTableCell), 'DataTableCell');
  assert.equal(
    renderToStaticMarkup(
      createElement(TableCell, { rowIndex: 2, columnIndex: 0, rowSpan: 1, columnSpan: -1 })
    ),
    '<div role="cell" aria-rowindex="2" aria-rowspan="1" data-pui-root-layout="block">Cell</div>'
  );

  const Combobox = loadReactComponent(emitReact(irs.ComboboxInput), 'ComboboxInput');
  assert.equal(
    renderToStaticMarkup(createElement(Combobox, { expanded: true, autocomplete: 'both' })),
    '<div role="combobox" aria-expanded="true" aria-autocomplete="both" data-pui-root-layout="block">Search</div>'
  );

  const Listbox = loadReactComponent(emitReact(irs.MultiSelectListbox), 'MultiSelectListbox');
  assert.equal(
    renderToStaticMarkup(createElement(Listbox, { multiSelectable: true })),
    '<div role="listbox" aria-multiselectable="true" data-pui-root-layout="block">Options</div>'
  );

  // Check the live Root Surface projection rather than the host's attribute-write helper.
  const window = new Window();
  const names = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'Node',
    'MutationObserver',
    'CustomEvent',
  ];
  const previous = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  try {
    const ComboboxElement = loadGenerated(emitWebComponents(irs.ComboboxInput)).ComboboxInput;
    window.customElements.define('accessible-combobox-surface', ComboboxElement);
    const combobox = window.document.createElement('accessible-combobox-surface');
    window.document.body.append(combobox);
    assert.equal(combobox.getAttribute('aria-autocomplete'), 'list');
    combobox.setProps({ expanded: true, autocomplete: 'both' });
    await Promise.resolve();
    assert.equal(combobox.getAttribute('aria-autocomplete'), 'both');
    assert.equal(combobox.getAttribute('aria-expanded'), 'true');
    assert.equal(combobox.getAttribute('role'), 'combobox');
    assert.equal(combobox.textContent, 'Search');
    assert.equal(combobox.children.length, 0, 'text children share the single Root Surface');

    const ListboxElement = loadGenerated(
      emitWebComponents(irs.MultiSelectListbox)
    ).MultiSelectListbox;
    window.customElements.define('accessible-listbox-surface', ListboxElement);
    const listbox = window.document.createElement('accessible-listbox-surface');
    window.document.body.append(listbox);
    assert.equal(listbox.getAttribute('aria-multiselectable'), 'false');
    listbox.setProps({ multiSelectable: true });
    await Promise.resolve();
    assert.equal(listbox.getAttribute('aria-multiselectable'), 'true');
    assert.equal(listbox.getAttribute('role'), 'listbox');
    assert.equal(listbox.textContent, 'Options');
    assert.equal(listbox.children.length, 0, 'text children share the single Root Surface');

    const Component = loadGenerated(emitWebComponents(irs.DataTableRoot)).DataTableRoot;
    window.customElements.define('numeric-table-surface', Component);
    const element = window.document.createElement('numeric-table-surface');
    window.document.body.append(element);
    assert.equal(element.getAttribute('aria-rowcount'), '5');
    assert.equal(element.getAttribute('aria-colcount'), '3');
    element.setProps({ rowCount: -1, columnCount: 0 });
    await Promise.resolve();
    assert.equal(element.getAttribute('aria-rowcount'), '-1');
    assert.equal(element.hasAttribute('aria-colcount'), false);
    element.setProps({ rowCount: 0, columnCount: 2 });
    await Promise.resolve();
    assert.equal(element.hasAttribute('aria-rowcount'), false);
    assert.equal(element.getAttribute('aria-colcount'), '2');
    assert.equal(element.getAttribute('role'), 'table');
    element.remove();
    await Promise.resolve();
  } finally {
    await window.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});

test('FR-1 non-web targets: GPUI and Flutter map supported semantics and fail closed on unsupported web-only ARIA states', () => {
  const gpuiCheckedTriIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'gpui-checked-tri',
      setup(def) {
        const props = def.props.define({
          checked: { type: 'enum', options: ['true', 'false', 'mixed'], default: 'false' },
        });
        asAccessible().state('checked', props.checked);
        return (r) => ['Check'];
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
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'gpui-selected',
      setup(def) {
        const props = def.props.define({ selected: { type: 'boolean', default: false } });
        asAccessible().state('selected', props.selected);
        return (r) => ['Tab'];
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
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'gpui-popup',
      setup(def) {
        const props = def.props.define({
          hasPopup: {
            type: 'enum',
            options: ['false', 'true', 'menu', 'listbox', 'tree', 'grid', 'dialog'],
            default: 'menu',
          },
        });
        asAccessible().state('hasPopup', props.hasPopup);
        return (r) => ['Trigger'];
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
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'gpui-autocomplete-multi',
      setup(def) {
        const props = def.props.define({
          autocomplete: { type: 'enum', options: ['none', 'inline', 'list', 'both'], default: 'list' },
          multiSelectable: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.state('autocomplete', props.autocomplete);
        a11y.state('multiSelectable', props.multiSelectable);
        return (r) => null;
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
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'gpui-checkbox-flags',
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
        return (r) => ['Check'];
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
      rootSurface: {resolution:{kind:'declared',tag:'button'}, layout:{kind:'explicit', targets:{react:'inline-block',vue3:'inline-block',vue2:'inline-block','web-components':'inline-block',gpui:'box',flutter:'box'}}}, name: 'gpui-conflict',
      setup(def) {
        const props = def.props.define({
          pressed: { type: 'boolean', default: false },
          checked: { type: 'boolean', default: false },
        });
        const a11y = asAccessible();
        a11y.state('pressed', props.pressed);
        a11y.state('checked', props.checked);
        return (r) => ['Conflict'];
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
  for (const state of ['modal', 'rowCount']) {
    const ir = produce(
      ARCHETYPES[state === 'modal' ? 'DialogContent' : 'DataTableRoot'],
      `GpuiReject_${state}`
    );
    // Strip role metadata so we specifically exercise the input rejection boundary on GPUI.
    delete ir.capabilities[0].meta;
    assert.throws(
      () => analyzeComponent(ir, 'gpui'),
      (error) =>
        error.code === 'host-lowering' &&
        error.category === 'backend-missing' &&
        /gpui does not implement accessible input/.test(error.message),
      `GPUI must fail closed on ${state}`
    );
  }

  // Flutter maps checked (bool & tri-state), readOnly, expanded, selected natively to Semantics.
  const flutterSupportedIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'flutter-a11y',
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
        return (r) => ['Item'];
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
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'flutter-polite-live',
      setup(def) {
        const props = def.props.define({
          live: { type: 'enum', options: ['off', 'polite'], default: 'polite' },
        });
        asAccessible().state('live', props.live);
        return (r) => ['Notice'];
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
      rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'flutter-auto-multi',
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
        return (r) => null;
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
  for (const [label, irSource] of [
    ['modal', ARCHETYPES.DialogContent],
    ['rowCount/columnCount', ARCHETYPES.DataTableRoot],
  ]) {
    const ir = produce(irSource, `FlutterReject_${label.replace(/\W+/g, '_')}`);
    delete ir.capabilities[0].meta;
    assert.throws(
      () => analyzeComponent(ir, 'flutter'),
      (error) =>
        error.code === 'host-lowering' &&
        error.category === 'backend-missing' &&
        /flutter does not implement accessible input/.test(error.message),
      `Flutter must fail closed on ${label}`
    );
  }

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
        rootSurface: {resolution:{kind:'host'}, layout:{kind:'explicit', targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'fr1-negative',
        setup(def) {
          ${body}
          return () => null;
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
