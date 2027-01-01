import { describe, expect, it, vi } from 'vitest';
import { createBridge } from '../../../scripts/native-preview/bridge';

describe('the setup of a demo in a native preview', () => {
  function bridge() {
    const engine = { setProps: vi.fn(), setText: vi.fn() };
    const document = { documentElement: { lang: 'en' } };
    return { engine, ...createBridge({ texts: { count: '0' }, document, engine }) };
  }

  it('keeps callbacks in the page, and sends properties and texts to the engine', () => {
    const { context, engine, signal } = bridge();
    const { api, refs } = context as any;
    let count = 0;
    api.setProps('action', {
      disabled: false,
      onClick: () => (refs.count.textContent = `${++count}`),
    });
    expect(engine.setProps).toHaveBeenCalledWith('action', '{"disabled":false}');
    signal('action', 'click', undefined);
    signal('action', 'focus', undefined);
    signal('other', 'click', undefined);
    expect(engine.setText.mock.calls).toEqual([['count', '1']]);
    expect(refs.count.textContent).toBe('1');
  });

  it('refuses what a native preview does not have, by name', () => {
    const { api, refs, host } = bridge().context as any;
    expect(() => api.setExposes).toThrow('api.setExposes');
    expect(() => refs.count.addEventListener('click', () => {})).toThrow(
      'refs.count.addEventListener'
    );
    expect(() => (refs.count.hidden = true)).toThrow('refs.count.hidden');
    expect(() => (refs.action.textContent = 'x')).toThrow('refs.action.textContent');
    expect(() => host.querySelector('x')).toThrow('host.querySelector');
  });

  it('does not treat inherited object members as bridge members or text refs', () => {
    const { api, refs } = bridge().context as any;
    expect(() => api.toString).toThrow('api.toString');
    expect(() => (refs.toString.textContent = 'x')).toThrow('refs.toString.textContent');
  });

  it('replaces callbacks with ordinary properties and ignores nameless signals', () => {
    const { context, engine, signal } = bridge();
    const action = vi.fn();
    context.api.setProps('action', { onClick: action });
    signal('action', 'click', 2);
    expect(action.mock.calls).toEqual([[2]]);
    context.api.setProps('action', { onClick: null });
    signal('action', 'click', 3);
    expect(action).toHaveBeenCalledTimes(1);
    expect(engine.setProps).toHaveBeenCalledWith('action', '{"onClick":null}');
    expect(() => signal('action', '', undefined)).not.toThrow();
  });
});
