/** The two style vocabularies of the site, as the native style pass reads them: the tokens of the
 * parts, and the Tailwind classes that a demo gives to its boxes and to the roots of its parts. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderTokenRule } from '../../../../packages/cli/src/services/proto-style-css/utilities.ts';
import { root } from './catalog.mjs';

const require = createRequire(import.meta.url);

/** Tailwind with the site's own stylesheet, so a class means what it means on the page. */
async function loadTailwind() {
  const entry = require.resolve('tailwindcss').replace(/\.js$/, '.mjs');
  const { __unstable__loadDesignSystem: load } = await import(pathToFileURL(entry));
  const file = join(root, 'apps/www/src/styles/tailwindcss.css');
  return load(readFileSync(file, 'utf8'), {
    base: dirname(file),
    async loadStylesheet(id, base) {
      const path =
        id === 'tailwindcss' ? require.resolve('tailwindcss/index.css') : resolve(base, id);
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
    },
  });
}
const tailwind = await loadTailwind();
const siteVariables = Object.fromEntries(
  [...tailwind.theme.entries()].map(([name, { value }]) => [name, value])
);

/** `check:gpui-style-fixture` keeps this file equal to the themes of the libraries. */
const fixture = JSON.parse(
  readFileSync(join(root, 'native/gpui/fixtures/theme-tokens.json'), 'utf8')
).themes;
export const nativeThemes = Object.fromEntries(
  Object.entries(fixture).map(([name, { light, dark }]) => [
    name,
    { light: { ...siteVariables, ...light }, dark: { ...siteVariables, ...dark } },
  ])
);

const FONTS = [
  { family: 'Geist', file: 'geist/Geist-Variable.ttf', license: 'geist/OFL.txt' },
  { family: 'DM Sans', file: 'dm-sans/DMSans-Variable.ttf', license: 'dm-sans/OFL.txt' },
  { family: 'Inter', file: 'inter/Inter-latin.ttf', license: 'inter/OFL.txt' },
  { family: 'Geist Mono', file: 'geist-mono/GeistMono-latin.ttf', license: 'geist-mono/OFL.txt' },
  {
    family: 'Space Mono',
    file: 'space-mono/SpaceMono-400-latin.ttf',
    license: 'space-mono/OFL.txt',
  },
];
const assets = join(root, 'apps/www/src/styles/assets/font');
export const nativeFonts = FONTS.map(({ family, file, license }) => ({
  family,
  // A name with a weight stands for the two files of a family that is not variable.
  files: file.includes('-400')
    ? [400, 700].map((weight) => ({ weight, file: join(assets, file.replace('400', weight)) }))
    : [{ file: join(assets, file) }],
  license: readFileSync(join(assets, license), 'utf8'),
}));

/** The first families of the theme that the engine carries. A theme without fonts has the site's. A
 * theme that only names fonts of the device gets Inter and Geist Mono for them. */
export function themeFonts(theme) {
  const first = (name, site, device) => {
    const stack = fixture[theme].light[name];
    const names = stack?.split(',').map((family) => family.trim().replaceAll('"', ''));
    const carried = (name) => FONTS.some(({ family }) => family === name);
    return !names ? site : (names.find(carried) ?? device);
  };
  return {
    sans: first('--pui-font-sans', 'Geist', 'Inter'),
    mono: first('--pui-font-mono', 'Geist Mono', 'Geist Mono'),
  };
}

const declaration = (line) => {
  const at = line.indexOf(':');
  return [
    line.slice(0, at).trim(),
    line
      .slice(at + 1)
      .replace(/;\s*$/, '')
      .trim(),
  ];
};

/** Marks a class of a demo, because both vocabularies can have one name. */
export const siteToken = (name) => `~${name}`;

// Tailwind joins some values from several classes. These are the parts that a record keeps apart.
const JOINED = {
  '--tw-shadow': '--pui-shadow',
  '--tw-ring-color': '--pui-ring-color',
  '--tw-translate-x': '--pui-translate-x',
  '--tw-translate-y': '--pui-translate-y',
  '--tw-scale-x': '--pui-scale-x',
  '--tw-scale-y': '--pui-scale-y',
  '--tw-ring-inset': '--pui-ring-inset',
  '--tw-ring-offset-color': '--pui-ring-offset-color',
};

/** Tailwind repeats these values in a property of its own, or only prepares them for one. */
const REPEATED =
  /^--tw-(font-weight|tracking|leading|(outline|border)-style|ring-offset-shadow|space-[xy]-reverse|duration|ease|(backdrop-)?blur|content|scale-z)$/;

/** The rule of one class, from the CSS that Tailwind writes for it. */
function siteRule(css, order) {
  const declarations = [];
  const variants = [];
  let from;
  // The rule comes first. The `@property` blocks after it only give initial values.
  for (const line of css.slice(0, css.indexOf('\n}')).split('\n').slice(1)) {
    const text = line.trim();
    if (text === '}') continue;
    if (text.endsWith('{')) {
      const width = /^@media \(width >= ([\d.]+)rem\) \{$/.exec(text)?.[1];
      if (width) from = Number(width) * 16;
      else variants.push(text.includes('[data-theme=dark]') ? 'dark' : text.slice(0, -1).trim());
      continue;
    }
    const [property, authored] = declaration(text);
    const value = authored
      .replaceAll('var(--tw-border-style)', 'solid')
      .replace(/var\(--tw-shadow-color, ((?:[^()]|\([^()]*\))+)\)/g, '$1');
    const ring = /calc\(([\d.]+px) \+ var\(--tw-ring-offset-width\)\)/.exec(value)?.[1];
    if (property === '--tw-ring-shadow' && ring) declarations.push(['--pui-ring-width', ring]);
    else if (JOINED[property]) declarations.push([JOINED[property], value]);
    else if (property === '--tw-numeric-spacing')
      declarations.push(['font-variant-numeric', value]);
    else if (property === '--tw-ring-offset-width')
      // An offset is white until a class colours it.
      declarations.push(['--pui-ring-offset-width', value], ['--pui-ring-offset-color', '#fff']);
    else if (property.startsWith('--tw-')) {
      // The lowering refuses the rest with its name.
      if (!REPEATED.test(property)) declarations.push([property, value]);
    } else if (!/var\(--tw-(?!leading)/.test(value)) declarations.push([property, value]);
    else if (!/^(box-shadow|translate|scale|font-variant-numeric)$/.test(property))
      declarations.push([property, value]);
  }
  return { declarations, variants, from, order };
}

/** The longhands of a `font` with a weight, a size and a line height. */
const expand = ([property, value]) => {
  const font = property === 'font' && /^(\d+) ([\d.]+rem)\/([\d.]+rem) (.+)$/.exec(value);
  if (!font) return [[property, value]];
  return ['font-weight', 'font-size', 'line-height', 'font-family'].map((name, at) => [
    name,
    font[at + 1],
  ]);
};

/** The global rules of the demo pages. They are in no layer, so they win over every class. */
const page = readFileSync(join(root, 'apps/www/src/components/DraftProjectionStyle.astro'), 'utf8');
const pageRules = [...page.matchAll(/<style is:global>(.*?)<\/style>/gs)].flatMap(([, css]) =>
  [...css.replace(/\/\*.*?\*\//gs, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
    ([, selector, body]) => {
      const [, name, attribute, value] =
        /^\.([\w-]+)(?: \[([\w-]+)='([\w-]+)'\])?$/.exec(selector.trim()) ?? [];
      if (!name)
        throw new Error(`The native previews cannot read the page rule ${selector.trim()}`);
      return {
        name,
        attribute,
        value,
        token: siteToken(attribute ? `${name}[${attribute}=${value}]` : name),
        declarations: body
          .split(';')
          .map((line) => line.replace(/\s+/g, ' ').trim())
          .filter(Boolean)
          .map(declaration)
          .flatMap(expand),
      };
    }
  )
);

/** The tokens of the page rules for a box with `attrs` inside boxes with the classes `around`. */
export const pageTokens = (attrs, around) =>
  pageRules
    .filter(
      ({ name, attribute, value }) => attribute && attrs[attribute] === value && around.has(name)
    )
    .map(({ token }) => token);

/** The rule of every part token, and of every class in `classes` under its `siteToken` name. */
export function createRules(classes) {
  const names = [...new Set(classes)];
  const order = new Map(tailwind.getClassOrder(names));
  const site = new Map(
    tailwind
      .candidatesToCss(names)
      .flatMap((css, at) =>
        css ? [[siteToken(names[at]), siteRule(css, Number(order.get(names[at])))]] : []
      )
  );
  // The `*` rule of `tailwindcss.css`. Every other rule wins over it.
  site.set(siteToken('*'), {
    declarations: [['border-color', 'var(--color-border)']],
    variants: [],
    order: -1,
  });
  for (const { token, declarations } of pageRules)
    site.set(token, { declarations, variants: [], order: Number.MAX_SAFE_INTEGER });
  return (token) => {
    if (token.startsWith('~')) return site.get(token);
    const rule = renderTokenRule(token);
    return (
      rule && {
        declarations: rule.css.map(declaration),
        variants: rule.variants,
        order: rule.priority,
      }
    );
  };
}
