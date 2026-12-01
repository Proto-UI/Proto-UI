import { readdirSync } from 'node:fs';
import path from 'node:path';
import { collectProtoStyleTokens } from '../src/services/prototype-style-tokens';
import { describe, expect, it } from 'vitest';
import { renderProtoStyleTokenCss } from '../src/services/proto-style-css';
import { BRUTALIST_STYLE_TOKENS } from '../src/generated/brutalist-style-tokens';
import { BRUTALIST_THEME } from '../../prototypes/brutalist/src/theme';

describe('source-aligned Brutalist style closure', () => {
  it('materializes prototype-owned family, geometry, and reduced-motion transition tokens', () => {
    const css = renderProtoStyleTokenCss(BRUTALIST_STYLE_TOKENS);
    for (const token of [
      'font-sans',
      'font-heading',
      'font-medium',
      'font-bold',
      'rounded-base',
      'rounded-full',
    ])
      expect(BRUTALIST_STYLE_TOKENS).toContain(token);
    // The family recipes now animate via explicit transition-none/duration
    // tokens; `transition-transform` is no longer authored but still lowers.
    expect(BRUTALIST_STYLE_TOKENS).toContain('transition-none');
    expect(css).toContain(
      'font-family: var(--pui-font-sans, ui-sans-serif, system-ui, sans-serif);'
    );
    expect(css).toContain('border-radius: var(--pui-radius);');
    expect(css).toContain('transition-property: none;');
    expect(css).not.toContain('Unsupported Proto UI style tokens');
    // The Input family publishes its focus-visible ring through the Base
    // Input projection's state handles, and splits light/dark ring colors via
    // colorScheme meta rules (`ring-black` in light, `ring-ring` in dark).
    expect(BRUTALIST_STYLE_TOKENS).toContain('data-[focus-visible]:ring-2');
    expect(BRUTALIST_STYLE_TOKENS).toContain('ring-black');
    expect(BRUTALIST_STYLE_TOKENS).toContain('ring-ring');
    expect(css).toContain(
      ':where([data-pui-style~="data-[focus-visible]:ring-2"])[data-focus-visible]'
    );
    expect(css).toContain('--pui-ring-color: #000000;');
    const reduced = renderProtoStyleTokenCss(['transition-transform']).split(
      '@media (prefers-reduced-motion: reduce)'
    )[1];
    expect(reduced).toContain('[data-pui-style~="transition-transform"]');
    expect(reduced).toContain('transition-property: none;');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('transition-property: none;');
    for (const mode of [BRUTALIST_THEME.light, BRUTALIST_THEME.dark]) {
      expect(mode.radius).toBe('5px');
      expect(mode['font-sans']).toContain('"DM Sans"');
    }
  });
  it('retains canonical family defaults while generic Text can explicitly opt into monospace', async () => {
    expect(BRUTALIST_STYLE_TOKENS).toContain('rounded-none');
    expect(BRUTALIST_STYLE_TOKENS).toContain('rounded-full');
    expect(BRUTALIST_STYLE_TOKENS).toContain('font-mono');
    const root = path.resolve('packages/prototypes/brutalist/src');
    const ordinary: string[] = [];
    // Each collection owns a complete source graph. Keep only one graph live
    // as each family is checked.
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'text') continue;
      const tokens = await collectProtoStyleTokens(path.join(root, entry.name));
      if (entry.name === 'progress' || entry.name === 'meter')
        expect(tokens, entry.name).not.toContain('uppercase');
      if (['autocomplete', 'combobox', 'command'].includes(entry.name))
        expect(tokens, entry.name).toContain('uppercase');
      ordinary.push(...tokens);
    }
    expect(ordinary).not.toContain('font-mono');
    expect(renderProtoStyleTokenCss(BRUTALIST_STYLE_TOKENS)).toContain(
      ':where([data-pui-style~="uppercase"]) {\n    text-transform: uppercase;\n  }'
    );
    expect(BRUTALIST_THEME.light.main).toBe('#5294ff');
    // Per-directory source scans across the whole family exceed the 5s
    // default since the multi-profile sources landed.
  }, 120_000);
});
