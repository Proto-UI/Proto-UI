import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const site = 'https://www.proto-ui.com/';
const page = (path, links = '') => `<url><loc>${site}${path}</loc>${links}</url>`;
const alt = (lang, path) =>
  `<xhtml:link rel="alternate" hreflang="${lang}" href="${site}${path}"/>`;
const xml = (body) => `<urlset xmlns:xhtml="http://www.w3.org/1999/xhtml">${body}</urlset>`;

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'proto-ui-sitemap-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = join(root, 'scripts/clean-sitemap.mjs');
  await mkdir(join(root, 'scripts'));
  await mkdir(join(root, 'dist'));
  await copyFile(new URL('./clean-sitemap.mjs', import.meta.url), script);
  return {
    write: (file, data) => writeFile(join(root, 'dist', file), data),
    read: (file) => readFile(join(root, 'dist', file), 'utf8'),
    run: () => execFileSync(process.execPath, [script]),
  };
}

test('both homepages keep exactly the same two alternates as their HTML', async (t) => {
  const f = await fixture(t);
  const pair = alt('en', 'en/') + alt('zh-CN', 'zh-cn/');
  const homes = (links) => page('en/', links) + page('zh-cn/', links);
  await f.write('sitemap-0.xml', xml(page('') + homes(alt('zh-CN', '') + pair)));
  f.run();
  assert.equal(await f.read('sitemap-0.xml'), xml(homes(pair)));
  f.run();
  assert.equal(await f.read('sitemap-0.xml'), xml(homes(pair)));
});

test('excludes test routes and their links across shards without removing public pages', async (t) => {
  const f = await fixture(t);
  const button = 'en/ui-libraries/liquid-glass/button/';
  const toggle = 'zh-cn/ui-libraries/liquid-glass/toggle/';
  const publicPages = page('en/build/contracts-and-tests/') + page(toggle);
  await f.write('sitemap-index.xml', '<sitemapindex/>');
  await f.write('sitemap-0.xml', xml(page('en/test/style-isolation/') + publicPages));
  await f.write(
    'sitemap-1.xml',
    xml(page('zh-cn/test/liquid-library-card/') + page(button, alt('en', 'en/test/fixture/')))
  );
  f.run();
  assert.equal(await f.read('sitemap-0.xml'), xml(publicPages));
  assert.equal(await f.read('sitemap-1.xml'), xml(page(button)));
  assert.equal(await f.read('sitemap-index.xml'), '<sitemapindex/>');
});

// Run after the Astro build to exercise rendered links, including relative MDX links.
test('published URLs agree with the built pages and their internal links resolve', async (t) => {
  const dist = new URL('../dist/', import.meta.url);
  if (!existsSync(dist)) return t.skip('Build apps-www first for the integration check');
  const files = (await readdir(dist)).filter((file) => /^sitemap-\d+\.xml$/.test(file));
  assert.ok(files.includes('sitemap-0.xml'));
  const checked = new Set();
  const origin = new URL(site).origin;
  const isFile = (file) => statSync(file, { throwIfNoEntry: false })?.isFile();
  const alternates = (text) =>
    [...text.matchAll(/hreflang="[^"]+" href="[^"]+"/g)].map(([s]) => s).sort();
  for (const file of files) {
    const sitemap = await readFile(new URL(file, dist), 'utf8');
    for (const [, url, links] of sitemap.matchAll(
      /<url>\s*<loc>([^<]+)<\/loc>([\s\S]*?)<\/url>/g
    )) {
      assert.equal(new URL(url).origin, origin);
      const html = await readFile(
        new URL(new URL(url).pathname.slice(1) + 'index.html', dist),
        'utf8'
      );
      const head = html.split('</head>', 1)[0];
      assert.ok(head.includes(`rel="canonical" href="${url}"`), url);
      assert.doesNotMatch(head, /<meta [^>]*(?:noindex|http-equiv="refresh")/i, url);
      assert.deepEqual(alternates(links), alternates(head), url);
      for (const [, href] of html.matchAll(/<a\s[^>]*?\bhref="([^"]+)"/g)) {
        if (href.startsWith('#')) continue;
        const target = new URL(href, url);
        if (target.origin !== origin || checked.has(target.pathname)) continue;
        const path = target.pathname.slice(1);
        const file = new URL(path, dist);
        if (!isFile(file)) {
          const dir = path && !path.endsWith('/') ? path + '/' : path;
          assert.ok(isFile(new URL(dir + 'index.html', dist)), `${url} → ${href}`);
        }
        checked.add(target.pathname);
      }
    }
  }
  assert.ok(checked.size > 0);
});
