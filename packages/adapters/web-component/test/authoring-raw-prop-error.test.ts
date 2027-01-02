import { afterEach, expect, it } from 'vitest';
import { definePrototype as legacy } from '@proto.ui/core';
import { createContextKey, definePrototype } from '@proto.ui/core/authoring';
import { AdaptToWebComponent, setElementProps } from '../src';

const key = createContextKey<string>('prop-error');
const owner = definePrototype({
  name: 'raw-prop-error-owner',
  setup(def) {
    const { label } = def.props.define({ label: { type: 'string', default: 'ok' } });
    def.context.provide(key, (r) => r.get(label));
    return (r) => r.slot();
  },
});
const Owner = AdaptToWebComponent(owner);
let id = 0;
afterEach(() => document.body.replaceChildren());

function makeChild(problem: Error) {
  const Child = AdaptToWebComponent(
    legacy({
      name: 'raw-prop-error-child-' + ++id,
      setup(def) {
        def.context.trySubscribe(key as never, (_run, value: any) => {
          if (value?.value === 'bad') throw problem;
        });
      },
    })
  );
  return new Child();
}

function updateWithFailures(problems: Error[]): unknown {
  const owner = new Owner();
  owner.append(...problems.map(makeChild));
  document.body.append(owner);
  try {
    setElementProps(owner, { label: 'bad' });
  } catch (error) {
    return error;
  }
}

it.each([
  new Error('missing children'),
  new AggregateError([new Error('example')], 'user aggregate'),
])('preserves a single subscribed exception synchronously and by identity (%#)', (problem) => {
  expect(updateWithFailures([problem])).toBe(problem);
});

it('keeps multiple subscriber exceptions together without losing either identity', () => {
  const first = new Error('first subscriber');
  const second = new Error('second subscriber');
  const caught = updateWithFailures([first, second]);
  expect(caught).toBeInstanceOf(AggregateError);
  const leaves = (error: unknown): unknown[] =>
    error instanceof AggregateError ? error.errors.flatMap(leaves) : [error];
  const collected = leaves(caught);
  expect(collected).toHaveLength(2);
  expect(collected[0]).toBe(first);
  expect(collected[1]).toBe(second);
});
