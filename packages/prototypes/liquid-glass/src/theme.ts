/** Family-owned semantic palette. The consumer owns font resources and theme activation. */
// primary, destructive, muted and the light background are colours that Apple
// publishes: https://developer.apple.com/design/human-interface-guidelines/color
// Label inks, the disabled pairs, fill, dim and the slider, switch and
// segmented colours were measured on Apple's own
// controls in the iOS 26.2 simulator, and so were the stepper colours. A field has
// Apple's fill for shapes of that size. White on primary or destructive is about
// 3.5:1: that is how Apple draws the label of a tinted control, and it is below
// WCAG AA for text of that size. The strong pairs are Apple's published colours
// for increased contrast; their labels reach 4.5:1.
// primary and destructive are fills under a white label. The inks are for
// coloured text on a page, where those fills reach only about 3:1. The light
// inks are ours, because Apple's strong blue and red reach only 4.1:1 on the
// grouped background.
// So is the light muted-foreground: #6c6c70 reaches only 4.2:1 on muted.
// placeholder is ours too: Apple's has a contrast of about 1.7:1. These are the faintest
// greys that still reach 4.5:1 on a field, also when it is disabled.
// destructive-glass is red text on glass. Apple mixes its red with what is behind
// the glass; these values lie between the two backgrounds that were measured and
// are at most 7 of 255 away from either in any channel.
// secondary-label is Apple's published secondary label. It heads a group in an iOS menu.
// selection-glass is the row under the pointer in a macOS menu. Apple mixes its blue with
// what is behind the glass: #2088f5 to #48a1ff in the light look, #1355b8 to #1f67d3 in
// the dark one, on four backdrops. These values lie in the middle.
// Fonts: Apple devices use their own system font. It may not be distributed, so
// other devices use Inter when the application provides it. `system-ui` must
// not come before Inter: it exists on every device and would always win.
export const THEME = {
  'light': {
    'muted-foreground': '#626267',
    'font-sans': '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif',
    'font-heading': '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif',
    'font-mono': 'ui-monospace, SFMono-Regular, Menlo, "Geist Mono", Consolas, monospace',
    'background': '#f2f2f7',
    'foreground': '#000000',
    'secondary': '#ffffff',
    'secondary-background': '#e6e6eb',
    'secondary-foreground': '#000000',
    'accent': '#ffffff',
    'accent-foreground': '#000000',
    'destructive': '#ff383c',
    'destructive-foreground': '#ffffff',
    'primary': '#0088ff',
    'primary-foreground': '#ffffff',
    'border': '#c6c6c8',
    'muted': '#e5e5ea',
    'ring': '#0061cc',
    'radius': '9999px',
    'radius-xl': '12px',
    'radius-lg': '8px',
    'radius-md': '6px',
    'radius-sm': '4px',
    'destructive-ink': '#d70015',
    'destructive-glass': '#f8343a',
    'primary-ink': '#0061cc',
    'primary-strong': '#1e6ef4',
    // The selected tab of Apple's tab bar.
    'primary-bar': '#007ef5',
    'destructive-strong': '#e9152d',
    'strong-foreground': '#ffffff',
    'fill': 'rgb(0 0 0 / 0.12)',
    // Measured on Apple's light alert (motion-magnet-Alert.mp4): flat buttons sit at 208/237 (12% black)
    // at rest and brighten towards white to 229/239 (4% black) while pressed, matching dark mode.
    'fill-pressed': 'rgb(0 0 0 / 0.04)',
    'dim': 'rgb(0 0 0 / 0.2)',
    'disabled-foreground': '#c4c4c4',
    // The row under the pointer in a macOS menu.
    'secondary-label': 'rgb(60 60 67 / 0.6)',
    'selection': '#0064e1',
    'selection-glass': '#3494fa',
    'selection-foreground': '#ffffff',
    'disabled-fill': '#ececed',
    'disabled-fill-foreground': '#b7b7b8',
    'slider-track': 'rgb(21 21 21 / 0.11)',
    'switch-on': '#34c759',
    'switch-on-strong': '#008932',
    'placeholder': '#646468',
    'field': 'rgb(118 118 128 / 0.12)',
    'field-disabled': 'rgb(118 118 128 / 0.06)',
    'stepper': 'rgb(118 118 128 / 0.12)',
    'stepper-divider': 'rgb(60 60 67 / 0.3)',
    'switch-off': 'rgb(87 87 93 / 0.35)',
    'switch-on-disabled': '#99e3ac',
    'segmented': 'rgb(128 128 136 / 0.13)',
    'segmented-selected': '#ffffff',
    'segmented-mark': '#ffffff',
    // 9 % and 18 % of the foreground over the bar, which the held lens needs as an opaque colour.
    'bar-selected': '#e8e8e8',
  },
  'dark': {
    'muted-foreground': '#aeaeb2',
    'font-sans': '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif',
    'font-heading': '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif',
    'font-mono': 'ui-monospace, SFMono-Regular, Menlo, "Geist Mono", Consolas, monospace',
    'background': '#000000',
    'foreground': '#f3f3f3',
    'secondary': '#1c1c1e',
    'secondary-background': '#2c2c2e',
    'secondary-foreground': '#f3f3f3',
    'accent': '#1c1c1e',
    'accent-foreground': '#f3f3f3',
    'destructive': '#ff4245',
    'destructive-foreground': '#ffffff',
    'primary': '#0091ff',
    'primary-foreground': '#ffffff',
    'border': '#38383a',
    'muted': '#2c2c2e',
    'ring': '#78b7ff',
    'radius': '9999px',
    'radius-xl': '12px',
    'radius-lg': '8px',
    'radius-md': '6px',
    'radius-sm': '4px',
    'destructive-ink': '#ff6165',
    'destructive-glass': '#ff525a',
    'primary-ink': '#5cb8ff',
    'primary-strong': '#5cb8ff',
    'primary-bar': '#38c4ff',
    'destructive-strong': '#ff6165',
    'strong-foreground': '#000000',
    'fill': 'rgb(255 255 255 / 0.11)',
    'fill-pressed': 'rgb(255 255 255 / 0.19)',
    'dim': 'rgb(0 0 0 / 0.48)',
    'disabled-foreground': '#444444',
    'secondary-label': 'rgb(235 235 245 / 0.6)',
    'selection': '#0052d2',
    'selection-glass': '#195ec5',
    'selection-foreground': '#ffffff',
    'disabled-fill': '#2a2a2c',
    'disabled-fill-foreground': '#575758',
    'slider-track': 'rgb(255 255 255 / 0.1)',
    'switch-on': '#30d158',
    'switch-on-strong': '#4ad968',
    'placeholder': '#9a9a9f',
    'field': 'rgb(118 118 128 / 0.24)',
    'field-disabled': 'rgb(118 118 128 / 0.12)',
    'stepper': 'rgb(255 255 255 / 0.07)',
    'stepper-divider': 'rgb(235 235 245 / 0.3)',
    'switch-off': 'rgb(229 229 239 / 0.31)',
    'switch-on-disabled': '#18692c',
    'segmented': 'rgb(118 118 131 / 0.24)',
    // Apple's 47 % of the mark over its track on black. A lens needs an opaque fill.
    'segmented-selected': '#6a6a70',
    'segmented-mark': '#c1c1cc',
    'bar-selected': '#434345',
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
