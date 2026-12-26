import type { RuntimeAPI } from './ids';
import { findPreviewMaterialProvider } from '../preview-material-provider';
import { createWcDemoCallbacks } from '../renderers/wc';
import { revokeFailedDemoRender, runCleanupSteps } from '../renderers/shared';
import {
  applyCompiledPreviewWcProps,
  clearCompiledPreviewWcSurface,
  prepareCompiledPreviewWc,
  ensurePreviewWcRegistered,
  getPreviewAdapterWcName,
  usesCompiledWc,
} from '../wc-registry';
import { claimHostMount, releaseHostMount } from './host-mount';

export const runtime: RuntimeAPI = {
  id: 'wc',
  label: 'Web Components',

  async mount(host, prototype, options) {
    const lease = claimHostMount(host);
    try {
      const id = prototype.name;
      const compiled = usesCompiledWc(
        { kind: 'proto', prototypeId: id },
        { material: !!findPreviewMaterialProvider(host) }
      );
      const adapter = compiled ? undefined : await import('../wc-adapter');
      if (compiled) await prepareCompiledPreviewWc(id);
      if (!lease.isCurrent()) return;
      const tag = compiled
        ? ensurePreviewWcRegistered(id)
        : adapter!.ensurePreviewAdapterRegistered(getPreviewAdapterWcName(id), prototype);
      const el = host.ownerDocument.createElement(tag);
      const callbacks = createWcDemoCallbacks(lease.isCurrent);
      if (
        !lease.commit(() =>
          runCleanupSteps([
            () => callbacks.dispose(),
            () => clearCompiledPreviewWcSurface(el),
            () => el.remove(),
          ])
        )
      )
        return;
      const props = { ...options?.props };
      callbacks.patch(el, props);
      if (!lease.isCurrent()) return;
      if (compiled) {
        const { surfaceClassName, surfaceStyle, instanceAssociations } = props;
        applyCompiledPreviewWcProps(
          el,
          id,
          props,
          { surfaceClassName, surfaceStyle },
          instanceAssociations
        );
      } else {
        adapter!.setElementProps(el, props);
      }
      if (lease.isCurrent()) host.appendChild(el);
    } catch (error) {
      revokeFailedDemoRender(lease, error);
    }
  },
  unmount(host) {
    releaseHostMount(host);
  },
};
