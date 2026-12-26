import { WEBSITE_SHADCN_THEME_TOKENS } from './projection-theme';
import { expect, it, vi } from 'vitest';
import { initPreviewer, preloadPreviewer } from './previewer-client';
import { getCompiledPreviewWcCtor } from './wc-registry';

// Keep the cold module assertions independent of other adapter test ordering.
const imported = vi.hoisted(() => vi.fn());
vi.mock('./prototype-modules', () => {
  imported('prototypes');
  return { loadPrototype: vi.fn(), loadPrototypes: vi.fn() };
});
vi.mock('./wc-adapter', () => {
  imported('adapter');
  return {};
});
vi.mock('./preview-material-scene', () => {
  imported('scene');
  return {};
});

it('纯编译预热交付延迟构造函数，首帧不加载原型表、Adapter 或材质场景', async () => {
  const root = document.createElement('section');
  for (const token of WEBSITE_SHADCN_THEME_TOKENS) root.style.setProperty('--pui-' + token, token);
  root.innerHTML = '<div class="host"></div>';
  document.body.append(root);
  const owner = new AbortController();
  const prototypeId = 'base-input-root';
  try {
    expect(getCompiledPreviewWcCtor(prototypeId)).toBeUndefined();
    preloadPreviewer(
      root,
      owner.signal,
      Promise.resolve({ type: 'demo', root: { kind: 'proto', prototypeId } })
    );
    await vi.waitFor(() => expect(getCompiledPreviewWcCtor(prototypeId)).toBeDefined());
    expect(root.querySelector('.host')!.childNodes).toHaveLength(0);
    const mounted = vi.fn();
    root.addEventListener('previewer:mounted', mounted);
    initPreviewer({ root, prototypeId, initialRuntime: 'wc', demoProps: {}, runtimeList: ['wc'] });
    await vi.waitFor(() => expect(mounted).toHaveBeenCalledOnce());
    expect(root.querySelector('wc-base-input-root')).toBeInstanceOf(
      getCompiledPreviewWcCtor(prototypeId)!
    );
    expect(imported).not.toHaveBeenCalled();
  } finally {
    owner.abort();
    await (root as any).__previewer__?.destroy();
    root.remove();
  }
});

it('离开的页面不启动刚到达的光学示例依赖', async () => {
  const owner = new AbortController();
  preloadPreviewer(
    document.createElement('section'),
    owner.signal,
    Promise.resolve({
      type: 'demo',
      root: { kind: 'proto', prototypeId: 'liquid-glass-button', ref: 'action' },
    })
  );
  owner.abort();
  await vi.dynamicImportSettled();
  expect(imported).not.toHaveBeenCalled();
});
