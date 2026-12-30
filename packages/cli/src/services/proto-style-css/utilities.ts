import {
  isStaticPlaceholderColorToken,
  overridePriority,
  splitVariants,
  type CssRule,
} from './selectors.js';
import { colorVars, createStaticUtilities, spacing } from './tables.js';

export function composedShadow(): string[] {
  return [
    'box-shadow: var(--pui-ring-offset-shadow, 0 0 #0000), var(--pui-ring-shadow, 0 0 #0000), var(--pui-shadow, 0 0 #0000);',
  ];
}

export function ringShadow(): string[] {
  return [
    '--pui-ring-offset-shadow: 0 0 0 var(--pui-ring-offset-width, 0px) var(--pui-ring-offset-color, var(--pui-background));',
    '--pui-ring-shadow: var(--pui-ring-inset,) 0 0 0 calc(var(--pui-ring-width, 0px) + var(--pui-ring-offset-width, 0px)) var(--pui-ring-color, var(--pui-ring));',
    ...composedShadow(),
  ];
}

export function transformValue(): string {
  return [
    'transform: translate(var(--pui-translate-x, 0), var(--pui-translate-y, 0)) scale(var(--pui-scale-x, 1), var(--pui-scale-y, 1));',
  ].join('');
}

const staticUtilities = createStaticUtilities({
  composedShadow,
  ringShadow,
  transformValue,
});

export function renderTokenRule(token: string): CssRule | null {
  const variants = splitVariants(token);
  const utility = variants.pop() ?? token;
  // Internal translation artifacts may carry variants without passing through
  // author validation. Never report inert highlight user-select CSS as support.
  if (variants.includes('selection') && /^select-(auto|text|none)$/.test(utility)) {
    return null;
  }
  if (variants.includes('placeholder') && !isStaticPlaceholderColorToken(`placeholder:${utility}`))
    return null;
  const css = renderUtility(utility);
  if (!css) return null;
  const dark = variants.includes('dark');
  // 暗色上下文的特异性为零，排在默认规则之后、状态规则之前。每组有三级覆盖顺序。
  const condition = variants.length === 0 ? 0 : variants.length === 1 && dark ? 1 : 2;
  return {
    token,
    css,
    utility,
    variants,
    dark,
    motionReduce: variants.includes('motion-reduce'),
    priority: condition * 3 + overridePriority(utility, css),
  };
}

export function renderUtility(utility: string): string[] | null {
  if (Object.hasOwn(staticUtilities, utility)) return staticUtilities[utility] ?? [];

  const spacingRule = renderSpacingUtility(utility);
  if (spacingRule) return spacingRule;

  const typographyRule = renderLengthTypographyUtility(utility);
  if (typographyRule) return typographyRule;

  const colorRule = renderColorUtility(utility);
  if (colorRule) return colorRule;

  const roundedRule = renderRoundedUtility(utility);
  if (roundedRule) return roundedRule;

  const opacityRule = renderOpacityUtility(utility);
  if (opacityRule) return opacityRule;

  const transformRule = renderTransformUtility(utility);
  if (transformRule) return transformRule;

  return null;
}

/** The same nonnegative decimal length grammar as split-host lengths, limited to px and rem. */
export function renderLengthTypographyUtility(utility: string): string[] | null {
  const match = utility.match(/^(text|leading)-\[(\d*\.?\d+)(px|rem)\]$/);
  if (!match || !Number.isFinite(Number(match[2]))) return null;
  const value = spacingValue(`[${match[2]}${match[3]}]`);
  return [`${match[1] === 'text' ? 'font-size' : 'line-height'}: ${value};`];
}

export function renderSpacingUtility(utility: string): string[] | null {
  const pulled = utility.match(/^-(ms|me)-([\d.]+)$/);
  if (pulled) {
    const value = spacingValue(pulled[2]);
    const side = pulled[1] === 'ms' ? 'start' : 'end';
    return value ? [`margin-inline-${side}: -${value};`] : null;
  }
  const spacingMatch = utility.match(
    /^(gap|basis|h|w|min-h|min-w|max-h|max-w|size|p|px|py|pl|pr|ps|pe|pt|pb|mx|my|mt|mb|ml|mr|ms|me|top|bottom|left|right|start|end)-(.+)$/
  );
  if (!spacingMatch) return null;
  const [, kind, rawValue] = spacingMatch;
  const value = spacingValue(rawValue);
  if (!value) return null;

  if (kind === 'gap') return [`gap: ${value};`];
  if (kind === 'basis') return [`flex-basis: ${value};`];
  if (kind === 'h') return [`height: ${value};`];
  if (kind === 'w') return [`width: ${value};`];
  if (kind === 'min-h') return [`min-height: ${value};`];
  if (kind === 'min-w') return [`min-width: ${value};`];
  if (kind === 'max-h') return [`max-height: ${value};`];
  if (kind === 'max-w') return [`max-width: ${value};`];
  if (kind === 'size') return [`width: ${value};`, `height: ${value};`];
  if (kind === 'p') return [`padding: ${value};`];
  if (kind === 'px') return [`padding-inline: ${value};`];
  if (kind === 'py') return [`padding-block: ${value};`];
  if (kind === 'pl') return [`padding-left: ${value};`];
  if (kind === 'pr') return [`padding-right: ${value};`];
  if (kind === 'ps') return [`padding-inline-start: ${value};`];
  if (kind === 'pe') return [`padding-inline-end: ${value};`];
  if (kind === 'pt') return [`padding-top: ${value};`];
  if (kind === 'pb') return [`padding-bottom: ${value};`];
  if (kind === 'mx') return [`margin-inline: ${value};`];
  if (kind === 'my') return [`margin-block: ${value};`];
  if (kind === 'mt') return [`margin-top: ${value};`];
  if (kind === 'mb') return [`margin-bottom: ${value};`];
  if (kind === 'ml') return [`margin-left: ${value};`];
  if (kind === 'mr') return [`margin-right: ${value};`];
  if (kind === 'ms') return [`margin-inline-start: ${value};`];
  if (kind === 'me') return [`margin-inline-end: ${value};`];
  if (kind === 'top') return [`top: ${value};`];
  if (kind === 'bottom') return [`bottom: ${value};`];
  if (kind === 'right') return [`right: ${value};`];
  if (kind === 'left') return [`left: ${value};`];
  if (kind === 'start') return [`inset-inline-start: ${value};`];
  if (kind === 'end') return [`inset-inline-end: ${value};`];
  return null;
}

export function renderColorUtility(utility: string): string[] | null {
  // One pinned Rhea/Luma secondary hover expression, not arbitrary CSS admission.
  if (utility === 'bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)]') {
    return [
      'background-color: color-mix(in oklch, var(--pui-secondary), var(--pui-foreground) 5%);',
    ];
  }
  if (utility === 'ring-black') return ['--pui-ring-color: #000000;', ...ringShadow()];
  // Navbar focus is literal white even inside another consumer's page palette.
  if (utility === 'ring-white') return ['--pui-ring-color: #ffffff;', ...ringShadow()];
  if (utility === 'bg-black/50') return ['background-color: rgb(0 0 0 / 0.5);'];
  if (utility === 'bg-black/80') return ['background-color: rgb(0 0 0 / 0.8);'];

  const colorMatch = utility.match(
    /^(bg|text|border-b|border|ring|ring-offset)-([a-z-]+)(?:\/(\d+))?$/
  );
  if (!colorMatch) return null;
  const [, kind, name, opacity] = colorMatch;
  if (!colorVars.has(name)) return null;
  const color = colorValue(name, opacity);

  if (kind === 'bg') return [`background-color: ${color};`];
  if (kind === 'text') return [`color: ${color};`];
  if (kind === 'border-b') return [`border-bottom-color: ${color};`];
  if (kind === 'border') return [`border-color: ${color};`];
  if (kind === 'ring') return [`--pui-ring-color: ${color};`, ...ringShadow()];
  if (kind === 'ring-offset') return [`--pui-ring-offset-color: ${color};`];
  return null;
}

export function renderRoundedUtility(utility: string): string[] | null {
  const directional = utility.match(
    /^rounded-([trbl])-(sm|md|lg|xl|\[var\(--pui-radius-(?:2xl|3xl|4xl)\)\]|\[(?:3|4|5|6)px\])$/
  );
  if (directional) {
    const [, side, raw] = directional;
    const value = raw.startsWith('[') ? raw.slice(1, -1) : `var(--pui-radius-${raw})`;
    const corners =
      side === 't'
        ? ['top-left', 'top-right']
        : side === 'r'
          ? ['top-right', 'bottom-right']
          : side === 'b'
            ? ['bottom-left', 'bottom-right']
            : ['top-left', 'bottom-left'];
    return corners.map((corner) => `border-${corner}-radius: ${value};`);
  }
  if (utility === 'rounded-[min(var(--pui-radius-4xl),24px)]')
    return ['border-radius: min(var(--pui-radius-4xl), 24px);'];
  if (utility === 'rounded-t-[min(var(--pui-radius-4xl),24px)]')
    return [
      'border-top-left-radius: min(var(--pui-radius-4xl), 24px);',
      'border-top-right-radius: min(var(--pui-radius-4xl), 24px);',
    ];
  if (utility === 'rounded-b-[min(var(--pui-radius-4xl),24px)]')
    return [
      'border-bottom-left-radius: min(var(--pui-radius-4xl), 24px);',
      'border-bottom-right-radius: min(var(--pui-radius-4xl), 24px);',
    ];

  if (utility === 'rounded-[var(--pui-radius-xl)]') return ['border-radius: var(--pui-radius-xl);'];
  if (utility === 'rounded-[var(--pui-radius-3xl)]')
    return ['border-radius: var(--pui-radius-3xl);'];
  if (utility === 'rounded-[var(--pui-radius-2xl)]')
    return ['border-radius: var(--pui-radius-2xl);'];
  if (utility === 'rounded-[var(--pui-radius-4xl)]')
    return ['border-radius: var(--pui-radius-4xl);'];
  if (utility === 'rounded-base') return ['border-radius: var(--pui-radius);'];
  if (utility === 'rounded-none') return ['border-radius: 0;'];
  if (utility === 'rounded-full') return ['border-radius: 9999px;'];
  if (utility === 'rounded-xl') return ['border-radius: var(--pui-radius-xl);'];
  if (utility === 'rounded-lg') return ['border-radius: var(--pui-radius-lg);'];
  if (utility === 'rounded-md') return ['border-radius: var(--pui-radius-md);'];
  if (utility === 'rounded-sm') return ['border-radius: var(--pui-radius-sm);'];
  const pixels = utility.match(/^rounded-\[(\d+px)\]$/);
  if (pixels) return [`border-radius: ${pixels[1]};`];
  // The flatter corner of Apple's panels. The curve starts farther from the corner than in a circle,
  // so its box is larger. A browser without corner-shape keeps the circle, which lies at most
  // 1.6 % of the radius beside it. The two numbers are measured: internal/models/liquid-glass/optics.json.
  const continuous = utility.match(/^rounded-continuous-\[(\d+)px\]$/);
  if (continuous) {
    const box = Number((Number(continuous[1]) * 1.37).toFixed(2));
    return [
      `border-radius: ${continuous[1]}px;`,
      `border-radius: if(supports(corner-shape: superellipse(1.55)): ${box}px; else: ${continuous[1]}px);`,
      'corner-shape: superellipse(1.55);',
    ];
  }
  if (
    utility === 'rounded-[min(var(--radius-md),10px)]' ||
    utility === 'rounded-[min(var(--pui-radius-md),10px)]'
  ) {
    return ['border-radius: min(var(--pui-radius-md), 10px);'];
  }
  if (
    utility === 'rounded-[min(var(--radius-md),8px)]' ||
    utility === 'rounded-[min(var(--pui-radius-md),8px)]'
  ) {
    return ['border-radius: min(var(--pui-radius-md), 8px);'];
  }
  if (
    utility === 'rounded-[min(var(--radius-md),12px)]' ||
    utility === 'rounded-[min(var(--pui-radius-md),12px)]'
  ) {
    return ['border-radius: min(var(--pui-radius-md), 12px);'];
  }
  return null;
}

export function renderTransformUtility(utility: string): string[] | null {
  if (utility === '-translate-x-1/2') return ['--pui-translate-x: -50%;', transformValue()];
  if (utility === '-translate-y-1/2') return ['--pui-translate-y: -50%;', transformValue()];
  if (utility === 'translate-x-0') return ['--pui-translate-x: 0px;', transformValue()];
  if (utility === 'translate-y-0') return ['--pui-translate-y: 0px;', transformValue()];
  if (utility === 'translate-y-px') return ['--pui-translate-y: 1px;', transformValue()];
  if (utility === 'translate-x-px') return ['--pui-translate-x: 1px;', transformValue()];
  if (utility === '-translate-x-px') return ['--pui-translate-x: -1px;', transformValue()];
  if (utility === '-translate-y-px') return ['--pui-translate-y: -1px;', transformValue()];

  const translateMatch = utility.match(/^translate-(x|y)-(.+)$/);
  if (translateMatch) {
    const [, axis, rawValue] = translateMatch;
    const value = spacingValue(rawValue);
    if (value) return [`--pui-translate-${axis}: ${value};`, transformValue()];
  }

  const scaleMatch = utility.match(/^scale-\[(.+)\]$/);
  if (scaleMatch) {
    const value = spacingValue(`[${scaleMatch[1]}]`);
    if (value) return [`--pui-scale-x: ${value};`, `--pui-scale-y: ${value};`, transformValue()];
  }

  return null;
}

/**
 * One controlled arbitrary opacity expression for stack depth fading.
 * Accepts only `calc(1 - var(--pui-stack-index) * <nonnegative number>)`.
 */
export function renderOpacityUtility(utility: string): string[] | null {
  if (!utility.startsWith('opacity-[') || !utility.endsWith(']')) return null;
  const raw = utility.slice('opacity-['.length, -1);
  if (!raw || raw.includes('[') || raw.includes(']')) return null;
  const normalized = raw.replaceAll('_', ' ').trim();
  const match = /^calc\(\s*1\s*-\s*var\(--pui-stack-index\)\s*\*\s*(\d*\.?\d+)\s*\)$/.exec(
    normalized
  );
  if (!match || !Number.isFinite(Number(match[1]))) return null;
  return [`opacity: calc(1 - var(--pui-stack-index)*${match[1]});`];
}

function spacingValue(raw: string): string | null {
  if (raw === 'fit') return 'fit-content';
  if (raw === 'full') return '100%';
  if (raw === '1/2') return '50%';
  if (raw === '1/3') return '33.333333333333%';
  if (raw.startsWith('[') && raw.endsWith(']')) return raw.slice(1, -1).replaceAll('_', ' ');
  return Object.hasOwn(spacing, raw) ? spacing[raw] : null;
}

function colorValue(name: string, opacity?: string): string {
  const base = `var(--pui-${name})`;
  if (!opacity) return base;
  return `color-mix(in oklab, ${base} ${Number(opacity)}%, transparent)`;
}
