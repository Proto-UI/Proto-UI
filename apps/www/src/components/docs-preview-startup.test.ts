import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deferUntilFirstPreviewPaint, enhanceDocumentation } from './docs-preview-startup';

let frame: HTMLIFrameElement;
let doc: Document;
let preview: HTMLElement;

beforeEach(() => {
  frame = document.createElement('iframe');
  document.body.append(frame);
  doc = frame.contentDocument!;
  doc.body.innerHTML =
    '<section class="proto-previewer" data-lazy="auto"><div class="proto-previewer__skeleton"></div></section>';
  preview = doc.body.firstElementChild as HTMLElement;
});

afterEach(() => {
  doc.dispatchEvent(new Event('astro:before-swap'));
  frame.remove();
  vi.restoreAllMocks();
});

it('首例真正挂载并绘制前不会启动任何次要模块', async () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(doc.defaultView!, 'requestAnimationFrame').mockImplementation((fn) => frames.push(fn));
  const init = vi.fn();
  const load = vi.fn(async () => init);
  enhanceDocumentation(doc, load);
  enhanceDocumentation(doc, load);
  preview.dispatchEvent(new CustomEvent('previewer:mounted'));
  frames.shift()!(0);
  expect(load).not.toHaveBeenCalled();
  frames.shift()!(16);
  await vi.waitFor(() => expect(init).toHaveBeenCalledTimes(2));
  expect(load).toHaveBeenCalledTimes(2);
});

it.each(['pointerdown', 'keydown', 'focusin'])(
  '用户操作 %s 直接放行且不重复初始化',
  async (event) => {
    const init = vi.fn();
    enhanceDocumentation(doc, async () => init);
    doc.dispatchEvent(new Event(event));
    preview.dispatchEvent(new CustomEvent('previewer:mounted'));
    await vi.waitFor(() => expect(init).toHaveBeenCalledOnce());
  }
);

it('多个入口只升级一次共享控件，首次交互在事件到达目标前放行', () => {
  const upgrade = vi.fn();
  expect(deferUntilFirstPreviewPaint(doc, upgrade)).toBe(true);
  expect(deferUntilFirstPreviewPaint(doc, upgrade)).toBe(true);
  const calls: number[] = [];
  preview.addEventListener('pointerdown', () => calls.push(upgrade.mock.calls.length));
  expect(upgrade).not.toHaveBeenCalled();
  preview.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(calls).toEqual([1]);
  expect(deferUntilFirstPreviewPaint(doc, upgrade)).toBe(false);
});

it('首例加载失败也能恢复代码增强', async () => {
  const timer = vi.spyOn(doc.defaultView!, 'setTimeout');
  const init = vi.fn();
  enhanceDocumentation(doc, async () => init);
  const [release, delay] = timer.mock.calls[0]!;
  expect(delay).toBeGreaterThan(0);
  release();
  await vi.waitFor(() => expect(init).toHaveBeenCalledOnce());
});

it('换页取消等待和旧页面尚未完成的模块导入', async () => {
  const init = vi.fn();
  let deliver!: (fn: () => void) => void;
  const load = vi.fn(() => new Promise<() => void>((resolve) => (deliver = resolve)));
  enhanceDocumentation(doc, load);
  doc.dispatchEvent(new Event('astro:before-swap'));
  await Promise.resolve();
  expect(load).not.toHaveBeenCalled();
  preview.remove();
  doc.dispatchEvent(new Event('astro:page-load'));
  expect(load).toHaveBeenCalledOnce();
  doc.dispatchEvent(new Event('astro:before-swap'));
  deliver(init);
  await Promise.resolve();
  expect(init).not.toHaveBeenCalled();
});

it('显式懒加载的首例不阻塞其余页面', async () => {
  preview.dataset.lazy = 'true';
  const init = vi.fn();
  const load = vi.fn(async () => init);
  enhanceDocumentation(doc, load);
  expect(load).toHaveBeenCalledOnce();
  await Promise.resolve();
  expect(init).toHaveBeenCalledWith(doc);
});
