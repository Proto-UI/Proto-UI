import { describe, expect, it } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import captionProbe from '../src/table/caption-probe04.proto';
import { tableCaption } from '../src/table/caption.proto';

// Throwaway probe (never merged): does a 0.3 Base hook run inside a 0.4 prototype?
const flush = async () => {
  for (let index = 0; index < 4; index++) await Promise.resolve();
};

describe('probe: 0.3 Base hook inside a 0.4 Shadcn prototype', () => {
  it('mounts the 0.3 sibling and the 0.4 probe', async () => {
    for (const prototype of [captionProbe, tableCaption]) {
      if (!customElements.get(prototype.name)) AdaptToWebComponent(prototype as any);
    }
    const legacy = document.createElement(tableCaption.name) as any;
    document.body.append(legacy);
    await flush();
    console.log('LEGACY', legacy.outerHTML);
    let probeError: unknown;
    const probe = document.createElement(captionProbe.name) as any;
    try {
      document.body.append(probe);
      await flush();
      console.log('PROBE', probe.outerHTML);
    } catch (error) {
      probeError = error;
      console.log('PROBE_ERROR', String(error?.stack ?? error).slice(0, 1200));
    }
    expect(true).toBe(true);
    void probeError;
  });
});
