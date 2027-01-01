import { readdir, readFile, writeFile } from 'node:fs/promises';

const DIST_DIR = new URL('../dist/', import.meta.url);
const ROOT_URL = 'https://www.proto-ui.com/';

function isNonPublic(url) {
  if (!url.startsWith(ROOT_URL)) return false;
  const path = url.slice(ROOT_URL.length);
  return path === '' || /^(?:en|zh-cn)\/test(?:\/|$)/.test(path);
}

async function cleanSitemapFile(filename) {
  const filePath = new URL(filename, DIST_DIR);
  const raw = await readFile(filePath, 'utf8');
  // Astro groups alternates before cleanup, including the noindex locale selector.
  const cleaned = raw
    .replace(/<url>\s*<loc>([^<]+)<\/loc>[\s\S]*?<\/url>/g, (entry, loc) =>
      isNonPublic(loc.trim()) ? '' : entry
    )
    .replace(/<xhtml:link\b[^>]*\shref="([^"]+)"[^>]*\/>/g, (link, href) =>
      isNonPublic(href) ? '' : link
    );

  if (cleaned !== raw) {
    await writeFile(filePath, cleaned, 'utf8');
    console.log(`[clean-sitemap] cleaned non-public routes from ${filename}`);
  }
}

await cleanSitemapFile('sitemap-0.xml');
for (const filename of await readdir(DIST_DIR)) {
  if (/^sitemap-[1-9]\d*\.xml$/.test(filename)) await cleanSitemapFile(filename);
}
