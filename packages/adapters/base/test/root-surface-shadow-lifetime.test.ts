import { expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { retainRootSurfaceLayoutRule } from '@proto.ui/module-feedback/web/host-display';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';

it('retains shared Shadow baseline leases without deleting a pre-existing sheet', () => {
  const root = document.createElement('div').attachShadow({ mode: 'open' });
  const a = retainRootSurfaceLayoutRule(root),
    b = retainRootSurfaceLayoutRule(root);
  expect(root.querySelectorAll('style')).toHaveLength(1);
  a();
  a();
  expect(root.querySelectorAll('style')).toHaveLength(1);
  b();
  expect(root.querySelectorAll('style')).toHaveLength(0);
  const caller = document.createElement('style');
  caller.setAttribute('data-pui-root-layout-rule', '');
  root.append(caller);
  const release = retainRootSurfaceLayoutRule(root);
  release();
  expect(root.firstChild).toBe(caller);
});

it('releases the split baseline at terminal retirement and reacquires it on reconnect', async () => {
  const Element = AdaptToWebComponent(
    definePrototype({
      name: 'split-layout-lease',
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
      },
      setup: () => (r) => r.slot(),
    }),
    {
      shadow: {
        mode: 'open',
        presentation: 'split',
        styleArtifact: renderProtoShadowSplitStyleArtifact([]),
      },
    }
  );
  const shell = new Element();
  const flush = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  const caller = document.createTextNode('content');
  shell.append(caller);
  document.body.append(shell);
  await flush();
  const root = shell.shadowRoot!;
  const initial = root.querySelector('[data-pui-root-layout-rule]');
  expect(initial).not.toBeNull();
  shell.remove();
  document.body.append(shell);
  await flush();
  expect(root.querySelector('[data-pui-root-layout-rule]')).toBe(initial);
  shell.remove();
  await flush();
  expect(root.querySelectorAll('style')).toHaveLength(0);
  expect(root.querySelector('[part=surface]')).toBeNull();
  document.body.append(shell);
  await flush();
  expect(root.querySelectorAll('[data-pui-root-layout-rule]')).toHaveLength(1);
  expect(root.querySelector('[data-pui-root-layout-rule]')).not.toBe(initial);
  shell.remove();
  await flush();
  expect(root.querySelectorAll('style')).toHaveLength(0);
});
