import { codeBlock } from './code-block.mjs';
import { familyOfPath } from './families.mjs';

/** Gives the highlighted fences of a page the same container as every other source on the site. */
export function rehypeCodeBlocks() {
  return (tree, file) => {
    const path = String(file.path ?? '').replaceAll('\\', '/');
    const options = {
      family: familyOfPath(path),
      locale: /\/zh-cn\//.test(path) ? 'zh-cn' : 'en',
    };
    let count = 0;
    const visit = (parent) => {
      parent.children?.forEach((node, index) => {
        const classes = String(node.properties?.className ?? node.properties?.class ?? '');
        if (node.tagName !== 'pre' || !/\bastro-code\b/.test(classes)) return visit(node);
        const { 'data-title': name, ...properties } = node.properties;
        const pre = {
          ...node,
          properties: {
            ...properties,
            className: ['code__text'],
            class: undefined,
            style: undefined,
          },
        };
        const lines = node.children[0].children.filter((line) => line.tagName === 'span').length;
        parent.children[index] = codeBlock({
          ...options,
          id: `fence-${++count}`,
          files: [{ name, pre, lines }],
        });
      });
    };
    visit(tree);
  };
}
