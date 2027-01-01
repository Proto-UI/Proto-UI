import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountNativeFrame } from './native-frame';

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
    document.body.replaceChildren();
  });

  function mount(demo: string) {
    owner = new AbortController();
    const host = document.createElement('div');
    document.body.append(host);
    const ready = mountNativeFrame(host, 'flutter', 'Flutter', demo, owner.signal);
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
          data: { type: 'proto-ui:native-preview', target: 'flutter', demo, event, ...extra },
        })
      );
    return { host, frame, ready, send, settings };
  }

  it('shows the engine after the first frame of its own demo and forwards the glass setting', async () => {
    const { host, frame, send, ready, settings } = mount('demo-one');
    expect(new URL(frame.src).searchParams.get('demo')).toBe('demo-one');
    send('ready', { demo: 'demo-two' });
    send('ready', { target: 'gpui' });
    send('ready', {}, 'https://example.invalid');
    expect(frame.dataset.ready).toBeUndefined();
    send('ready');
    await ready;
    expect(frame.dataset.ready).toBe('');
    expect(settings).toHaveBeenCalledWith(
      { type: 'proto-ui:native-settings', glass: 'full' },
      location.origin
    );
    owner.abort();
    expect(host.childElementCount).toBe(0);
  });

  it('gives the reason of an engine that fails and cancels an unfinished document', async () => {
    const failed = mount('demo-one');
    failed.send('error', { message: 'no graphics' });
    await expect(failed.ready).rejects.toThrow('no graphics');
    expect(failed.host.textContent).toBe('no graphics');
    owner.abort();
    const pending = mount('demo-two');
    owner.abort();
    await expect(pending.ready).rejects.toBe(owner.signal.reason);
    expect(pending.host.childElementCount).toBe(0);
  });

  it('does not mount an already-cancelled preview', async () => {
    owner = new AbortController();
    owner.abort();
    const host = document.createElement('div');
    host.textContent = 'existing demo';
    await expect(mountNativeFrame(host, 'flutter', 'Flutter', 'gone', owner.signal)).rejects.toBe(
      owner.signal.reason
    );
    expect(host.textContent).toBe('existing demo');
    expect(host.querySelector('iframe')).toBeNull();
  });

  it('releases the engine after timeout and cannot be revived by a late first frame', async () => {
    vi.useFakeTimers();
    try {
      const { host, frame, send, ready } = mount('demo-one');
      const failed = expect(ready).rejects.toThrow('Flutter did not render its first frame');
      await vi.advanceTimersByTimeAsync(60_000);
      await failed;
      expect(host.textContent).toBe('Flutter did not render its first frame');
      expect(host.querySelector('iframe')).toBeNull();
      send('ready');
      expect(frame.dataset.ready).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases the failed document even after ready and ignores repeated ready', async () => {
    const { host, frame, send, ready, settings } = mount('demo-one');
    send('ready');
    await ready;
    settings.mockClear();
    send('ready');
    expect(settings).not.toHaveBeenCalled();
    send('error', { message: 'graphics lost' });
    expect(host.textContent).toBe('graphics lost');
    expect(host.querySelector('iframe')).toBeNull();
    send('ready');
    expect(frame.isConnected).toBe(false);
    expect(settings).not.toHaveBeenCalled();
  });
});
