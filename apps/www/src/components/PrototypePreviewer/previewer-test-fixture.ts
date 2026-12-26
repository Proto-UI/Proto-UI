import type { RuntimeId } from './runtimes/ids';

/** The runtime strip is a sibling of the SSR panel until Tabs adopts the panel. */
export function previewerFixture(family: string, toolbar = true) {
  const root = document.createElement('section');
  root.className = 'proto-previewer pui-runtime-box';
  root.dataset.previewControlFamily = family;
  root.innerHTML = `
    ${toolbar ? '<div class="proto-previewer__runtime-tabs" data-runtime-tabs-mount><div class="proto-previewer__runtime-fallback"><span>Web Components</span></div></div>' : ''}
    <div data-panel="preview"><div class="proto-previewer__preview"><div class="host"><div class="proto-previewer__skeleton" role="status"></div></div></div></div>`;
  return root;
}

export function currentRuntime(root: HTMLElement) {
  return (
    root as HTMLElement & { __previewer__: { getCurrentRuntime(): RuntimeId | null } }
  ).__previewer__.getCurrentRuntime();
}
