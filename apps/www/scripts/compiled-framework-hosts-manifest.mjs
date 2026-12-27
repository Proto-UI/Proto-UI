// Only independent, single-root preview entries. Context/anatomy families need
// shared declarations across parts. Material surfaces need a preview provider.
// Neither can be substituted one part at a time in an adapter-owned tree.
const common = ['async-region', 'live-region'];
const controls = [
  ...common,
  'button',
  'image',
  'input',
  'label',
  'separator',
  'textarea',
  'toggle',
];
const styled = [...controls, 'surface', 'text'];
const families = {
  base: controls,
  brutalist: [...styled, 'badge', 'skeleton', 'spinner'],
  duostrap: styled,
  'liquid-glass': [...common, 'image', 'input', 'label', 'separator', 'text', 'textarea'],
  shadcn: [...common, 'surface', 'text'],
};

// Fixed icons in the preview loader. Do not ship the full Lucide catalog.
const icons = [
  'archive',
  'arrow-down',
  'arrow-left',
  'arrow-right',
  'arrow-up',
  'bold',
  'calendar',
  'chart-bar',
  'check',
  'chevron-down',
  'chevron-left',
  'chevron-right',
  'chevron-up',
  'circle-alert',
  'circle-check',
  'circle-dot',
  'circle',
  'copy',
  'ellipsis',
  'external-link',
  'file',
  'file-braces',
  'file-code',
  'file-cog',
  'file-text',
  'folder',
  'italic',
  'layout-grid',
  'list',
  'loader-circle',
  'minus',
  'pencil',
  'plus',
  'scissors',
  'search',
  'share',
  'star',
  'strikethrough',
  'trash',
  'underline',
  'x',
];

export const frameworkEntries = [
  ...Object.entries(families).flatMap(([family, parts]) =>
    parts.map((part) => {
      const single = part === 'button' || part === 'toggle';
      return {
        id: `${family}-${part}${single ? '' : '-root'}`,
        source: `packages/prototypes/${family}/src/${part}/${single ? part : 'root'}.proto.ts`,
      };
    })
  ),
  ...icons.map((icon) => ({
    id: `lucide-${icon}-icon`,
    source: `packages/prototypes/lucide/src/icons/${icon}.ts`,
  })),
];

// 编译模式按完整依赖图加载，原有混合模式只使用上面的独立宿主。
export const compilerEntries = [
  ...frameworkEntries,
  ...['rotate-ccw', 'send-horizontal', 'sparkles'].map((icon) => ({
    id: `lucide-${icon}-icon`,
    source: `packages/prototypes/lucide/src/icons/${icon}.ts`,
  })),
  ...['button', 'toggle', 'surface'].map((part) => ({
    id: `liquid-glass-${part}${part === 'surface' ? '-root' : ''}`,
    source: `packages/prototypes/liquid-glass/src/${part}/${part === 'surface' ? 'root' : part}.proto.ts`,
  })),
];
