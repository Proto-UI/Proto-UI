import { expect, it } from 'vitest';
import { createHostSurfaceProjection } from '@proto.ui/adapter-base';
import { definePrototype } from '@proto.ui/core';
import { FOCUS_ROOT_TARGET_CAP, FOCUS_SET_FOCUSABLE_CAP } from '@proto.ui/module-focus';
import { bindElementSurfaceProjection } from '../src/props';
import { createWebComponentModules } from '../src/runtime/modules';
import {
  bindLogicalParent,
  createLogicalInstance,
  getLogicalTriggerSurfaceRoot,
  markProtoInstance,
  mergeLogicalTriggerGroup,
  unbindProtoInstance,
} from '../src/platform/instance-tree';

it.each([false, true])(
  'selects an explicit logical member without substituting its unavailable carrier (bound=%s)',
  (bound) => {
    const proto = definePrototype({
      name: 'root-member-lifetime',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup() {},
    });
    const owner = document.createElement('div');
    const member = document.createElement('x-member');
    const carrier = document.createElement('input');
    member.attachShadow({ mode: 'open' }).append(carrier);
    owner.append(member);
    document.body.append(owner);
    const ownerToken = createLogicalInstance(proto);
    const memberToken = createLogicalInstance(proto);
    markProtoInstance(owner, proto, ownerToken);
    markProtoInstance(member, proto, memberToken);
    bindLogicalParent(memberToken, ownerToken);
    mergeLogicalTriggerGroup(ownerToken, ownerToken);
    mergeLogicalTriggerGroup(memberToken, ownerToken);
    const projection = createHostSurfaceProjection<HTMLElement>(member, carrier);
    const release = bound ? bindElementSurfaceProjection(member, projection) : () => {};
    const modules = createWebComponentModules({
      el: owner,
      rootSurface: owner,
      surfaceProjection: createHostSurfaceProjection(owner),
      instanceToken: ownerToken,
      router: { rootTarget: owner, globalTarget: window },
      rawPropsSource: { get: () => ({}), subscribe: () => () => {} },
      effectsPort: { queueStyle() {}, requestFlush() {} },
      textControlTarget: null,
      imageViewTarget: null,
      getMeta: () => undefined,
      setExposes() {},
      runInCallbackScope: (fn) => fn(),
      isViewReady: () => true,
      isEntryAcquisitionReady: () => true,
      subscribeTargetReady: () => () => {},
      retryTargetReady() {},
    });
    const caps = new Map(modules.focus!({ prototypeName: proto.name }));
    const getTarget = caps.get(FOCUS_ROOT_TARGET_CAP) as () => HTMLElement | null;
    const setFocusable = caps.get(FOCUS_SET_FOCUSABLE_CAP) as (
      target: HTMLElement,
      enabled: boolean
    ) => void;
    try {
      expect(getLogicalTriggerSurfaceRoot(ownerToken)).toBe(member);
      expect(getTarget()).toBe(bound ? carrier : member);
      if (bound) {
        projection.setSurfaceTarget(null);
        carrier.remove();
        expect(member.isConnected).toBe(true);
        expect(getLogicalTriggerSurfaceRoot(ownerToken)).toBe(member);
        expect(getTarget()).toBeNull();
        setFocusable(member, true);
        expect(member.hasAttribute('tabindex')).toBe(false);
        // Re-publication resumes on the registered carrier, never on its shell.
        member.shadowRoot!.append(carrier);
        projection.setSurfaceTarget(carrier);
        expect(getTarget()).toBe(carrier);
        expect(member.hasAttribute('tabindex')).toBe(false);
      } else {
        setFocusable(member, true);
        expect(member.tabIndex).toBe(0);
        setFocusable(member, false);
      }
    } finally {
      release();
      unbindProtoInstance(memberToken, member);
      unbindProtoInstance(ownerToken, owner);
      owner.remove();
    }
  }
);
