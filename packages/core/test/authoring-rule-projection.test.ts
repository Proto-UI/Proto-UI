import { expect, it } from 'vitest';
import {
  necessaryPositiveReads,
  positiveDataVariant,
  hasClosedBooleanReadSyntax,
} from '../src/authoring-rule-projection';

it('proves only positive atoms shared by every satisfying boolean branch', () => {
  const prove = (predicate: (read: (key: string) => boolean) => unknown) =>
    necessaryPositiveReads(predicate, () => true);
  expect(prove((get) => get('pressed') && !get('disabled'))).toEqual(['pressed']);
  expect(
    prove((get) => !get('disabled') && get('pressed') && (get('hovered') || get('focused')))
  ).toEqual(['pressed']);
  expect(prove((get) => get('disabled') || get('pressed'))).toBeNull();
  expect(prove((get) => !get('disabled'))).toBeNull();
  expect(prove(() => false)).toBeNull();
  expect(prove(() => true)).toBeNull();
  expect(prove((get) => get('a') && get('b'))).toEqual(['a', 'b']);
  expect(prove((get) => get('a') && !get('a'))).toBeNull();
});

it('fails closed for nonboolean/unknown reads, nonboolean results and bounded proof exhaustion', () => {
  expect(
    necessaryPositiveReads(
      (get) => get('pressed') || get('unproved'),
      (key) => key !== 'unproved'
    )
  ).toBeNull();
  expect(
    necessaryPositiveReads(
      () => 'truthy',
      () => true
    )
  ).toBeNull();
  expect(
    necessaryPositiveReads(
      (get) => Array.from({ length: 9 }, (_, i) => get(i)).every(Boolean),
      () => true
    )
  ).toBeNull();
  expect(
    necessaryPositiveReads(
      (get) => {
        try {
          return get('unknown');
        } catch {
          return true;
        }
      },
      () => false
    )
  ).toBeNull();
  expect(
    necessaryPositiveReads(
      (get) => {
        try {
          return get('pressed');
        } catch {
          return false;
        }
      },
      () => true
    )
  ).toEqual(['pressed']);
});

it('maps only canonical data attributes, never positive native variants or negative atoms', () => {
  expect(positiveDataVariant('data-disabled')).toBe('data-[disabled]');
  expect(positiveDataVariant('data-pressed')).toBe('data-[pressed]');
  expect(positiveDataVariant('disabled')).toBeNull();
  expect(positiveDataVariant('not-[data-disabled]')).toBeNull();
  expect(positiveDataVariant('data-a]:hover')).toBeNull();
});

it('keeps opaque callback computations on the base evaluator path rather than inventing uncollectable selectors', () => {
  const pressed = {};
  const facts = { pressed };
  type Read = { get(handle: object): boolean };
  const helper = (read: Read) => read.get(pressed);
  expect(
    hasClosedBooleanReadSyntax((read: Read) => read.get(facts.pressed) && !read.get(pressed))
  ).toBe(true);
  expect(
    hasClosedBooleanReadSyntax(function (read: Read) {
      return read.get(pressed);
    })
  ).toBe(true);
  expect(hasClosedBooleanReadSyntax((read: Read) => helper(read))).toBe(false);
  expect(hasClosedBooleanReadSyntax((read: Read) => read.get((() => pressed)()))).toBe(false);
  expect(
    hasClosedBooleanReadSyntax((read: Read) => {
      const value = read.get(pressed);
      return value;
    })
  ).toBe(false);
});
