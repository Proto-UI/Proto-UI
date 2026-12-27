import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { OVERLAY_TARGET_HOST_CAP } from '@proto.ui/module-overlay';
import { createReactModules } from '../src/runtime/modules';
import {
  createLogicalInstance,
  markProtoInstance,
  unbindProtoInstance,
} from '../src/platform/instance-tree';

afterEach(() => document.body.replaceChildren());

type OverlayTargetHost = {
  root(): HTMLElement | null;
  resolve(candidate: unknown): object | null;
};

describe('React overlay target host', () => {
  it('keeps same-document HTMLElement identity outside Root and across moves', () => {
    const prototype = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'react-overlay-target-host',
      setup() {},
    });
    const instanceToken = createLogicalInstance(prototype);
    const root = document.createElement('div');
    document.body.append(root);
    markProtoInstance(root, prototype, instanceToken);
    const modules = createReactModules({
      el: root,
      instanceToken,
      router: { rootTarget: new EventTarget(), globalTarget: window },
      emit() {},
      rawPropsSource: {
        debugName: 'overlay-target-test',
        get: () => ({}),
        subscribe: () => () => {},
      },
      effectsPort: { queueStyle() {}, requestFlush() {}, flushNow() {} },
      getMeta: () => undefined,
      setExposes() {},
      setTextControlDefaultValue() {},
      runInCallbackScope: (fn: () => void) => fn(),
      isViewReady: () => true,
      isEntryAcquisitionReady: () => true,
      getCurrentElement: () => root,
      subscribeTargetReady: () => () => {},
      retryTargetReady() {},
    });
    const host = new Map(modules.overlay({ prototypeName: prototype.name })).get(
      OVERLAY_TARGET_HOST_CAP
    ) as OverlayTargetHost;
    try {
      expect(host.root()).toBe(root);
      const inside = document.createElement('span');
      const text = document.createTextNode('text');
      root.append(inside);
      expect(host.resolve(inside)).toBe(inside);

      const tags = ['div', 'span', 'button'] as const;
      const container = document.createElement('section');
      document.body.append(container);
      for (const tag of tags) {
        const outside = document.createElement(tag);
        document.body.append(outside);
        expect(host.resolve(outside)).toBe(outside);
        expect(host.resolve(outside)).toBe(outside);
        container.append(outside);
        expect(host.resolve(outside)).toBe(outside);
      }

      const spoofer = {
        nodeType: 1,
        namespaceURI: 'http://www.w3.org/1999/xhtml',
        ownerDocument: document,
      };
      for (const candidate of [text, spoofer, null, undefined]) {
        expect(host.resolve(candidate)).toBeNull();
      }

      const frame = document.createElement('iframe');
      document.body.append(frame);
      const foreignDocument = frame.contentDocument!;
      for (const tag of tags) {
        const foreign = foreignDocument.createElement(tag);
        foreignDocument.body.append(foreign);
        expect(host.resolve(foreign)).toBeNull();
      }
    } finally {
      unbindProtoInstance(instanceToken, root);
    }
  });
});
