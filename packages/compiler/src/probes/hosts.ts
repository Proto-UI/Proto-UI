import type { LanguageModel, Realization, TargetDescription } from '../middle/target.ts';

/**
 * Hosts outside the five targets. A probe checks that the middle end's forms
 * carry a host in another language or with another update model. It is not a
 * delivery target: the CLI does not select it and no contract covers it.
 */
export type ProbeHost = 'flutter' | 'qt-quick';

const native = (mechanism: string): Realization => ({ kind: 'native', mechanism });

const dart: LanguageModel = {
  name: 'dart',
  memory: 'gc',
  absence: 'nullable',
  failure: 'union',
  sums: 'sealed-class',
  async: 'future',
  types: 'nominal',
  valueNames: 'camelCase',
};

const javascript: LanguageModel = {
  name: 'javascript',
  memory: 'gc',
  absence: 'undefined',
  failure: 'union',
  sums: 'discriminated-union',
  async: 'promise',
  types: 'dynamic',
  valueNames: 'camelCase',
};

/** A realization a probe does not print is a claim, as it is for a target. */
export const PROBES: Readonly<Record<ProbeHost, TargetDescription<ProbeHost>>> = {
  flutter: {
    name: 'flutter',
    language: dart,
    framework: {
      update: 'pull',
      eventNames: 'onCamelCase',
      composition: 'children',
      handle: 'carrier-handle',
      notification: 'deferred',
    },
    realizations: {
      'local-state': native('State field set inside setState'),
      derivation: native('expression in build'),
      'atomic-publication': native('setState, one build per frame'),
      'published-read': native('State field'),
      'outgoing-event': native('callback field'),
      'controlled-value': native('value and onChanged fields'),
      'imperative-action': {
        kind: 'translated',
        mechanism: 'typed handle on State reached through a GlobalKey',
        reason:
          'State already owns lifecycle members such as activate, build and dispose, so projections and actions live on state.handle.',
      },
      context: native('InheritedWidget'),
      'owned-task': {
        kind: 'translated',
        mechanism: 'Future whose result is dropped after dispose',
        reason: 'A Dart Future cannot be cancelled; the State stops listening when it is disposed.',
      },
      absence: native('nullable type'),
    },
  },
  'qt-quick': {
    name: 'qt-quick',
    language: javascript,
    // A signal is declared in camelCase; its handler is spelled by the engine.
    framework: {
      update: 'push',
      eventNames: 'camelCase',
      composition: 'children',
      handle: 'carrier',
      notification: 'synchronous',
    },
    realizations: {
      'local-state': native('property of a private QtObject'),
      derivation: native('property binding'),
      'atomic-publication': {
        kind: 'translated',
        mechanism: 'property writes in one function',
        reason:
          'Qt Quick notifies on each property write and has no batch. A frame shows a commit whole, but a change handler can run between two of its writes. One record property would not close this: each projection is its own binding, and the engine updates them one at a time.',
      },
      'published-read': native('property'),
      'outgoing-event': native('signal'),
      'controlled-value': native('property and signal'),
      'imperative-action': native('function of the item'),
      context: {
        kind: 'emulated',
        mechanism: 'explicit context object',
        reason:
          'QML resolves names through component scope and has no value a subtree provides and overrides.',
      },
      'owned-task': {
        kind: 'translated',
        mechanism: 'Promise whose result is dropped after destruction',
        reason: 'QML has no task ownership; Component.onDestruction ends the work.',
      },
      absence: native('undefined'),
    },
  },
};
