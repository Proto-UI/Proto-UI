import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import type { Prototype } from '@proto.ui/core';
import * as alertDialog from '../src/alert-dialog';
import * as dialog from '../src/dialog';
import * as dropdown from '../src/dropdown';
import * as hoverCard from '../src/hover-card';
import * as popover from '../src/popover';
import * as tabs from '../src/tabs';
import button from '../src/button';
import toggle from '../src/toggle';
import { BRUTALIST_ACTION_MOTION_TOKENS, BRUTALIST_FLAT_MOTION_TOKENS } from '../src/style';

const named = (family: object, name: string) =>
  Object.values(family).find(
    (value): value is Prototype<any> => (value as Prototype<any> | null)?.name === name
  )!;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: query === '(prefers-reduced-motion: no-preference)',
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

// T-BRUTALIST-DEPTH-MOTION-GRAMMAR-0001-CASE-FAMILY-TIMING
it.each([
  ['brutalist-button', {}, button, BRUTALIST_ACTION_MOTION_TOKENS],
  ['brutalist-dialog-trigger', dialog, null, BRUTALIST_ACTION_MOTION_TOKENS],
  ['brutalist-alert-dialog-trigger', alertDialog, null, BRUTALIST_ACTION_MOTION_TOKENS],
  ['brutalist-popover-trigger', popover, null, BRUTALIST_ACTION_MOTION_TOKENS],
  ['brutalist-hover-card-trigger', hoverCard, null, BRUTALIST_ACTION_MOTION_TOKENS],
  ['brutalist-dropdown-trigger', dropdown, null, BRUTALIST_ACTION_MOTION_TOKENS],
  ['brutalist-toggle', {}, toggle, BRUTALIST_FLAT_MOTION_TOKENS],
  ['brutalist-tabs-trigger', tabs, null, BRUTALIST_ACTION_MOTION_TOKENS],
] as const)('times the pointer paint of %s', async (name, family, alone, motion) => {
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
  expect(tokens).toEqual(expect.arrayContaining(motion.split(' ')));
});
