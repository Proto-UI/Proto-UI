import { createCssVariablesTheme } from 'shiki';

/**
 * The only colours of highlighted code are variables. `code.css` gives them a value for each library
 * and colour scheme, so one text follows whatever page it stands on.
 */
export const codeTheme = createCssVariablesTheme({ name: 'site', variablePrefix: '--code-' });

const FILE_COMMENT =
  /^\s*(?:\/\/|#|\/\*|<!--)\s*([\w@.-]*(?:\/[\w@.-]+)*\.[a-z]+)\s*(?:\*\/|-->)?\s*$/i;

/** @param {string} raw @param {string} [meta] */
export function titleOf(raw, meta = '') {
  const given = /(?:^|\s)title=(["'])(.*?)\1/.exec(meta)?.[2];
  if (given) return { title: given, code: raw };
  const end = raw.indexOf('\n');
  const file = end > 0 ? FILE_COMMENT.exec(raw.slice(0, end))?.[1] : undefined;
  return file ? { title: file, code: raw.slice(end + 1).replace(/^\n/, '') } : { code: raw };
}

/**
 * For fences of Markdown. The first line may name the file, as in `// src/main.ts`.
 * @returns {import('shiki').ShikiTransformer}
 */
export const fenceTitle = () => ({
  name: 'site:fence-title',
  preprocess(raw) {
    const { title, code } = titleOf(raw, this.options.meta?.__raw);
    /** @type {any} */ (this.meta).title = title;
    return code;
  },
  pre(node) {
    const { title } = /** @type {any} */ (this.meta);
    if (title) node.properties['data-title'] = title;
  },
});
