import { codeToHtml } from 'shiki';
import { codeTheme } from '../code/code-theme.mjs';

export type CodeLang =
  | 'text'
  | 'json'
  | 'css'
  | 'bash'
  | 'html'
  | 'javascript'
  | 'tsx'
  | 'typescript'
  | 'vue';

export type HighlightLinesInput = string | readonly number[];

/** `'1,3-5'` or a list of lines, counted from one. */
export function parseHighlightLines(input: HighlightLinesInput = []): Set<number> {
  const lines = new Set<number>();
  for (const part of typeof input === 'string' ? input.split(',') : input.map(String)) {
    const [, start, end = start] = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part) ?? [];
    for (let line = Math.max(1, Number(start)); line <= Number(end); line++) lines.add(line);
  }
  return lines;
}

/** Code as HTML whose colours are variables of the page. */
export async function highlightCode(
  raw: string,
  lang: CodeLang = 'tsx',
  highlightLines?: HighlightLinesInput
): Promise<string> {
  const marked = parseHighlightLines(highlightLines);
  return codeToHtml(raw, {
    lang,
    theme: codeTheme,
    transformers: [
      {
        pre(node) {
          node.properties = { class: 'code__text', tabindex: '0', 'data-language': lang };
        },
        line(node, line) {
          if (marked.has(line)) node.properties['data-marked'] = '';
        },
      },
    ],
  });
}
