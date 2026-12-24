/** Family-owned semantic palette. The consumer owns font resources and theme activation. */
// Neutral fills, borders and the page background are Apple's published iOS
// system grays: https://developer.apple.com/design/human-interface-guidelines/color
// The light muted foreground is ours: Apple's strongest light gray, #6c6c70,
// reaches only 4.2:1 on the muted fill.
// Accent reuses this family's secondary pair. Danger fills reuse the project
// defaults in packages/cli/src/legacy/type.ts with explicit family foregrounds;
// these are independent project colors, not Apple dynamic/native color values.
// Native sRGB contrast and optical readability remain separate acceptance.
export const THEME = {
  'light': {
    'muted-foreground': '#626267',
    'font-sans': '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    'font-heading': '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    'font-mono': 'ui-monospace, SFMono-Regular, Menlo, monospace',
    'background': '#f2f2f7',
    'foreground': '#1d1d1f',
    'secondary': '#ffffff',
    // Opaque sRGB composite of 5% black over the family background.
    'secondary-background': '#e6e6eb',
    'secondary-foreground': '#1d1d1f',
    'accent': '#ffffff',
    'accent-foreground': '#1d1d1f',
    'destructive': 'lab(48.4493% 77.4328 61.5452)',
    'destructive-foreground': '#ffffff',
    'primary': '#0061cc',
    'primary-foreground': '#ffffff',
    'border': '#c7c7cc',
    'muted': '#e5e5ea',
    'ring': '#0061cc',
    'radius': '9999px',
    'radius-xl': '12px',
    'radius-lg': '8px',
    'radius-md': '6px',
    'radius-sm': '4px',
  },
  'dark': {
    'muted-foreground': '#aeaeb2',
    'font-sans': '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    'font-heading': '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    'font-mono': 'ui-monospace, SFMono-Regular, Menlo, monospace',
    'background': '#1c1c1e',
    'foreground': '#f5f5f7',
    'secondary': '#2c2c2e',
    // Opaque sRGB composite of 10% white over the family background.
    'secondary-background': '#333335',
    'secondary-foreground': '#f5f5f7',
    'accent': '#2c2c2e',
    'accent-foreground': '#f5f5f7',
    'destructive': 'lab(63.7053% 60.745 31.3109)',
    'destructive-foreground': '#1c1c1e',
    'primary': '#0a6cdb',
    'primary-foreground': '#ffffff',
    'border': '#636366',
    'muted': '#3a3a3c',
    'ring': '#78b7ff',
    'radius': '9999px',
    'radius-xl': '12px',
    'radius-lg': '8px',
    'radius-md': '6px',
    'radius-sm': '4px',
  },
} as const;

export function renderThemeCss(
  options: {
    variablePrefix?: string;
    lightSelector?: string;
    darkSelector?: string;
  } = {}
): string {
  const prefix = options.variablePrefix ?? 'pui-';
  const block = (selector: string, values: Readonly<Record<string, string>>) =>
    `${selector} {\n${Object.entries(values)
      .map(([name, value]) => `  --${prefix}${name}: ${value};`)
      .join('\n')}\n}`;
  return [
    block(options.lightSelector ?? ':root', THEME.light),
    block(options.darkSelector ?? ':root.dark, :root[data-theme="dark"]', THEME.dark),
    '',
  ].join('\n');
}
