import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initSiteControls, registerSiteControls } from '../site-shadcn-controls';

const source = readFileSync('apps/www/src/components/override/ThemeToggle.astro', 'utf8');
const inlineScript = source.match(/<script is:inline>([\s\S]*?)<\/script>/)?.[1];
if (!inlineScript) throw new Error('ThemeToggle must retain its inline theme initialization');

type Theme = 'light' | 'dark';
type ThemeApi = { get(): Theme; toggle(): void };
type ThemeWindow = Window & typeof globalThis & { StarlightTheme: ThemeApi };

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('documentation theme activation', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.documentElement.dataset.theme = 'light';
    registerSiteControls();
  });

  it.each(['shadcn', 'brutalist', 'duostrap'])(
    'commits exactly once when a %s theme icon is the native click target',
    async (family) => {
      const button = document.createElement(`wc-site-${family}-button`);
      button.dataset.siteButton = '1';
      button.dataset.themeToggle = '';
      button.dataset.variant = family === 'brutalist' ? 'surface' : 'ghost';
      button.dataset.size = 'icon';
      document.body.innerHTML = `<template id="starlight-theme-icons">
        <svg class="light"><path d="M0 0h10v10z"></path></svg>
        <svg class="dark"><path d="M0 0h10v10z"></path></svg>
      </template>`;
      document.body.append(button);
      const toggle = vi.fn(() => {
        const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
        document.documentElement.dataset.theme = theme;
        document.dispatchEvent(new CustomEvent('starlight-theme:change', { detail: { theme } }));
      });
      (window as ThemeWindow).StarlightTheme = {
        get: () => document.documentElement.dataset.theme as Theme,
        toggle,
      };
      window.eval(inlineScript);
      initSiteControls(document);
      await settle();

      button.querySelector('path')!.dispatchEvent(new CustomEvent('click', { bubbles: true }));
      await settle();
      expect(toggle).not.toHaveBeenCalled();

      // Native descendant clicks must remain one activation even when rendering
      // replaces the icon. This reproduces the real CI double-toggle failure.
      let targetRemainedOwned = false;
      button.addEventListener('click', (event) => {
        if (event instanceof MouseEvent)
          targetRemainedOwned = button.contains(event.target as Node);
      });
      for (const expected of ['dark', 'light']) {
        const path = button.querySelector('path')!;
        const calls = toggle.mock.calls.length;
        path.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
        expect(targetRemainedOwned).toBe(true);
        await settle();
        expect(toggle).toHaveBeenCalledTimes(calls + 1);
        expect(document.documentElement.dataset.theme).toBe(expected);
        expect(button.querySelector('.sr-only')?.textContent).toBe(
          expected === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
        );
      }

      const calls = toggle.mock.calls.length;
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await settle();
      expect(toggle).toHaveBeenCalledTimes(calls + 1);
      expect(document.documentElement.dataset.theme).toBe('dark');
    }
  );

  it('binds multiple theme toggles once each and updates every toggle on theme change', async () => {
    document.body.innerHTML = `<template id="starlight-theme-icons">
      <svg class="light"><path d="M0 0h10v10z"></path></svg>
      <svg class="dark"><path d="M0 0h10v10z"></path></svg>
    </template>`;
    const first = document.createElement('wc-site-shadcn-button');
    first.dataset.siteButton = '1';
    first.dataset.themeToggle = '';
    first.dataset.variant = 'ghost';
    first.dataset.size = 'icon';
    const second = document.createElement('wc-site-shadcn-button');
    second.dataset.siteButton = '1';
    second.dataset.themeToggle = '';
    second.dataset.variant = 'ghost';
    second.dataset.size = 'icon';
    document.body.append(first, second);

    const toggle = vi.fn(() => {
      const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = theme;
      document.dispatchEvent(new CustomEvent('starlight-theme:change', { detail: { theme } }));
    });
    (window as ThemeWindow).StarlightTheme = {
      get: () => document.documentElement.dataset.theme as Theme,
      toggle,
    };

    // Simulate two <ThemeToggle /> inline scripts executing on the same page.
    window.eval(inlineScript);
    window.eval(inlineScript);
    initSiteControls(document);
    await settle();

    expect(first.querySelector('svg.light')).not.toBeNull();
    expect(second.querySelector('svg.light')).not.toBeNull();

    // Clicking first toggle must fire toggle() exactly once (not double-bound).
    first.dispatchEvent(new CustomEvent('click', { bubbles: true }));
    await settle();
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(first.getAttribute('aria-pressed')).toBe('true');
    expect(second.getAttribute('aria-pressed')).toBe('true');

    // Clicking second toggle must also work and toggle once.
    second.dispatchEvent(new CustomEvent('click', { bubbles: true }));
    await settle();
    expect(toggle).toHaveBeenCalledTimes(2);
    expect(first.getAttribute('aria-pressed')).toBe('false');
    expect(second.getAttribute('aria-pressed')).toBe('false');
  });

  it('cleans up document theme listeners on astro:before-swap and re-initializes on astro:page-load', async () => {
    document.body.innerHTML = `<template id="starlight-theme-icons">
      <svg class="light"><path d="M0 0h10v10z"></path></svg>
      <svg class="dark"><path d="M0 0h10v10z"></path></svg>
    </template>`;
    const oldButton = document.createElement('wc-site-shadcn-button');
    oldButton.dataset.siteButton = '1';
    oldButton.dataset.themeToggle = '';
    document.body.append(oldButton);
    (window as ThemeWindow).StarlightTheme = {
      get: () => document.documentElement.dataset.theme as Theme,
      toggle: vi.fn(),
    };

    window.eval(inlineScript);
    await settle();
    expect(oldButton.getAttribute('aria-pressed')).toBe('false');

    // Simulate View Transition swap to a page without a theme toggle.
    document.dispatchEvent(new Event('astro:before-swap'));
    oldButton.dispatchEvent(new CustomEvent('click', { bubbles: true }));
    expect((window as ThemeWindow).StarlightTheme.toggle).not.toHaveBeenCalled();
    oldButton.remove();

    const replaceSpy = vi.spyOn(oldButton, 'replaceChildren');
    document.documentElement.dataset.theme = 'dark';
    document.dispatchEvent(
      new CustomEvent('starlight-theme:change', { detail: { theme: 'dark' } })
    );
    document.dispatchEvent(new CustomEvent('starlight-theme:hydrate'));
    await settle();
    expect(replaceSpy).not.toHaveBeenCalled();

    // Now swap back to a page with a fresh theme toggle and fire astro:page-load.
    const nextButton = document.createElement('wc-site-shadcn-button');
    nextButton.dataset.siteButton = '1';
    nextButton.dataset.themeToggle = '';
    document.body.append(nextButton);
    document.dispatchEvent(new Event('astro:page-load'));
    await settle();

    expect(nextButton.getAttribute('aria-pressed')).toBe('true');
    expect(nextButton.querySelector('svg.dark')).not.toBeNull();
    nextButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect((window as ThemeWindow).StarlightTheme.toggle).toHaveBeenCalledTimes(1);
  });
});
