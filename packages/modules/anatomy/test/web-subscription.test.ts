import { expect, it } from 'vitest';
import { PartParticipant } from '../src/web';

type Roles = { root: object; content: object; title: object };

const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

it('reports the parts that came before the view of the subscriber', async () => {
  const seen: number[] = [];
  const root = new PartParticipant<Roles, 'root'>('root', true);
  const content = new PartParticipant<Roles, 'content'>('content', false);
  const title = new PartParticipant<Roles, 'title'>('title', false);
  const [heading, panel] = [document.createElement('h2'), document.createElement('div')];
  panel.append(heading);
  document.body.append(panel);
  let view = new AbortController();
  const show = () =>
    content.attach(panel, view.signal, {}, (domain) => [
      domain.subscribe('title', (parts) => seen.push(parts.length)),
    ]);
  const named = new AbortController();

  content.bind(root);
  title.bind(root);
  title.attach(heading, named.signal, {});
  show();
  await settle();
  expect(seen).toEqual([1]);

  // The same view again reports nothing. A part that left while it was away is reported.
  view.abort();
  view = new AbortController();
  show();
  await settle();
  expect(seen).toEqual([1]);
  view.abort();
  named.abort();
  view = new AbortController();
  show();
  await settle();
  expect(seen).toEqual([1, 0]);
  view.abort();
  panel.remove();
});

it('reports nothing that was there when the subscriber entered', async () => {
  const seen: number[] = [];
  const root = new PartParticipant<Roles, 'root'>('root', true);
  const content = new PartParticipant<Roles, 'content'>('content', false);
  const title = new PartParticipant<Roles, 'title'>('title', false);
  const { signal } = new AbortController();
  title.bind(root);
  title.attach(null, signal, {});
  content.bind(root);
  content.attach(null, signal, {}, (domain) => [
    domain.subscribe('title', (parts) => seen.push(parts.length)),
  ]);
  await settle();
  expect(seen).toEqual([]);
});
