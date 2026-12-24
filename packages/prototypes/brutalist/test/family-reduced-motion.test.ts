import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import type { Prototype } from '@proto.ui/core';
import * as alertDialog from '../src/alert-dialog';
import * as collapsible from '../src/collapsible';
import * as dialog from '../src/dialog';
import * as dropdown from '../src/dropdown';
import * as hoverCard from '../src/hover-card';
import * as popover from '../src/popover';
import button from '../src/button';

const named = (family: object, name: string) =>
  Object.values(family).find(
    (value): value is Prototype<any> => (value as Prototype<any> | null)?.name === name
  )!;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: query === '(prefers-reduced-motion: reduce)',
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

// T-BRUTALIST-DEPTH-MOTION-GRAMMAR-0001-CASE-FAMILY-REDUCED
it.each([
  ['brutalist-button', {}, button],
  ['brutalist-dialog-trigger', dialog, null],
  ['brutalist-alert-dialog-trigger', alertDialog, null],
  ['brutalist-popover-trigger', popover, null],
  ['brutalist-hover-card-trigger', hoverCard, null],
  ['brutalist-dropdown-trigger', dropdown, null],
  ['brutalist-collapsible-trigger', collapsible, null],
] as const)('keeps the pointer paint of %s immediate', async (name, family, alone) => {
  const part = (alone ?? named(family, name)) as unknown as Prototype<any>;
  if (!customElements.get(name)) AdaptToWebComponent(part);
  const element = document.createElement(name);
  let host: HTMLElement = element;
  if (!alone) {
    const rootName = name.replace(/-trigger$/, '-root');
    if (!customElements.get(rootName)) AdaptToWebComponent(named(family, rootName));
    host = document.createElement(rootName);
    host.append(element);
  }
  document.body.append(host);
  for (let i = 0; i < 6; i++) await Promise.resolve();
  const tokens = (element.getAttribute('data-pui-style') ?? '').split(/\s+/);
  expect(tokens).toContain('transition-none');
  expect(tokens).not.toContain('transition-all');
});
