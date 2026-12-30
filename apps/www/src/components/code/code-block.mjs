import { isSiteFamily } from './families.mjs';

/**
 * The one container of source code. Fences, commands, usage examples and the source of a preview
 * are all made here, so they cannot drift apart.
 *
 * @typedef {import('hast').Element | { type: 'raw', value: string }} Source
 * @typedef {{ name?: string, label?: string, pre: Source, lines: number, href?: string }} CodeFile
 */

/** @returns {import('hast').Element} */
const h = (tagName, properties = {}, ...children) => ({
  type: 'element',
  tagName,
  properties,
  children: children
    .flat()
    .filter(Boolean)
    .map((child) => (typeof child === 'string' ? { type: 'text', value: child } : child)),
});

const icon = (name, ...paths) =>
  h(
    'svg',
    {
      className: [`code__${name}`],
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      ariaHidden: 'true',
    },
    paths.map((d) => h('path', { d }))
  );

/** What each library calls a quiet button in a bar. */
const BUTTONS = {
  shadcn: { quiet: 'ghost', icon: 'icon-sm' },
  brutalist: { quiet: 'noShadow', icon: 'icon-sm' },
  duostrap: { quiet: 'link', icon: 'small' },
  'liquid-glass': { quiet: 'regular', icon: 'icon-sm' },
};

const TEXT = {
  en: {
    copy: 'Copy',
    code: 'Copy code',
    files: 'Files',
    source: 'GitHub',
    more: (lines) => `Show all ${lines} lines`,
    less: 'Show less',
  },
  'zh-cn': {
    copy: '复制',
    code: '复制代码',
    files: '文件',
    source: 'GitHub',
    more: (lines) => `展开全部 ${lines} 行`,
    less: '收起',
  },
};

const baseName = (path) => path.split('/').at(-1);
/** The file name, with as many folders as it takes to tell it from the others. */
export function shortNames(paths) {
  return paths.map((path) => {
    const parts = path.split('/');
    let size = 1;
    const tail = (from) => from.split('/').slice(-size).join('/');
    while (
      size < parts.length &&
      paths.some((other) => other !== path && tail(other) === tail(path))
    )
      size++;
    return tail(path);
  });
}

let ids = 0;

/**
 * @param {{
 *   files: readonly CodeFile[], locale?: string, family?: string, label?: string, copyLabel?: string,
 *   tabsLabel?: string, visible?: number, id?: string, sourceLabel?: string,
 * }} options `visible` is how many lines show before the reader asks for all of them.
 */
export function codeBlock({
  files,
  locale,
  family,
  label,
  copyLabel,
  tabsLabel,
  visible = Infinity,
  sourceLabel,
  id,
}) {
  const panel = id ?? `code-${++ids}`;
  const text = TEXT[locale === 'zh-cn' ? 'zh-cn' : 'en'];
  const look = isSiteFamily(family) ? family : 'shadcn';
  const button = (kind, properties, ...children) =>
    h(
      `wc-site-${look}-button`,
      {
        'data-site-button': '',
        'data-site-control-family': look,
        'data-variant': BUTTONS[look].quiet,
        'data-size': kind === 'icon' ? BUTTONS[look].icon : 'sm',
        role: 'button',
        ...properties,
      },
      ...children
    );
  const copy = button(
    'icon',
    { className: ['code__copy'], 'data-code-copy': '', ariaLabel: copyLabel ?? text.code },
    icon('idle', 'M8 8h12v12H8z', 'M16 8V4H4v12h4'),
    icon('done', 'M20 6 9 17l-5-5')
  );
  const several = files.length > 1;
  // A command is one line. A bar above it would be larger than what it says.
  const command = files.every((file) => file.lines === 1 && (several ? file.label : !file.name));
  const names = files.map((file) => file.label ?? file.name ?? '');
  const short = several && !files[0].label ? shortNames(names) : names;
  const source = (file, index) =>
    file.href &&
    h(
      'a',
      {
        className: ['code__source'],
        href: file.href,
        target: '_blank',
        rel: ['noopener', 'noreferrer'],
        ...(several ? { 'data-code-for': String(index), hidden: index > 0 } : {}),
      },
      sourceLabel ?? text.source,
      icon('out', 'M7 7h10v10', 'M7 17 17 7')
    );
  const head = several
    ? h(
        'nav',
        { className: ['code__tabs'], ariaLabel: tabsLabel ?? text.files, 'data-code-tabs': '' },
        files.map((file, index) =>
          h(
            'a',
            {
              href: `#${panel}-${index}`,
              title: file.name && short[index] !== file.name ? file.name : undefined,
              'data-value': String(index),
              ariaCurrent: index ? undefined : 'true',
            },
            short[index]
          )
        )
      )
    : names[0] && h('span', { className: ['code__title'], title: names[0] }, names[0]);
  const body = (file, index) => {
    const folded = file.lines > visible + 2;
    return h(
      'div',
      {
        className: ['code__body'],
        ...(several
          ? { id: `${panel}-${index}`, 'data-code-panel': String(index), hidden: index > 0 }
          : {}),
        'data-lines': file.lines,
        'data-visible': Number.isFinite(visible) ? visible : undefined,
        'data-folded': folded ? '' : undefined,
        style: folded ? `--code-visible:${visible}` : undefined,
      },
      file.pre,
      (folded || (Number.isFinite(visible) && files.length === 1)) &&
        h(
          'div',
          { className: ['code__more'], hidden: !folded },
          button(
            'text',
            {
              'data-code-more': '',
              ariaExpanded: 'false',
              'data-more': text.more('{lines}'),
              'data-less': text.less,
            },
            h('span', { 'data-code-label': '' }, text.more(file.lines))
          )
        )
    );
  };
  return h(
    'figure',
    {
      id,
      className: ['code'],
      'data-code': '',
      'data-bare': head && !command ? undefined : '',
      ariaLabel: label ?? (names[0] ? baseName(names[0]) : undefined),
    },
    head &&
      !command &&
      h('figcaption', { className: ['code__bar'] }, head, files.map(source), copy),
    (command || !head) && h('div', { className: ['code__side'] }, head, copy),
    files.map(body)
  );
}
