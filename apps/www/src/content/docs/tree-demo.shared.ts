import type { DemoNode, DemoSpec } from '../../components/PrototypePreviewer/demo-types';

export type TreeFamily = 'shadcn' | 'brutalist' | 'duostrap' | 'liquid-glass';

interface Row {
  readonly key: string;
  readonly label: string;
  /** The name of the arrow, for a row with rows below it. */
  readonly toggle?: string;
  readonly rows?: readonly Row[];
  readonly disabled?: boolean;
}

const PROJECT: readonly Row[] = [
  {
    key: 'src',
    label: 'src',
    toggle: 'Toggle src',
    rows: [
      {
        key: 'components',
        label: 'components',
        toggle: 'Toggle components',
        rows: [
          { key: 'button', label: 'button.tsx' },
          { key: 'dialog', label: 'dialog.tsx' },
        ],
      },
      { key: 'index', label: 'index.ts' },
    ],
  },
  { key: 'package', label: 'package.json' },
  { key: 'readme', label: 'README.md' },
];

const STATUS: Record<TreeFamily, string> = {
  shadcn: 'px-2 text-xs text-muted-foreground',
  brutalist: 'text-xs font-medium text-foreground',
  duostrap: 'px-2 text-[12px] leading-[18px] text-[#777]',
  'liquid-glass': 'px-4 text-xs text-muted-foreground',
};

/** An open or closed row, and the list below it. Item and Toggle share one line. */
function rows(family: TreeFamily, list: readonly Row[], parentKey?: string): DemoNode[] {
  return list.flatMap((row): DemoNode[] => {
    const item: DemoNode = {
      kind: 'proto',
      prototypeId: `${family}-tree-item`,
      ref: row.key,
      props: {
        nodeKey: row.key,
        textValue: row.label,
        ...(parentKey ? { parentKey } : {}),
        ...(row.disabled ? { disabled: true } : {}),
      },
      children: [row.label],
    };
    if (!row.rows) return [item];
    return [
      {
        kind: 'box',
        className: 'flex items-center',
        children: [
          item,
          {
            kind: 'proto',
            prototypeId: `${family}-tree-toggle`,
            ref: `toggle-${row.key}`,
            props: { nodeKey: row.key },
            children: [
              {
                kind: 'box',
                tag: 'span',
                className: 'sr-only',
                children: [row.toggle ?? row.label],
              },
            ],
          },
        ],
      },
      {
        kind: 'proto',
        prototypeId: `${family}-tree-group`,
        ref: `group-${row.key}`,
        props: { nodeKey: row.key },
        children: rows(family, row.rows, row.key),
      },
    ];
  });
}

function tree(
  family: TreeFamily,
  list: readonly Row[],
  props: Record<string, unknown>,
  className?: string,
  ref = 'tree'
): DemoNode {
  return {
    kind: 'proto',
    prototypeId: `${family}-tree-root`,
    ref,
    ...(className ? { className } : {}),
    props,
    children: rows(family, list),
  };
}

export function createTreeDemo(family: TreeFamily) {
  return {
    type: 'demo',
    root: tree(
      family,
      PROJECT,
      {
        defaultValue: 'button',
        defaultExpandedKeys: ['src', 'components'],
        a11yLabel: 'Project files',
      },
      'w-full max-w-xs'
    ),
  } satisfies DemoSpec;
}

export function createTreeRtlDemo(family: TreeFamily) {
  return {
    type: 'demo',
    root: tree(
      family,
      [
        {
          key: 'project',
          label: 'المشروع',
          toggle: 'تبديل مجلد المشروع',
          rows: [
            { key: 'components', label: 'المكونات' },
            { key: 'styles', label: 'الأنماط' },
          ],
        },
        { key: 'readme', label: 'الدليل' },
      ],
      {
        direction: 'rtl',
        defaultValue: 'components',
        defaultExpandedKeys: ['project'],
        a11yLabel: 'شجرة المشروع',
      },
      'w-full max-w-xs'
    ),
  } satisfies DemoSpec;
}

export function createTreeStatesDemo(family: TreeFamily) {
  const column = (label: string, child: DemoNode): DemoNode => ({
    kind: 'box',
    className: 'grid min-w-0 content-start gap-2',
    children: [{ kind: 'box', className: STATUS[family], children: [label] }, child],
  });
  return {
    type: 'demo',
    root: {
      kind: 'box',
      className: 'grid w-full max-w-xl gap-6 sm:grid-cols-2',
      children: [
        column(
          'One row is disabled',
          tree(
            family,
            [
              {
                key: 'packages',
                label: 'packages',
                toggle: 'Toggle packages',
                rows: [
                  { key: 'core', label: 'core' },
                  { key: 'legacy', label: 'legacy', disabled: true },
                ],
              },
              { key: 'license', label: 'LICENSE' },
            ],
            {
              defaultValue: 'core',
              defaultExpandedKeys: ['packages'],
              a11yLabel: 'Tree with a disabled row',
            },
            undefined,
            'disabled-tree'
          )
        ),
        column(
          'Read only: rows open, the choice stays',
          tree(
            family,
            [
              {
                key: 'docs',
                label: 'docs',
                toggle: 'Toggle docs',
                rows: [
                  { key: 'overview', label: 'overview.mdx' },
                  { key: 'api', label: 'api.mdx' },
                ],
              },
              { key: 'changelog', label: 'CHANGELOG.md' },
            ],
            {
              readOnly: true,
              defaultValue: 'overview',
              defaultExpandedKeys: ['docs'],
              a11yLabel: 'Read-only tree',
            },
            undefined,
            'readonly-tree'
          )
        ),
      ],
    },
  } satisfies DemoSpec;
}

const detailOf = <T>(payload: unknown): T | undefined =>
  payload && typeof payload === 'object' && 'detail' in payload
    ? (payload as { detail?: T }).detail
    : (payload as T | undefined);

export function createTreeControlledDemo(family: TreeFamily) {
  const text = (value: string, open: readonly string[]) =>
    `Selected: ${value} · Open: ${open.length ? open.join(', ') : 'none'}`;
  return {
    type: 'demo',
    root: {
      kind: 'box',
      className: 'grid w-full max-w-xs gap-3',
      children: [
        tree(family, PROJECT, {
          value: 'button',
          expandedKeys: ['src', 'components'],
          a11yLabel: 'Controlled project files',
        }),
        {
          kind: 'box',
          ref: 'status',
          attrs: { role: 'status', 'aria-live': 'polite' },
          className: STATUS[family],
          children: [text('button', ['src', 'components'])],
        },
      ],
    },
    setup(ctx) {
      let value = 'button';
      let expandedKeys: readonly string[] = ['src', 'components'];
      const commit = () => {
        ctx.api.setProps('tree', { value, expandedKeys: [...expandedKeys] });
        if (ctx.refs.status) ctx.refs.status.textContent = text(value, expandedKeys);
      };
      ctx.api.setProps('tree', {
        onValueChange: (payload: unknown) => {
          const next = detailOf<{ value?: string }>(payload)?.value;
          if (typeof next !== 'string') return;
          value = next;
          commit();
        },
        onExpandedChange: (payload: unknown) => {
          const next = detailOf<{ expandedKeys?: string[] }>(payload)?.expandedKeys;
          if (!Array.isArray(next)) return;
          expandedKeys = next;
          commit();
        },
      });
      return () => {
        ctx.api.setProps('tree', { onValueChange: null, onExpandedChange: null });
      };
    },
  } satisfies DemoSpec;
}

/** Rows that reach the edges of the surface around them. */
export function createTreeEmbeddedDemo() {
  return {
    type: 'demo',
    root: {
      kind: 'box',
      className: 'w-full max-w-xs overflow-hidden rounded-xl border border-border py-2',
      children: [
        {
          kind: 'box',
          className: 'px-3 pb-1 text-xs font-medium text-muted-foreground',
          children: ['Workspace'],
        },
        tree(
          'shadcn',
          [
            {
              key: 'docs',
              label: 'Documentation',
              toggle: 'Toggle Documentation',
              rows: [
                {
                  key: 'guides',
                  label: 'Guides',
                  toggle: 'Toggle Guides',
                  rows: [
                    { key: 'getting-started', label: 'Getting started' },
                    { key: 'theming', label: 'Theming and tokens' },
                  ],
                },
                { key: 'changelog', label: 'Changelog' },
              ],
            },
            { key: 'settings', label: 'Settings' },
          ],
          {
            appearance: 'embedded',
            defaultValue: 'getting-started',
            defaultExpandedKeys: ['docs', 'guides'],
            a11yLabel: 'Workspace',
          }
        ),
      ],
    },
  } satisfies DemoSpec;
}
