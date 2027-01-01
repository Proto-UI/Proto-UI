import { describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { toastRoot, toastViewport } from '../src/toast';
import { outside, toastPlace, type ToastFacts } from '../src/toast/motion';

const rest: ToastFacts = {
  open: true,
  limited: false,
  expanded: false,
  swiping: false,
  index: 0,
  offset: 0,
  swipe: 0,
  axis: 'x',
  away: 1,
  inward: -1,
  size: 80,
  moves: true,
  enters: false,
  tall: false,
};
const place = (facts: Partial<ToastFacts>, last = outside(rest)) =>
  toastPlace({ ...rest, ...facts }, last);

describe('the way of a Liquid Glass toast', () => {
  it('comes from beyond its edge as a narrow, blurred card that widens later and is a little higher at first', () => {
    expect(outside(rest)).toMatchObject({ slideY: 1, offsetY: 95, growAcross: 5, opacity: 1 });
    expect(outside({ ...rest, inward: 1 })).toMatchObject({ slideY: -1, offsetY: -95 });
    expect(outside(rest).grow).toBeLessThan(-180);
    expect(outside(rest).blur).toBeGreaterThan(5);
    const shown = place({ enters: true, tall: true });
    expect(shown).toMatchObject({ slideY: 0, offsetY: 0, grow: 0, blur: 0, sizeDelay: 0.08 });
    expect(shown.growAcross).toBe(5);
    expect(place({ enters: true })).toMatchObject({ grow: 0, growAcross: undefined, sizeDelay: 0 });
    expect(place({ index: 1 }).sizeDelay).toBe(0);
  });

  it('leaves from the place it has, so that no other card is crossed and nothing jumps', () => {
    const middle = place({ index: 1, offset: 90, expanded: true });
    expect(middle.offsetY).toBe(-90);
    // A closed card has no index and no offset any more.
    const gone = { open: false, index: -1, expanded: true };
    expect(place(gone, middle)).toMatchObject({ offsetY: -90, slideY: 0, opacity: 0 });
    expect(place(gone, place({}))).toMatchObject({
      slideY: 1,
      offsetY: 48,
      growAcross: -0.98 * 80,
      opacity: 1,
    });
  });

  it('follows a hand, goes on in its direction and gives in against it', () => {
    const held = place({ swiping: true, swipe: 70 });
    expect(held).toMatchObject({ offsetX: 70, followX: 1 });
    expect(place({ open: false, index: -1, swipe: 70 }, held)).toMatchObject({
      offsetX: 48,
      slideX: 1,
      followX: 0,
      opacity: 1,
    });
    const back = place({ swiping: true, swipe: -70 });
    expect(back.offsetX).toBeLessThan(0);
    expect(back.offsetX).toBeGreaterThan(-40);
    expect(place({ index: 1, offset: 90, expanded: true, axis: 'y', swipe: 20 })).toMatchObject({
      offsetX: 0,
      offsetY: -70,
    });
  });

  it('only fades with reduced motion', () => {
    const still = { ...rest, moves: false };
    expect(outside(still)).toMatchObject({ slideY: 0, offsetY: 0, grow: 0, blur: 0, opacity: 0 });
    expect(toastPlace({ ...still, open: false, swipe: 70 }, place({}))).toMatchObject({
      slideX: 0,
      opacity: 0,
    });
  });

  it('is painted on the card itself, from the first frame on', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('no-preference'),
      addEventListener() {},
      removeEventListener() {},
    }));
    for (const part of [toastRoot, toastViewport]) AdaptToWebComponent(part);
    const viewport = document.body.appendChild(document.createElement(toastViewport.name));
    const add = async () => {
      const card = document.createElement(toastRoot.name);
      setElementProps(card, { duration: 0 });
      viewport.prepend(card);
      await vi.waitFor(() => expect(card.style.getPropertyValue('translate')).not.toBe(''));
      return card;
    };
    const y = (card: HTMLElement) =>
      Number(/(-?[\d.]+)px\)$/.exec(card.style.getPropertyValue('translate'))?.[1] ?? 0);
    try {
      const first = await add();
      // The page has no layout here, so only the part in px is seen.
      expect(y(first)).toBeGreaterThan(40);
      await vi.waitFor(() => expect(y(first)).toBe(0), 3000);
      const second = await add();
      expect(y(second)).toBeGreaterThan(40);
      await vi.waitFor(() => expect([y(first), y(second)]).toEqual([-12, 0]), 3000);
    } finally {
      viewport.remove();
      vi.unstubAllGlobals();
    }
  });
});
