import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { highlightCode, type CodeLang, type HighlightLinesInput } from './code-highlight';

// Only the static server build defines this directory. The development server
// retains its inline delivery and never writes to a production output tree.
const directory: string | undefined = import.meta.env.PREVIEW_SOURCE_DIR;
const assets = new Map<string, Promise<string>>();
let prepared: Promise<unknown> | undefined;

export function highlightAsset(raw: string, lang: CodeLang, highlightLines?: HighlightLinesInput) {
  if (!directory)
    return highlightCode(raw, lang, { highlightLines }).then(
      (html) =>
        'data:application/json;base64,' + Buffer.from(JSON.stringify(html)).toString('base64')
    );
  const key = createHash('sha256')
    .update(JSON.stringify([raw, lang, highlightLines]))
    .digest('hex');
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
