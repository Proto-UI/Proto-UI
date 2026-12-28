import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { highlightCode, type CodeLang, type HighlightLinesInput } from './code-highlight';

// Only the static server build defines this directory. The development server
// retains its inline delivery and never writes to a production output tree.
const directory: string | undefined = import.meta.env.PREVIEW_SOURCE_DIR;
const assets = new Map<string, Promise<string>>();
const inlineHtml = new Map<string, Promise<string>>();
let prepared: Promise<unknown> | undefined;

function sourceKey(raw: string, lang: CodeLang, highlightLines?: HighlightLinesInput) {
  return createHash('sha256')
    .update(JSON.stringify([raw, lang, highlightLines]))
    .digest('hex');
}

// Both locales render the same examples. Keep only inline panels' HTML for
// the static build; the larger deferred catalog needs only its asset URLs.
export function highlightInline(
  raw: string | undefined,
  lang: CodeLang,
  highlightLines?: HighlightLinesInput
) {
  if (!directory || !raw) return highlightCode(raw, lang, { highlightLines });
  const key = sourceKey(raw, lang, highlightLines);
  let result = inlineHtml.get(key);
  if (!result) {
    result = highlightCode(raw, lang, { highlightLines });
    inlineHtml.set(key, result);
  }
  return result;
}

export function highlightAsset(raw: string, lang: CodeLang, highlightLines?: HighlightLinesInput) {
  if (!directory)
    return highlightCode(raw, lang, { highlightLines }).then(
      (html) =>
        'data:application/json;base64,' + Buffer.from(JSON.stringify(html)).toString('base64')
    );
  const key = sourceKey(raw, lang, highlightLines);
  let result = assets.get(key);
  if (!result) {
    result = publish(directory, raw, lang, highlightLines);
    assets.set(key, result);
  }
  return result;
}

async function publish(
  dir: string,
  raw: string,
  lang: CodeLang,
  highlightLines?: HighlightLinesInput
) {
  const json = JSON.stringify(await highlightCode(raw, lang, { highlightLines }));
  const name = createHash('sha256').update(json).digest('hex').slice(0, 24) + '.json';
  await (prepared ??= mkdir(dir, { recursive: true }));
  await writeFile(join(dir, name), json);
  return '/preview-source/' + name;
}
