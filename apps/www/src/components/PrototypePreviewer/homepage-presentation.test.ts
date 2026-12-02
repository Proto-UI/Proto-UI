// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Homepage presentation source boundaries', () => {
  it('preserves the maintainer-selected Chinese Demo CTA and its existing destination', () => {
    const home = read('apps/www/src/content/docs/zh-cn/index.mdx');
    expect(home).toContain("    - text: 试试 Demo\n      link: '#home-demo-previewer'");
    expect(home).not.toContain('试试交互');
  });

  it('preserves the approved bilingual slogan and supporting line exactly', () => {
    for (const [locale, title, tagline] of [
      [
        'zh-cn',
        '用 TypeScript 定义可运行的组件原型，跨框架直出原生组件，视觉风格自由切换。',
        '状态流转、键盘焦点与无障碍细节一次到位。从 React、Vue、Web Components 到 GPUI，直接编译出媲美手写的代码，并规划拓展 Flutter 支持。没有黑盒封装，换技术栈、换设计体系都无需重写。',
      ],
      [
        'en',
        'Write one executable component prototype in TypeScript. Compile to native host components, swap styles freely.',
        'Solve state, keyboard focus, and accessibility once. From React, Vue, and Web Components to GPUI, compile straight into clean code that feels hand-written, with Flutter support planned—no black-box wrapper, zero rewrites.',
      ],
    ]) {
      const home = read(`apps/www/src/content/docs/${locale}/index.mdx`);
      expect(home.split('\n')).toContain(`title: ${title}`);
      expect(home.split('\n')).toContain(`  tagline: ${tagline}`);
    }
  });

  it('shows the task without conceptual headings, metadata or styled wrapper surfaces', () => {
    const preview = read('apps/www/src/components/PrototypePreviewer/HomeDemoPreviewer.astro');
    expect(preview).toContain('data-home-showcase="website-component-gallery"');
    expect(preview).toContain('data-home-demo-host');
    expect(preview).toContain('aria-live="polite"');
    for (const removed of [
      'home-demo-previewer__intro-title',
      'data-home-demo-source',
      'home-demo-previewer__scope',
      'home-demo-previewer__research',
      'background:',
      'border:',
      'border-radius:',
      'box-shadow:',
    ]) {
      expect(preview).not.toContain(removed);
    }
    expect(preview).toContain('columns: 18rem;');
    expect(preview).toContain('columns: 1;');
    expect(preview).toContain('column-gap: var(--homepage-gallery-column-gap);');
    expect(preview).toContain('break-inside: avoid;');
    expect(preview).toContain('margin-block-end: var(--homepage-gallery-row-gap);');
    expect(preview).toContain('home-gallery__item--compact');
    expect(preview).toContain('home-gallery__item--quiet');
    expect(preview).toContain('home-gallery__item--accent');
    expect(preview).toContain('home-gallery__media');
    expect(preview).toContain('pointer-events: none;');
    expect(preview).toContain('home-demo-previewer__backdrop');
    expect(preview).toContain('aria-hidden="true" inert');
    expect(preview).toContain('--homepage-gallery-wide-columns: 5;');
    expect(preview).toContain('width: min(100%, 116rem);');
    expect(preview).not.toContain('margin-inline: -1.25rem;');
    expect(preview).toContain('padding-inline: 1.25rem;');
    expect(preview).toContain('box-sizing: border-box;');
    expect(preview).toContain('home-gallery__attribution-link');
    expect(preview).toContain('text-decoration: underline;');
    expect(preview).toContain('display: contents;');
    expect(preview).not.toContain('grid-template-columns: repeat(4,');
    expect(preview).toContain('grid-template-columns: minmax(0, 1fr);');
  });

  it('unifies the multi-stop bottom fade horizon across Shadcn, Brutalist, and Duostrap', () => {
    const preview = read('apps/www/src/components/PrototypePreviewer/HomeDemoPreviewer.astro');
    const readme = read('apps/www/README.md');
    expect(readme).toContain('All three homepage presentation families');
    expect(readme).toContain('--homepage-gallery-fade');
    expect(preview).toContain('--homepage-gallery-fade: min(12rem, 28%);');
    expect(preview).toContain('--homepage-gallery-fade: min(20rem, 28%);');
    expect(preview).not.toContain('--homepage-gallery-fade: min(16rem, 28%);');
    expect(preview).toContain('height: var(--homepage-gallery-fade);');
    expect(preview).toContain('var(--color-background) 14%,');
    expect(preview).toContain('color-mix(in srgb, var(--color-background) 85%, transparent) 38%,');
    expect(preview).toContain('color-mix(in srgb, var(--color-background) 42%, transparent) 68%,');
    expect(preview).not.toContain(
      'color-mix(in srgb, var(--color-background) 12%, transparent) var(--homepage-gallery-row-gap)'
    );
    expect(preview).not.toContain(
      ":global(html[data-site-library-family='shadcn'])\n    .home-demo-previewer\n    :global(.home-gallery__viewport)::after"
    );
    expect(preview).toContain(
      '.home-demo-previewer :global(.home-gallery__viewport:focus-within)::after'
    );
    expect(preview).toContain(
      '@media (forced-colors: active), (prefers-reduced-transparency: reduce)'
    );
  });
  it('uses one defined bilingual sans-serif stack instead of an unresolved color token', () => {
    const style = read('apps/www/src/styles/tailwindcss.css');
    expect(style).toContain('--font-sans:');
    expect(style).toContain("'PingFang SC'");
    expect(style).toContain("'Microsoft YaHei'");
    expect(style).toContain("'Noto Sans CJK SC'");
    expect(style).toContain('font-family: var(--font-sans)');
    expect(style).not.toContain('--color-font-geist-sans');
    expect(style).not.toContain('GeistVF.woff2');
  });

  it('keeps technical scope and research qualifications in secondary docs', () => {
    for (const locale of ['en', 'zh-cn']) {
      const doc = read(`apps/www/src/content/docs/${locale}/build/runtime-architecture.md`);
      expect(doc).toContain('website-component-gallery');
      expect(doc).toContain('Flutter');
      expect(doc).toContain('GPUI');
    }
  });

  it('keeps the native-link journey bound to the actual global family picker', () => {
    const journey = read('apps/www/src/content/docs/zh-cn/site-native-links.browser.test.ts');
    expect(journey).toContain(
      '[data-homepage-runtime] [data-projection-generation-state="active"] [data-projection-control="family"]'
    );
    expect(journey).not.toContain('[data-home-demo-options]');
  });

  it('splits the bilingual Hero H1 into two balanced clauses without desktop nowrap overflow', () => {
    const hero = read('apps/www/src/components/override/Hero.astro');
    expect(hero).toContain('homepage-hero__line');
    expect(hero).toContain('homepage-hero__sep');
    expect(hero).not.toContain('white-space: nowrap');
    expect(hero).not.toContain('text-wrap: nowrap');
  });

  it('retains docs, live example and whitepaper paths while dogfooding actions', () => {
    const hero = read('apps/www/src/components/override/Hero.astro');
    expect(hero).toContain('HomeActions');
    expect(hero).toContain('/whitepaper/0-preface/');
    for (const locale of ['en', 'zh-cn']) {
      const home = read(`apps/www/src/content/docs/${locale}/index.mdx`);
      expect(home).toContain(`/${locale}/start-here/quick-start/`);
      expect(read(`apps/www/src/content/docs/${locale}/start-here/quick-start.mdx`)).toContain(
        'npx @proto.ui/cli@latest'
      );
      expect(home).toContain("'#home-demo-previewer'");
    }
  });
});
