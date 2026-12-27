import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Runtime chrome may style its own tabs list, but a mounted demo's Tabs also
// uses role="tablist"/role="tab". Match styles against the previewer DOM to
// guarantee chrome rules never reach into the demo subtree.
describe('previewer tab chrome style scoping', () => {
  function buildPreviewerDom() {
    const root = document.createElement('div');
    root.className = 'proto-previewer';
    root.innerHTML = `
      <div data-runtime-tabs-root="">
        <div class="runtime-tablist" role="tablist">
          <div class="runtime-trigger-wrap"><button role="tab">React</button></div>
        </div>
      </div>
      <div class="proto-previewer__preview">
        <div class="host">
          <div role="tablist" aria-label="Demo tabs">
            <div class="demo-tab-wrapper"><div role="tab">Panel A</div></div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(root);
    return root;
  }

  function rulesWithBody(file: string, prop: string) {
    const css = readFileSync(file, 'utf8');
    return [...css.matchAll(/([^{}]+)\{([^{}]*?)\}/g)]
      .filter(([, , body]) => body.includes(prop))
      .flatMap(([, selectors]) =>
        selectors
          .split(',')
          .map((s) =>
            s
              .trim()
              .replace(/^:global\(/, '')
              .replace(/\)$/, '')
          )
          .filter((s) => s.includes('data-runtime-tabs-root'))
      );
  }

  it('never applies display: contents to nodes inside demo tablists', () => {
    const root = buildPreviewerDom();
    const demoTab = root.querySelector('.host [role="tab"]')!;
    const demoWrapper = root.querySelector('.demo-tab-wrapper')!;
    const demoTablist = root.querySelector('.host [role="tablist"]')!;
    const selectors = rulesWithBody(
      'apps/www/src/components/PrototypePreviewer/PrototypePreviewer.astro',
      'display: contents'
    );
    for (const selector of selectors) {
      for (const node of root.querySelectorAll(selector)) {
        expect(node).not.toBe(demoTab);
        expect(node).not.toBe(demoWrapper);
        expect(node).not.toBe(demoTablist);
      }
    }
    expect(demoWrapper).toBeTruthy();
  });

  it('hides scrollbar only on the top-level runtime tablist, not demo tablists', () => {
    const root = buildPreviewerDom();
    const selectors = rulesWithBody(
      'apps/www/src/styles/code-surfaces.css',
      'scrollbar-width: none'
    ).filter((s) => !s.includes('::-webkit-scrollbar'));
    expect(selectors.length).toBeGreaterThan(0);
    const runtimeList = root.querySelector('[data-runtime-tabs-root] [role="tablist"]')!;
    const demoList = root.querySelector('.host [role="tablist"]')!;
    for (const selector of selectors) {
      const matched = Array.from(root.querySelectorAll(selector));
      expect(matched).toContain(runtimeList);
      expect(matched).not.toContain(demoList);
    }
  });
});
