import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import {
  notifyPortalSubtreeReadiness,
  registerPortalViewReadiness,
} from '../src/platform/portal-destination';

describe('notifyPortalSubtreeReadiness cross-realm iframe safety', () => {
  it('notifies registered cross-realm elements and shadow-root descendants without relying on host-realm instanceof Element', () => {
    const realm = runInNewContext(`
      class ForeignElement {
        constructor(tag) {
          this.tagName = tag;
          this.nodeType = 1;
          this.isConnected = true;
          this.parentNode = null;
          this.children = [];
          this.shadowRoot = null;
        }
        append(child) {
          child.parentNode = this;
          this.children.push(child);
        }
      }
      class ForeignShadowRoot {
        constructor(host) {
          this.nodeType = 11;
          this.host = host;
          this.parentNode = null;
          this.children = [];
        }
        append(child) {
          child.parentNode = this;
          this.children.push(child);
        }
      }
      const root = new ForeignElement('DIV');
      const lightChild = new ForeignElement('SECTION');
      const shadowHost = new ForeignElement('DIV');
      const shadow = new ForeignShadowRoot(shadowHost);
      const shadowChild = new ForeignElement('BUTTON');
      shadowHost.shadowRoot = shadow;
      shadow.append(shadowChild);
      root.append(lightChild);
      lightChild.append(shadowHost);
      ({ root, lightChild, shadowChild });
    `) as {
      root: HTMLElement;
      lightChild: HTMLElement;
      shadowChild: HTMLElement;
    };

    // Confirm genuine cross-realm objects (distinct from host realm's Element constructor).
    expect(realm.root instanceof Element).toBe(false);
    expect(realm.shadowChild instanceof Element).toBe(false);

    const lightSpy = vi.fn();
    const shadowSpy = vi.fn();
    const offLight = registerPortalViewReadiness(realm.lightChild, lightSpy);
    const offShadow = registerPortalViewReadiness(realm.shadowChild, shadowSpy);

    try {
      notifyPortalSubtreeReadiness(realm.root, () => true);
      expect(lightSpy).toHaveBeenCalledTimes(1);
      expect(shadowSpy).toHaveBeenCalledTimes(1);
    } finally {
      offLight();
      offShadow();
    }
  });
});
