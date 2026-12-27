import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { resolveRootSurface } from '../../../compiler/src/root-surface';
import * as autocomplete from '../src/autocomplete';
import * as combobox from '../src/combobox';

const parts = [
  {
    proto: autocomplete.autocompleteGroup,
    root: autocomplete.autocompleteRoot,
    style: 'overflow-hidden',
  },
  {
    proto: autocomplete.autocompleteLabel,
    root: autocomplete.autocompleteRoot,
    style: 'text-[11px]',
  },
  {
    proto: autocomplete.autocompleteSeparator,
    root: autocomplete.autocompleteRoot,
    style: 'h-[1px]',
  },
  { proto: combobox.comboboxGroup, root: combobox.comboboxRoot, style: 'overflow-hidden' },
  { proto: combobox.comboboxLabel, root: combobox.comboboxRoot, style: 'text-[11px]' },
  { proto: combobox.comboboxSeparator, root: combobox.comboboxRoot, style: 'h-[1px]' },
] as const;
const targets = ['react', 'vue3', 'vue2', 'web-components', 'gpui', 'flutter'] as const;
const owned: HTMLElement[] = [];

async function settle() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

afterEach(() => {
  for (const node of owned) node.remove();
  owned.length = 0;
});

describe('Duostrap search extension Root Surfaces', () => {
  it('exports explicit contracts that resolve through every compiler target profile', () => {
    for (const { proto } of parts) {
      expect(proto.rootSurface).toMatchObject({
        resolution: { kind: 'host' },
        layout: { kind: 'explicit' },
      });
      for (const target of targets) {
        const resolved = resolveRootSurface(proto.rootSurface!, target);
        expect(typeof resolved, `${proto.name} on ${target}`).not.toBe('string');
        if (typeof resolved !== 'string') {
          expect(resolved.owner).toBe('root-surface');
          expect(resolved.resolution).toEqual({ kind: 'host' });
          expect(resolved.layout).toBe(target === 'gpui' || target === 'flutter' ? 'box' : 'block');
        }
      }
    }
  });

  it('keeps public factory instances embodied on the WC host and preserves caller children', async () => {
    for (const { proto, root, style } of parts) {
      const rootTag = `${root.name}-root-surface-test`;
      const partTag = `${proto.name}-root-surface-test`;
      AdaptToWebComponent(root, { registerAs: rootTag });
      AdaptToWebComponent(proto, { registerAs: partTag });
      const rootHost = document.createElement(rootTag) as HTMLElement;
      const host = document.createElement(partTag) as HTMLElement;
      const child = document.createElement('span');
      child.textContent = proto.name;
      const preservesChildren = !proto.name.endsWith('-separator');
      if (preservesChildren) host.append(child);
      rootHost.append(host);
      document.body.append(rootHost);
      owned.push(rootHost);
      await settle();

      expect(host.getAttribute('data-pui-style')).toContain(style);
      if (preservesChildren) {
        expect(host.firstChild).toBe(child);
        expect(host.querySelector('span')).toBe(child);
      } else {
        expect(host.childNodes).toHaveLength(0);
      }
    }
  });
});
