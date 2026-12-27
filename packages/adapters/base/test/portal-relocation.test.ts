import { expect, it } from 'vitest';
import {
  withWebPortalRelocation,
  isWebPortalRelocating,
  claimWebPortalRelocation,
} from '../src/platform/portal-relocation';
let next = 0;
it('marks only the exact connected move and its descendants, never a normal caller move', () => {
  const seen: Array<[string, boolean]> = [];
  class Probe extends HTMLElement {
    connectedCallback() {
      seen.push(['connect', isWebPortalRelocating(this)]);
    }
    disconnectedCallback() {
      seen.push(['disconnect', isWebPortalRelocating(this)]);
    }
  }
  const name = `portal-native-${++next}`;
  customElements.define(name, Probe);
  const origin = document.createElement('section'),
    target = document.createElement(name),
    child = document.createElement(name);
  target.append(child);
  origin.append(target);
  document.body.append(origin);
  seen.length = 0;
  try {
    withWebPortalRelocation([target, child], document.body, () => document.body.append(target));
    expect(seen.length).toBe(4);
    expect(seen.filter(([phase]) => phase === 'connect')).toEqual([
      ['connect', true],
      ['connect', true],
    ]);
    // Happy DOM delivers disconnect before insertion. Only the expected connected path grants continuity.
    expect(isWebPortalRelocating(target)).toBe(false);
    expect(isWebPortalRelocating(child)).toBe(false);
    seen.length = 0;
    origin.append(target);
    expect(seen.length).toBe(4);
    expect(seen.every(([, owned]) => !owned)).toBe(true);
  } finally {
    origin.remove();
    target.remove();
  }
});
it('withdraws authority after an exception, a disconnected destination or a reentrant wrong path', () => {
  const origin = document.body.appendChild(document.createElement('section')),
    target = document.createElement('div');
  origin.append(target);
  try {
    expect(() =>
      withWebPortalRelocation([target], document.body, () => {
        throw new Error('move');
      })
    ).toThrow('move');
    expect(isWebPortalRelocating(target)).toBe(false);
    const detached = document.createElement('section');
    withWebPortalRelocation([target], detached, () => {
      detached.append(target);
      expect(isWebPortalRelocating(target)).toBe(false);
    });
    origin.append(target);
    withWebPortalRelocation([target], document.body, () => {
      document.body.append(target);
      const claim = claimWebPortalRelocation(target);
      expect(claim).not.toBeNull();
      origin.append(target);
      expect(claim!()).toBe(false);
      document.body.append(target);
      expect(claim!()).toBe(false);
    });
    expect(isWebPortalRelocating(target)).toBe(false);
  } finally {
    origin.remove();
    target.remove();
  }
});
