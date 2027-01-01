import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COMPILED_WC_ENTRIES,
  IR_ONLY_PROTOTYPE_ENTRIES,
} from '../../scripts/compiled-components-manifest.mjs';
import { BaseButton } from '../generated/compiled/wc/base-button';
import { BrutalistButton } from '../generated/compiled/wc/brutalist-button';
import { DuostrapButton } from '../generated/compiled/wc/duostrap-button';
import { LiquidGlassButton } from '../generated/compiled/wc/liquid-glass-button';
import { ShadcnButton } from '../generated/compiled/wc/shadcn-button';
import { initSiteControls, registerSiteControls } from './site-shadcn-controls';
import { mapSiteButtonProps } from './site-button-props';
import {
  ensurePreviewWcRegistered,
  prepareCompiledPreviewWc,
  isCompiledPreviewWc,
  usesCompiledWc,
} from './PrototypePreviewer/wc-registry';

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('compiled website controls', () => {
  it('uses independent site and preview Button registrations while keeping Select together', async () => {
    const bridgeSource = readFileSync(
      path.resolve('apps/www/src/components/site-shadcn-controls.ts'),
      'utf8'
    );
    for (const pkg of ['shadcn', 'brutalist', 'duostrap', 'liquid-glass']) {
      expect(bridgeSource).not.toContain(`@proto.ui/prototypes-${pkg}/button`);
    }
    for (const pkg of ['shadcn', 'brutalist', 'duostrap']) {
      expect(bridgeSource).toContain(`@proto.ui/prototypes-${pkg}/select`);
    }
    expect(bridgeSource).toContain('AdaptToWebComponent');
    // Site variants must remain local to the site even when the preview uses the same product.
    const pureButtonPropsSource = readFileSync(
      path.resolve('apps/www/src/components/site-button-props.ts'),
      'utf8'
    );
    expect(pureButtonPropsSource).not.toContain('@proto.ui/');

    registerSiteControls();
    const header = document.createElement('header');
    header.dataset.siteHeader = '';
    header.innerHTML = `
      <wc-site-shadcn-button data-site-button data-variant="secondary" data-size="icon" aria-label="Theme"><span class="sr-only">Theme</span></wc-site-shadcn-button>
      <wc-site-brutalist-button data-site-button data-variant="ghost" data-size="icon">Menu</wc-site-brutalist-button>
      <wc-site-duostrap-button data-site-button data-variant="ghost" data-size="sm">Action</wc-site-duostrap-button>
      <wc-site-liquid-glass-button data-site-button data-variant="ghost" data-size="xs">Glass</wc-site-liquid-glass-button>
    `;
    const shadcnStyleSpy = vi.spyOn(
      header.querySelector<HTMLElement>('wc-site-shadcn-button')!.style,
      'setProperty'
    );
    document.body.append(header);
    initSiteControls(document);
    await settle();

    const shadcnBtn = header.querySelector<HTMLElement>('wc-site-shadcn-button')! as HTMLElement & {
      variant?: string;
    };
    const brutalistBtn = header.querySelector<HTMLElement>(
      'wc-site-brutalist-button'
    )! as HTMLElement & { variant?: string };
    const duostrapBtn = header.querySelector<HTMLElement>(
      'wc-site-duostrap-button'
    )! as HTMLElement & { size?: string };
    const glassBtn = header.querySelector<HTMLElement>(
      'wc-site-liquid-glass-button'
    )! as HTMLElement & {
      material?: string;
    };

    expect(shadcnBtn).toBeInstanceOf(ShadcnButton);
    expect(brutalistBtn).toBeInstanceOf(BrutalistButton);
    expect(duostrapBtn).toBeInstanceOf(DuostrapButton);
    expect(glassBtn).toBeInstanceOf(LiquidGlassButton);
    expect(shadcnBtn.variant).toBe('secondary');
    expect(brutalistBtn.variant).toBe('surface');
    // Header recipe normalizes Bootstrap commands to the public default size;
    // its raw `sm` mapping still exists for non-header consumers.
    expect(duostrapBtn.size).toBe('default');
    expect(mapSiteButtonProps('duostrap', 'ghost', 'sm')).toEqual({
      variant: 'default',
      size: 'small',
    });
    expect(glassBtn.material).toBe('opaque');
    for (const btn of [shadcnBtn, brutalistBtn, duostrapBtn, glassBtn]) {
      expect(btn.getAttribute('role')).toBe('button');
      expect(btn.hasAttribute('data-pui-root')).toBe(false);
    }

    // Header layout override applies through inline style on compiled hosts.
    expect(shadcnStyleSpy).toHaveBeenCalledWith(
      'min-height',
      'var(--site-control-height, 2.75rem)',
      ''
    );

    // Native click on a child produces one outward CustomEvent and leaves children intact.
    let outwardClicks = 0;
    shadcnBtn.addEventListener('click', (event) => {
      if (event instanceof CustomEvent) outwardClicks += 1;
    });
    shadcnBtn
      .querySelector('span')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
    expect(outwardClicks).toBe(1);
    expect(shadcnBtn.querySelector('.sr-only')).not.toBeNull();

    for (const [id, product] of [
      ['base-button', BaseButton],
      ['shadcn-button', ShadcnButton],
      ['brutalist-button', BrutalistButton],
      ['duostrap-button', DuostrapButton],
      ['liquid-glass-button', LiquidGlassButton],
    ] as const) {
      await prepareCompiledPreviewWc(id);
      const tag = ensurePreviewWcRegistered(id);
      expect(tag).not.toBe(`wc-site-${id}`);
      const button = document.createElement(tag);
      button.textContent = 'Preview';
      document.body.append(button);
      await settle();
      expect(button, id).toBeInstanceOf(product);
      expect(button.getAttribute('role'), id).toBe('button');
      let activations = 0;
      button.addEventListener('click', (event) => {
        if (event instanceof CustomEvent) activations++;
      });
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await settle();
      expect(activations, id).toBe(1);
      expect(outwardClicks).toBe(1);
      button.remove();
    }
    expect(shadcnBtn.variant).toBe('secondary');
  });

  it('keeps the optical surface on its material provider while compiling its element root', () => {
    const surface = IR_ONLY_PROTOTYPE_ENTRIES.find(
      (entry) => entry.componentName === 'LiquidGlassSurfaceRoot'
    );
    expect(surface?.source).toBe('packages/prototypes/liquid-glass/src/surface/root.proto.ts');
    const root = { kind: 'proto', prototypeId: 'liquid-glass-surface-root' } as const;
    const scene = { material: true };
    expect(usesCompiledWc({ ...root, props: { material: 'auto' } }, scene)).toBe(false);
    expect(usesCompiledWc({ ...root, props: { material: 'opaque' } }, scene)).toBe(true);
  });

  it('Slice 3C: admits 23 staged Select bridge WCs with zero diagnostics and keeps live Select boundaries explicit', () => {
    const stagedSelectIds = [
      'base-select-group',
      'base-select-item-text',
      'base-select-label',
      'base-select-separator',
      'base-select-surface',
      'base-select-viewport',
      'shadcn-select-group',
      'shadcn-select-item-text',
      'shadcn-select-label',
      'shadcn-select-separator',
      'shadcn-select-viewport',
      'duostrap-select-group',
      'duostrap-select-item-text',
      'duostrap-select-label',
      'duostrap-select-separator',
      'duostrap-select-surface',
      'duostrap-select-viewport',
      'liquid-glass-select-group',
      'liquid-glass-select-item-text',
      'liquid-glass-select-label',
      'liquid-glass-select-separator',
      'liquid-glass-select-surface',
      'liquid-glass-select-viewport',
    ];
    for (const id of stagedSelectIds) {
      const entry = COMPILED_WC_ENTRIES.find((item) => item.id === id);
      expect(entry, id).toBeDefined();
      expect(entry!.surface).toBe('compiled-interactive-ready');
      // Select still needs a compiled Root, Trigger and Item before its parts can switch together.
      expect(isCompiledPreviewWc(id)).toBe(false);
    }
    for (const id of [
      'base-select-root',
      'base-select-trigger',
      'base-select-item',
      'base-select-content',
      'base-select-value',
      'shadcn-select-root',
      'shadcn-select-trigger',
      'brutalist-select-root',
      'duostrap-select-root',
      'liquid-glass-select-root',
    ]) {
      expect(
        COMPILED_WC_ENTRIES.some((item) => item.id === id),
        `${id} not staged yet`
      ).toBe(false);
    }
    // The 4 site-shell Buttons are live site consumers (non-staged surface).
    for (const id of [
      'shadcn-button',
      'brutalist-button',
      'duostrap-button',
      'liquid-glass-button',
    ]) {
      const entry = COMPILED_WC_ENTRIES.find((item) => item.id === id);
      expect(entry?.surface).toBe('site-native-controls');
    }
  });
});
