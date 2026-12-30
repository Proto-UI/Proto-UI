// @vitest-environment node
import { expect, it } from 'vitest';
import { measurePosition } from '../src/web/anchored-position';
import type { LayoutFrame } from '../src/web/view-geometry';

const fakeStyle = () => {
  const variables: Record<string, string> = {};
  return {
    position: '',
    left: '',
    top: '',
    variables,
    getPropertyValue: (name: string) => variables[name] ?? '',
    setProperty: (name: string, value: string) => void (variables[name] = value),
  };
};

// Migrated from #2320: geometry must use the owning document's DOM realm.
it('positions against a foreign offset parent and tolerates a viewless document', () => {
  class ForeignHTMLElement {
    scrollLeft = 10;
    scrollTop = 20;
    clientLeft = 2;
    clientTop = 3;
    getBoundingClientRect() {
      return { left: 100, top: 80, right: 500, bottom: 480, width: 400, height: 400 };
    }
  }
  const doc = {
    body: new ForeignHTMLElement(),
    documentElement: { clientWidth: 800, clientHeight: 600 },
    defaultView: {
      HTMLElement: ForeignHTMLElement,
      scrollX: 999,
      scrollY: 999,
      getComputedStyle: () => ({ position: 'relative' }),
    },
  };
  const root = {
    ownerDocument: doc,
    offsetParent: new ForeignHTMLElement(),
    style: fakeStyle(),
    offsetWidth: 50,
    offsetHeight: 20,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 50, height: 20 }),
  };
  const frame = {
    root,
    bounds: { left: 0, top: 0, width: 50, height: 20 },
    measurable: true,
    generation: 1,
    revision: 1,
  };
  const options = {
    x: 200,
    y: 170,
    placement: 'bottom',
    align: 'start',
    sideOffset: 4,
    avoidCollisions: false,
    strategy: 'absolute',
  } as const;
  const result = measurePosition(frame as unknown as LayoutFrame, undefined, options);
  expect(result).toMatchObject({ x: 108, y: 111, anchored: true });
  expect(root.style).toMatchObject({ position: 'absolute', left: '108px', top: '111px' });
  expect(root.style.variables).toEqual({
    '--proto-ui-anchor-width': '0px',
    '--proto-ui-anchor-height': '0px',
    '--proto-ui-available-width': '800px',
    '--proto-ui-available-height': '426px',
    '--proto-ui-transform-origin': '0px 0%',
  });

  const viewlessRoot = {
    ownerDocument: { ...doc, defaultView: null },
    offsetParent: null,
    style: fakeStyle(),
    offsetWidth: 50,
    offsetHeight: 20,
    getBoundingClientRect: root.getBoundingClientRect,
  };
  const viewless = measurePosition(
    { ...frame, root: viewlessRoot } as unknown as LayoutFrame,
    undefined,
    options
  );
  expect(viewless).toMatchObject({ x: 200, y: 174, anchored: true });
});
