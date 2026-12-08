import {
  createA11ySemanticObjectRef,
  validateInstanceAssociations,
  type ControlLabelRef,
  type InstanceAssociations,
} from '@proto.ui/core';
import { createWebA11yProjector } from '@proto.ui/module-a11y';
import {
  bindControlLabel,
  createWebControlLabelHost,
  type ControlLabelBinding,
} from '@proto.ui/module-control-label';
export { createControlLabelRef, type InstanceAssociations } from '@proto.ui/core';

import type { TriggerRoute } from './traits.ts';

type Activate = (current: () => boolean, source: 'pointer' | 'accessibility') => void;

/** 把当前视图和已提交的关联输入接入同一 realm 的配对域。 */
export function createLabelParticipant() {
  let ref: ControlLabelRef | null = null;
  let connect: ((ref: ControlLabelRef) => () => void) | undefined;
  let release: (() => void) | undefined;
  let epoch = 0;
  const owner = {};
  const semanticRef = createA11ySemanticObjectRef();
  function replace() {
    const previous = release;
    release = undefined;
    previous?.();
    if (ref && connect) release = connect(ref);
  }
  return {
    update(input?: InstanceAssociations) {
      const next = validateInstanceAssociations(input).controlLabel ?? null;
      if (ref === next) return;
      ref = next;
      replace();
    },
    attach(
      member: HTMLElement,
      signal: AbortSignal,
      options: { naming: boolean; activation: boolean },
      activate?: Activate,
      route?: TriggerRoute
    ) {
      const kind = activate ? 'target' : 'label';
      function bind(root: HTMLElement, ref: ControlLabelRef) {
        let binding: ControlLabelBinding | undefined;
        const host = createWebControlLabelHost(() => root).attach({
          kind,
          activation: options.activation,
          onActivate: (source) => binding?.requestActivation(source),
          onViewChange: () => binding?.refresh(),
        });
        const project = createWebA11yProjector(root);
        const subject = { objectRef: semanticRef, states: {}, actions: {}, relations: {} };
        project(subject);
        try {
          binding = bindControlLabel({
            owner,
            ref,
            kind,
            semanticRef,
            view: host.view,
            options: () => options,
            activate: (current, source) => {
              if (current()) activate?.(current, source);
            },
            name(label, view) {
              if (project.hasAuthoredName?.()) return null;
              const lease = project.acquireControlLabelSource?.(label, view);
              if (!lease) return null;
              try {
                project({ ...subject, relations: { labelledBy: [lease.objectRef] } });
              } catch (error) {
                lease.dispose();
                throw error;
              }
              return {
                isActive: () => lease.isActive() && !project.hasAuthoredName?.(),
                dispose() {
                  try {
                    project(subject);
                  } finally {
                    lease.dispose();
                  }
                },
              };
            },
            diagnostic(code) {
              if (code) root.setAttribute('data-pui-control-label-diagnostic', code);
              else root.removeAttribute('data-pui-control-label-diagnostic');
            },
          });
        } catch (error) {
          host.dispose();
          project.dispose?.();
          throw error;
        }
        return () => {
          root.removeAttribute('data-pui-control-label-diagnostic');
          try {
            binding?.dispose();
          } finally {
            host.dispose();
            project.dispose?.();
          }
        };
      }
      const current = ++epoch;
      connect = undefined;
      replace();
      if (signal.aborted) return;
      let surface: HTMLElement | null = null;
      const refresh = () => {
        if (current !== epoch) return;
        const next = signal.aborted ? null : route ? route.surface : member;
        if (next === surface) return;
        surface = next;
        connect = next ? (ref) => bind(next, ref) : undefined;
        replace();
      };
      signal.addEventListener('abort', refresh, { once: true });
      if (route) route.subscribe(refresh, signal);
      else refresh();
    },
  };
}
