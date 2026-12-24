import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMPILED_WC_ENTRIES } from '../../scripts/compiled-components-manifest.mjs';
import { BrutalistButton } from '../generated/compiled/wc/brutalist-button';
import { DuostrapButton } from '../generated/compiled/wc/duostrap-button';
import { LiquidGlassButton } from '../generated/compiled/wc/liquid-glass-button';
import { ShadcnButton } from '../generated/compiled/wc/shadcn-button';
import { initSiteControls, registerSiteControls } from './site-shadcn-controls';
import { mapSiteButtonProps } from './site-button-props';
import { isCompiledPreviewWc } from './PrototypePreviewer/wc-registry';

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('apps/www compiler dogfood Slice 3C', () => {
  it('Slice 3C: cuts over site-shell Buttons to 4 compiled WCs without touching previewer tags or Select adapter bridge', async () => {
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
    // Select stays out of the compiled previewer registry and site-shell buttons
    // use isolated wc-site-* tags so wc-<family>-button stays owned by previewer.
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
    document.body.append(header);
    const shadcnStyleSpy = vi.spyOn(
      header.querySelector<HTMLElement>('wc-site-shadcn-button')!.style,
      'setProperty'
    );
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

    // Previewer registry does not switch Button prototypes to compiled WCs.
    for (const id of [
      'shadcn-button',
      'brutalist-button',
      'duostrap-button',
      'liquid-glass-button',
      'base-button',
    ]) {
      expect(isCompiledPreviewWc(id), `${id} stays staged for previewer`).toBe(false);
    }
  });

  it('Slice 3C: liquid-glass-surface remains IR-guarded on slot-root material presentation', () => {
    const script = `
      import path from 'node:path';
      import { analyzeProtoProgram, createProtoProgram } from './packages/compiler/src/frontend.ts';
      import { produceComponentIR } from './packages/compiler/src/producer.ts';
      const fileName = path.resolve('packages/prototypes/liquid-glass/src/surface/root.proto.ts');
      const program = createProtoProgram({ rootNames: [fileName], currentDirectory: process.cwd() });
      analyzeProtoProgram(program);
      const ir = produceComponentIR(program, {
        fileName,
        exportName: 'default',
        publicName: 'LiquidGlassSurfaceRoot',
      });
      console.log(JSON.stringify({
        status: ir.status,
        diagnostics: ir.diagnostics.map((d) => ({ code: d.code, message: d.message })),
      }));
    `;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: path.resolve('.'),
      encoding: 'utf8',
    });
    const result = JSON.parse(out.trim()) as {
      status: string;
      diagnostics: Array<{ code?: string; message?: string }>;
    };
    expect(result.status).toBe('unavailable');
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === 'ir-shape' &&
          (d.message ?? '').includes('Presentation capability requires element root.')
      )
    ).toBe(true);
  }, 30_000);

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
      // Staged bridge WCs are not wired into the previewer registry; live Select
      // stays on the adapter until cross-component shared Context lands.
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
