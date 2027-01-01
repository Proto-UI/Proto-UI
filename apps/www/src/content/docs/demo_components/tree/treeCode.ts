import type { RuntimeId } from '@/components/PrototypePreviewer/runtimes/ids';
import {
  PACKAGES,
  PROJECT,
  RTL_PROJECT,
  WORKSPACE,
  type TreeFamily,
  type TreeRow,
} from '../../tree-demo.shared';

/** The samples print the rows of the demos, so what a reader copies is what the preview shows. */
interface Sample {
  readonly family: TreeFamily;
  readonly rows: readonly TreeRow[];
  readonly props: Readonly<Record<string, string | boolean | readonly string[]>>;
  readonly controlled?: boolean;
}

const COMPONENTS: Record<TreeFamily, string> = {
  shadcn: 'ShadcnTree',
  brutalist: 'BrutalistTree',
  duostrap: 'DuostrapTree',
  'liquid-glass': 'LiquidGlassTree',
};
const PARTS = ['Root', 'Item', 'Toggle', 'Group'] as const;

const indent = (text: string, by: number) => text.replace(/^(?=.)/gm, ' '.repeat(by));
const quoted = (value: unknown) =>
  JSON.stringify(value).replaceAll('"', "'").replaceAll("','", "', '");

function openKeys(rows: readonly TreeRow[]): string[] {
  return rows.flatMap((row) => (row.rows ? [row.key, ...openKeys(row.rows)] : []));
}

/** `item`, `toggle` and `group` print the attributes of a part; the structure is the same everywhere. */
function markup(
  rows: readonly TreeRow[],
  names: { item: string; toggle: string; group: string; className: string },
  attributes: (part: 'item' | 'toggle' | 'group', row: TreeRow, parentKey?: string) => string,
  parentKey?: string
): string {
  return rows
    .map((row) => {
      const item = `<${names.item} ${attributes('item', row, parentKey)}>${row.label}</${names.item}>`;
      if (!row.rows) return item;
      const toggle = [
        `<${names.toggle} ${attributes('toggle', row)}>`,
        `  <span ${names.className}="sr-only">${row.toggle}</span>`,
        `</${names.toggle}>`,
      ].join('\n');
      return [
        `<div ${names.className}="flex items-center">`,
        indent(`${item}\n${toggle}`, 2),
        '</div>',
        `<${names.group} ${attributes('group', row)}>`,
        indent(markup(row.rows, names, attributes, row.key), 2),
        `</${names.group}>`,
      ].join('\n');
    })
    .join('\n');
}

function printWc({ family, rows, props, controlled }: Sample): string {
  const tag = `proto-ui-${family}-tree`;
  const names = {
    item: `${tag}-item`,
    toggle: `${tag}-toggle`,
    group: `${tag}-group`,
    className: 'class',
  };
  const list = markup(
    rows,
    names,
    (part, row) =>
      `data-key="${row.key}"${part === 'item' && row.disabled ? ' data-disabled="true"' : ''}`
  );
  const rootProps = Object.entries(props).map(([name, value]) => `${name}: ${quoted(value)}`);
  const setRoot = controlled
    ? `let value = 'button';
let expandedKeys = ${quoted(openKeys(rows))};
const update = () => setElementProps(tree, { value, expandedKeys, a11yLabel: 'Project files' });
tree.addEventListener('valueChange', (event) => {
  value = event.detail.value;
  update();
});
tree.addEventListener('expandedChange', (event) => {
  expandedKeys = event.detail.expandedKeys;
  update();
});
update();`
    : `setElementProps(tree, {\n${rootProps.map((line) => `  ${line},`).join('\n')}\n});`;
  const hasDisabled = JSON.stringify(rows).includes('"disabled":true');
  return `<${tag}-root id="files" class="w-full max-w-xs">
${indent(list, 2)}
</${tag}-root>

<script type="module">
  import { setElementProps } from '@proto.ui/adapter-web-component';

  const tree = document.querySelector('#files');
  for (const part of tree.querySelectorAll('${names.toggle}, ${names.group}')) {
    setElementProps(part, { nodeKey: part.dataset.key });
  }
  for (const item of tree.querySelectorAll('${names.item}')) {
    setElementProps(item, {
      nodeKey: item.dataset.key,
      parentKey: item.closest('${names.group}')?.dataset.key,
      textValue: item.textContent,${hasDisabled ? "\n      disabled: item.dataset.disabled === 'true'," : ''}
    });
  }
${indent(setRoot, 2)}
</script>`;
}

type Bind = (name: string, value: string | boolean | readonly string[]) => string;

const bindReact: Bind = (name, value) =>
  value === true
    ? name
    : typeof value === 'string'
      ? `${name}="${value}"`
      : `${name}={${quoted(value)}}`;
const bindVue: Bind = (name, value) =>
  typeof value === 'string' ? `${name}="${value}"` : `:${name}="${quoted(value)}"`;

function framework(sample: Sample, bind: Bind, className: string, handlers: readonly string[]) {
  const C = COMPONENTS[sample.family];
  const lines = [
    ...(sample.controlled ? handlers : []),
    ...Object.entries(sample.props).map(([name, value]) => bind(name, value)),
    `${className}="w-full max-w-xs"`,
  ];
  const list = markup(
    sample.rows,
    { item: `${C}Item`, toggle: `${C}Toggle`, group: `${C}Group`, className },
    (part, row, parentKey) =>
      [
        bind('nodeKey', row.key),
        ...(part === 'item' && parentKey ? [bind('parentKey', parentKey)] : []),
        ...(part === 'item' ? [bind('textValue', row.label)] : []),
        ...(part === 'item' && row.disabled ? [bind('disabled', true)] : []),
      ].join(' ')
  );
  return {
    imports: PARTS.map((part) => `${C}${part}`).join(', '),
    view: `<${C}Root\n${indent(lines.join('\n'), 2)}\n>\n${indent(list, 2)}\n</${C}Root>`,
  };
}

function printReact(sample: Sample): string {
  const { imports, view } = framework(sample, bindReact, 'className', [
    'value={value}',
    'expandedKeys={expandedKeys}',
    'onValueChange={(detail) => setValue(detail.value)}',
    'onExpandedChange={(detail) => setExpandedKeys(detail.expandedKeys)}',
  ]);
  const state = `  const [value, setValue] = useState('button');
  const [expandedKeys, setExpandedKeys] = useState(${quoted(openKeys(sample.rows))});

`;
  return `${sample.controlled ? "import { useState } from 'react';\n" : ''}import { ${imports} } from '../proto-ui/components/react';

export function Files() {
${sample.controlled ? state : ''}  return (
${indent(view, 4)}
  );
}`;
}

function printVue(sample: Sample): string {
  const { imports, view } = framework(sample, bindVue, 'class', [
    ':value="value"',
    ':expandedKeys="expandedKeys"',
    '@valueChange="(detail) => (value = detail.value)"',
    '@expandedChange="(detail) => (expandedKeys = detail.expandedKeys)"',
  ]);
  return `<script setup lang="ts">
${sample.controlled ? "import { ref } from 'vue';\n" : ''}import { ${imports} } from '../proto-ui/components/vue';
${
  sample.controlled
    ? `\nconst value = ref('button');\nconst expandedKeys = ref(${quoted(openKeys(sample.rows))});\n`
    : ''
}</script>

<template>
${indent(view, 2)}
</template>`;
}

function printVue2(sample: Sample): string {
  const { imports, view } = framework(sample, bindVue, 'class', [
    ':value="value"',
    ':expandedKeys="expandedKeys"',
    '@valueChange="value = $event.value"',
    '@expandedChange="expandedKeys = $event.expandedKeys"',
  ]);
  return `<template>
${indent(view, 2)}
</template>

<script>
import { ${imports} } from '../proto-ui/components/vue2';

export default {
  components: { ${imports} },${
    sample.controlled
      ? `\n  data: () => ({ value: 'button', expandedKeys: ${quoted(openKeys(sample.rows))} }),`
      : ''
  }
};
</script>`;
}

function samples(family: TreeFamily): Record<string, Sample> {
  const id = `demo-${family}-tree`;
  const open = (rows: readonly TreeRow[], defaultValue: string) => ({
    defaultValue,
    defaultExpandedKeys: openKeys(rows),
    a11yLabel: rows === RTL_PROJECT ? 'شجرة المشروع' : 'Project files',
  });
  return {
    [id]: { family, rows: PROJECT, props: open(PROJECT, 'button') },
    [`${id}-controlled`]: {
      family,
      rows: PROJECT,
      props: { a11yLabel: 'Project files' },
      controlled: true,
    },
    [`${id}-states`]: { family, rows: PACKAGES, props: open(PACKAGES, 'core') },
    [`${id}-rtl`]: {
      family,
      rows: RTL_PROJECT,
      props: { direction: 'rtl', ...open(RTL_PROJECT, 'components') },
    },
    ...(family === 'shadcn'
      ? {
          [`${id}-embedded`]: {
            family,
            rows: WORKSPACE,
            props: { appearance: 'embedded', ...open(WORKSPACE, 'getting-started') },
          },
        }
      : {}),
  };
}

const PRINTERS: Record<RuntimeId, (sample: Sample) => string> = {
  wc: printWc,
  react: printReact,
  vue: printVue,
  vue2: printVue2,
};

export const codeMap = Object.fromEntries(
  Object.entries(PRINTERS).map(([runtime, print]) => [
    runtime,
    Object.fromEntries(
      (Object.keys(COMPONENTS) as TreeFamily[]).flatMap((family) =>
        Object.entries(samples(family)).map(([id, sample]) => [id, print(sample)])
      )
    ),
  ])
) as Record<RuntimeId, Record<string, string>>;
