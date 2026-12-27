import { expect, it } from 'vitest';
import { definePrototype, asAccessible } from '@proto.ui/core/authoring';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';

it('a declared custom carrier retains attribute callbacks and sole capability ownership', async () => {
  const changes: Array<string | null> = [];
  class Carrier extends HTMLElement {
    static observedAttributes = ['aria-busy'];
    attributeChangedCallback(_name: string, _previous: string | null, next: string | null) {
      changes.push(next);
    }
  }
  customElements.define('root-carrier-observer', Carrier);
  const prototype = definePrototype({
    name: 'custom-root-observer',
    rootSurface: {
      resolution: { kind: 'declared', tag: 'root-carrier-observer' },
      layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
    },
    setup(def) {
      const props = def.props.define({ busy: { type: 'boolean', default: false } });
      asAccessible().state('busy', props.busy);
      return (r) => r.slot();
    },
  });
  const Element = AdaptToWebComponent(prototype);
  const shell = new Element();
  const caller = document.createTextNode('Caller');
  shell.append(caller);
  document.body.append(shell);
  const flush = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  try {
    await flush();
    const carrier = shell.querySelector('root-carrier-observer');
    expect(carrier).toBeInstanceOf(Carrier);
    expect(carrier?.getAttribute('aria-busy')).toBe('false');
    expect(carrier?.contains(caller)).toBe(true);
    expect(shell.hasAttribute('aria-busy')).toBe(false);
    setElementProps(shell, { busy: true });
    await flush();
    expect(shell.querySelector('root-carrier-observer')).toBe(carrier);
    expect(carrier?.getAttribute('aria-busy')).toBe('true');
    expect(changes.filter((value) => value !== null)).toEqual(['false', 'true']);
    expect(shell.querySelectorAll('[aria-busy]')).toHaveLength(1);
  } finally {
    shell.remove();
  }
});
