import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { URL as NodeURL } from 'node:url';
import { SITE_TYPOGRAPHY_ROLES, siteTextRecipe } from '../components/site-text-recipes';
afterEach(() => document.body.replaceChildren());
describe('app-private semantic typography style closure', () => {
  it('preserves the approved bilingual slogan and Chinese CTA source verbatim', () => {
    const zh = readFileSync(
      new NodeURL('../content/docs/zh-cn/index.mdx', import.meta.url),
      'utf8'
    );
    const en = readFileSync(new NodeURL('../content/docs/en/index.mdx', import.meta.url), 'utf8');
    for (const copy of [
      '用 TypeScript 定义可运行的组件原型，跨框架直出原生组件，视觉风格自由切换。',
      '状态流转、键盘焦点与无障碍细节一次到位。从 React、Vue、Web Components 到 GPUI，直接编译出媲美手写的代码，并规划拓展 Flutter 支持。没有黑盒封装，换技术栈、换设计体系都无需重写。',
      '试试 Demo',
    ])
      expect(zh).toContain(copy);
    for (const copy of [
      'Write one executable component prototype in TypeScript. Compile to native host components, swap styles freely.',
      'Solve state, keyboard focus, and accessibility once. From React, Vue, and Web Components to GPUI, compile straight into clean code that feels hand-written, with Flutter support planned—no black-box wrapper, zero rewrites.',
    ])
      expect(en).toContain(copy);
  });
  it('maps every semantic content role to generic Text presentation props', () => {
    for (const family of ['shadcn', 'brutalist'] as const)
      for (const role of SITE_TYPOGRAPHY_ROLES)
        for (const compact of [false, true]) {
          const props = siteTextRecipe(role, family, compact);
          expect(props).not.toHaveProperty('role');
          expect(props).not.toHaveProperty('family');
          expect(props.size).toBeTruthy();
          expect(props.font).toBeTruthy();
          expect(props.weight).toBeTruthy();
          expect(props.tone).toBeTruthy();
          // The Shadcn site hero keeps the source-aligned medium slogan at
          // every viewport; only the Brutalist family scales it down when the
          // viewport is compact.
          if (role === 'slogan')
            expect(props.size).toBe(family === 'shadcn' ? '3xl' : compact ? '2xl' : '4xl');
        }
  });
});
