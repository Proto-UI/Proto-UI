import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountNativeFrame } from './native-frame';
import type { NativeComponent } from './native-targets';

describe('native preview document ownership', () => {
  let owner: AbortController;
  beforeEach(() => {
    // Keep the iframe's own Window without navigating to a development server.
    vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(function (
      this: HTMLIFrameElement,
      url: string
    ) {
      this.srcdoc = '<!doctype html>';
      this.setAttribute('src', url);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    owner.abort();
    delete document.documentElement.dataset.glassQuality;
    delete document.documentElement.dataset.glassAdaptive;
    document.body.replaceChildren();
  });

  function mount(component: NativeComponent) {
    owner = new AbortController();
    const host = document.createElement('div');
    document.body.append(host);
    const ready = mountNativeFrame(host, 'flutter', 'Flutter', component, owner.signal);
    const frame = host.querySelector('iframe')!;
    const source = frame.contentWindow!;
    // Happy DOM assigns srcdoc an opaque origin. Capture the outbound
    // settings here and exercise real same-origin delivery in verify.mjs.
    const settings = vi.spyOn(source, 'postMessage').mockImplementation(() => {});
    const send = (event: string, extra = {}, origin = location.origin) =>
      window.dispatchEvent(
        new MessageEvent('message', {
          origin,
          source,
          data: { type: 'proto-ui:native-preview', target: 'flutter', component, event, ...extra },
        })
      );
    return { host, frame, ready, send, settings };
  }

  it('applies precision on first paint and resets live without replacing the native document', async () => {
    const root = document.documentElement.dataset;
    root.glassQuality = 'balanced';
    root.glassAdaptive = 'on';
    const { frame, settings, send, ready } = mount('toggle');
    const initial = frame.src;
    const params = new URL(initial).searchParams;
    expect(params.get('quality')).toBe('balanced');
    expect(params.get('adaptive')).toBe('on');
    send('ready');
    await ready;
    expect(settings).toHaveBeenLastCalledWith(
      {
        type: 'proto-ui:native-settings',
        glass: 'full',
        quality: 'balanced',
        adaptive: 'on',
      },
      location.origin
    );
    delete root.glassQuality;
    delete root.glassAdaptive;
    await vi.waitFor(() =>
      expect(settings).toHaveBeenLastCalledWith(
        { type: 'proto-ui:native-settings', glass: 'full' },
        location.origin
      )
    );
    expect(frame.src).toBe(initial);
  });

  it('counts only activations by the current component after its first frame', async () => {
    const { host, frame, send, ready, settings } = mount('button');
    expect(new URL(frame.src).searchParams.get('component')).toBe('button');
    send('ready', { component: 'toggle' });
    send('ready', { target: 'gpui' });
    send('ready', {}, 'https://example.invalid');
    send('activate');
    expect(frame.dataset.ready).toBeUndefined();
    send('ready', { pressed: false });
    await ready;
    expect(settings).toHaveBeenCalledWith(
      { type: 'proto-ui:native-settings', glass: 'full' },
      location.origin
    );
    const count = host.querySelector('output')!;
    expect(count.textContent).toContain('0');
    send('activate', { component: 'toggle' });
    send('activate');
    send('change', { pressed: true });
    expect(count.textContent).toContain('1');
    expect(frame.dataset.pressed).toBeUndefined();
    owner.abort();
    send('activate');
    expect(count.textContent).toContain('1');
    expect(host.childElementCount).toBe(0);
  });

  it('keeps persistent selection exclusive to Toggle and cancels unfinished documents', async () => {
    const { host, frame, send, ready } = mount('toggle');
    send('ready', { pressed: false });
    await ready;
    send('change', { pressed: true });
    expect(frame.dataset.pressed).toBe('true');
    expect(host.querySelector('output')).toBeNull();
    owner.abort();
    const pending = mount('button');
    owner.abort();
    await expect(pending.ready).rejects.toBe(owner.signal.reason);
    expect(pending.host.childElementCount).toBe(0);
  });
});
