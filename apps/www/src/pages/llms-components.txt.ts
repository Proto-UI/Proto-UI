import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

/** Both locales share the published documentation routes. A link to an example
 * does not imply package publication or support for every compiler target. */
export const GET: APIRoute = async ({ site }) => {
  const entries = await getCollection(
    'docs',
    ({ data, id }) =>
      !data.draft &&
      /^(en|zh-cn)\/ui-libraries\/[^/]+\//.test(id) &&
      !data.head?.some(
        ({ attrs }) => attrs?.name === 'robots' && String(attrs.content).includes('noindex')
      )
  );
  const lines = ['# Proto UI component reference · 组件索引'];
  let group = '';
  for (const { id, data } of entries.sort((a, b) => a.id.localeCompare(b.id, 'en'))) {
    const [language, , family] = id.split('/');
    const heading = `${family} (${language})`;
    if (heading !== group) {
      lines.push('', '## ' + heading, '');
      group = heading;
    }
    const description = data.description?.replace(/\s+/g, ' ').trim();
    lines.push(
      `- [${data.title}](${new URL('/' + id + '/', site)})${description ? ' — ' + description : ''}`
    );
  }
  return new Response(lines.join('\n') + '\n', {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
};
