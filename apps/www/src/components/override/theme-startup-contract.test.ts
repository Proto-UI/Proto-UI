import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ShadcnButton } from '../../generated/compiled/wc/shadcn-button';
import { initSiteControls } from '../site-shadcn-controls';
import { styleTokens } from '../../../test/helpers/style-tokens';

it('uses the same public header recipe for theme SSR paint and runtime props', () => {
  const theme = readFileSync('apps/www/src/components/override/ThemeToggle.astro', 'utf8');
  expect(theme).toContain('const buttonProps = headerButtonProps(family)');
  expect(theme).toContain('snapshotStartupStyle(`${family}-button`, buttonProps)');
  expect(theme).toContain('data-variant={buttonProps.variant}');
  expect(theme).toContain('data-size={buttonProps.size}');
  expect(theme).toContain('data-header-button-size="icon"');
  expect(theme).toContain("data-pui-style={startupTokens.join(' ')}");
  expect(theme).toContain('aria-pressed="false"');
  expect(theme).toContain('event instanceof CustomEvent');
});

it('hands SSR theme paint to the first compiled render and preserves later public changes', async () => {
  const header = document.createElement('header');
  header.dataset.siteHeader = '';
  header.innerHTML = `<wc-site-shadcn-button data-site-button data-theme-toggle
    data-pui-style="bg-secondary" data-size="icon" aria-label="Theme"></wc-site-shadcn-button>`;
  document.body.append(header);
  try {
    initSiteControls(header);
    const button = header.querySelector<ShadcnButton>('wc-site-shadcn-button')!;
    expect(button).toBeInstanceOf(ShadcnButton);
    expect(button.styleProfile).toBe('luma');
    expect(styleTokens(button).includes('bg-secondary')).toBe(true);
    expect(button.getAttribute('aria-label')).toBe('Theme');
    expect(customElements.get('wc-shadcn-select-root')).toBeUndefined();
    button.setProps({ variant: 'ghost', size: 'sm' });
    button.remove();
    await Promise.resolve();
    header.append(button);
    initSiteControls(header);
    expect(button.variant).toBe('ghost');
    expect(button.size).toBe('sm');
    expect(styleTokens(button).includes('bg-transparent')).toBe(true);
  } finally {
    header.remove();
  }
});

it('shares theme target geometry before and after both homepage and docs enhancement', () => {
  const theme = readFileSync('apps/www/src/components/override/ThemeToggle.astro', 'utf8');
  const fallback = readFileSync('apps/www/src/components/Homepage/HomeActions.astro', 'utf8');
  const client = readFileSync(
    'apps/www/src/components/Homepage/homepage-runtime-client.ts',
    'utf8'
  );
  expect(theme).toContain('style={headerIconButtonLayout()}');
  expect(fallback).toContain('style={headerIconButtonLayout()}');
  expect(fallback).toMatch(
    /snapshotStartupStyle\(\s*`\$\{initialFamily\}-button`,\s*headerButtonProps\(\s*initialFamily,\s*themeIcon \? 'icon' : 'default'\s*\)/
  );
  expect(fallback).toContain("data-pui-style={themeTokens.join(' ')}");
  expect(client).toContain('surfaceStyle: headerIconButtonLayout()');
});
