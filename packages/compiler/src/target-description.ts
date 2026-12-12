/** Host decisions consumed by lowering and output selection. Capability slices remain registry-owned. */
import {
  CAPABILITY_REGISTRY,
  type CapabilityKind,
  type CapabilityTargetBinding,
} from './capabilities.ts';
import type { ProtoTarget } from './ir.ts';

export interface TargetDescription {
  readonly name: ProtoTarget;
  readonly language: 'typescript' | 'rust' | 'dart';
  readonly fileExtension: '.ts' | '.rs' | '.dart';
  readonly publication: 'synchronous' | 'deferred';
  readonly events: 'listener-props' | 'emit' | 'dom-events' | 'native-callbacks';
  readonly ownership: 'managed' | 'move';
  readonly capabilities: Readonly<Partial<Record<CapabilityKind, CapabilityTargetBinding>>>;
}

function describe(host: Omit<TargetDescription, 'capabilities'>): TargetDescription {
  const capabilities = Object.fromEntries(
    Object.entries(CAPABILITY_REGISTRY).flatMap(([kind, spec]) => {
      const binding = spec.targets[host.name];
      return binding ? [[kind, binding]] : [];
    })
  );
  return Object.freeze({ ...host, capabilities: Object.freeze(capabilities) });
}

export const TARGET_DESCRIPTIONS: Readonly<Record<ProtoTarget, TargetDescription>> = Object.freeze({
  react: describe({
    name: 'react',
    language: 'typescript',
    fileExtension: '.ts',
    publication: 'deferred',
    events: 'listener-props',
    ownership: 'managed',
  }),
  vue3: describe({
    name: 'vue3',
    language: 'typescript',
    fileExtension: '.ts',
    publication: 'synchronous',
    events: 'emit',
    ownership: 'managed',
  }),
  vue2: describe({
    name: 'vue2',
    language: 'typescript',
    fileExtension: '.ts',
    publication: 'synchronous',
    events: 'emit',
    ownership: 'managed',
  }),
  'web-components': describe({
    name: 'web-components',
    language: 'typescript',
    fileExtension: '.ts',
    publication: 'deferred',
    events: 'dom-events',
    ownership: 'managed',
  }),
  gpui: describe({
    name: 'gpui',
    language: 'rust',
    fileExtension: '.rs',
    publication: 'deferred',
    events: 'native-callbacks',
    ownership: 'move',
  }),
  flutter: describe({
    name: 'flutter',
    language: 'dart',
    fileExtension: '.dart',
    publication: 'deferred',
    events: 'listener-props',
    ownership: 'managed',
  }),
});
