import type { RunHandle } from '@proto.ui/core';
import type { PropsBaseType } from '@proto.ui/types';
import type { AnatomyFacade } from '@proto.ui/module-anatomy';

// Separate views for callbacks and rendering. Keep the internal query options
// used by authoring cleanup without exposing the module's mutation methods.
export function createAnatomyQueries(
  anatomy: AnatomyFacade | undefined
): RunHandle<PropsBaseType>['anatomy'] {
  const requireAnatomy = () => {
    if (!anatomy) throw new Error('[Anatomy] module unavailable');
    return anatomy;
  };

  return {
    has: (family, role) => requireAnatomy().has(family, role),
    parts: ((family: any, options: any) =>
      requireAnatomy().parts(
        family,
        options as any
      )) as RunHandle<PropsBaseType>['anatomy']['parts'],
    partsOf: ((family: any, role: any, options: any) =>
      requireAnatomy().partsOf(
        family,
        role,
        options as any
      )) as RunHandle<PropsBaseType>['anatomy']['partsOf'],
    descendantsOf: (family, ancestor, role) =>
      requireAnatomy().descendantsOf(family, ancestor, role),
    order: {
      version: ((family: any, options: any) =>
        requireAnatomy().order.version(
          family,
          options as any
        )) as RunHandle<PropsBaseType>['anatomy']['order']['version'],
      parts: ((family: any, options: any) =>
        requireAnatomy().order.parts(
          family,
          options as any
        )) as RunHandle<PropsBaseType>['anatomy']['order']['parts'],
      partsOf: ((family: any, role: any, options: any) =>
        requireAnatomy().order.partsOf(
          family,
          role,
          options as any
        )) as RunHandle<PropsBaseType>['anatomy']['order']['partsOf'],
      idOfSelf: (family: any, role: any) => requireAnatomy().order.idOfSelf?.(family, role) ?? '',
      indexOfSelf: ((family: any, role: any, options: any) =>
        requireAnatomy().order.indexOfSelf(
          family,
          role,
          options as any
        )) as RunHandle<PropsBaseType>['anatomy']['order']['indexOfSelf'],
      prevOfSelf: ((family: any, role: any, options: any) =>
        requireAnatomy().order.prevOfSelf(
          family,
          role,
          options as any
        )) as RunHandle<PropsBaseType>['anatomy']['order']['prevOfSelf'],
      nextOfSelf: ((family: any, role: any, options: any) =>
        requireAnatomy().order.nextOfSelf(
          family,
          role,
          options as any
        )) as RunHandle<PropsBaseType>['anatomy']['order']['nextOfSelf'],
    },
  };
}
