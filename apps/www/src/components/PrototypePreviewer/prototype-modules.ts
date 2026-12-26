// src/components/PrototypePreviewer/prototype-modules.ts
// 原型模块映射表 - 按需动态导入

import { findRegisteredPrototype, registerPrototype } from './registry';
import { basePrototypeModules } from './prototype-loaders/base';
import { brutalistPrototypeModules } from './prototype-loaders/brutalist';
import { duostrapPrototypeModules } from './prototype-loaders/duostrap';
import { type PrototypeModuleLoader, protoLoader } from './prototype-loaders/helpers';
import { liquidGlassPrototypeModules } from './prototype-loaders/liquid-glass';
import { shadcnPrototypeModules } from './prototype-loaders/shadcn';

export type { PrototypeModuleLoader };

type ImportMetaWithGlob = ImportMeta & {
  glob?: (pattern: string) => Record<string, PrototypeModuleLoader>;
};

const DEMO_SUFFIX = '.demo.proto.ts';

function getPrototypeIdFromPath(path: string): string | null {
  const file = path.split('/').pop();
  if (!file || !file.endsWith(DEMO_SUFFIX)) return null;
  return file.slice(0, -DEMO_SUFFIX.length);
}

/**
 * 手动注册（可选）
 * key: prototypeId
 * value: 动态导入函数
 */
const manualPrototypeModules: Record<string, PrototypeModuleLoader> = {
  ...basePrototypeModules,
  ...shadcnPrototypeModules,
  ...brutalistPrototypeModules,
  ...duostrapPrototypeModules,
  ...liquidGlassPrototypeModules,
  // Fixed Lucide icon entries remain explicit PropertyAssignments with literal
  // relative imports directly in this file (verified by site-command-icons.dependencies.test.ts).
  'lucide-circle-alert-icon': protoLoader(
    'lucide-circle-alert-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/circle-alert'),
    false
  ),
  'lucide-check-icon': protoLoader(
    'lucide-check-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/check'),
    false
  ),
  'lucide-loader-circle-icon': protoLoader(
    'lucide-loader-circle-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/loader-circle'),
    false
  ),
  'lucide-copy-icon': protoLoader(
    'lucide-copy-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/copy'),
    false
  ),
  'lucide-pencil-icon': protoLoader(
    'lucide-pencil-icon',
    () => import('@proto.ui/prototypes-lucide/icons/pencil'),
    false
  ),
  'lucide-share-icon': protoLoader(
    'lucide-share-icon',
    () => import('@proto.ui/prototypes-lucide/icons/share'),
    false
  ),
  'lucide-archive-icon': protoLoader(
    'lucide-archive-icon',
    () => import('@proto.ui/prototypes-lucide/icons/archive'),
    false
  ),
  'lucide-trash-icon': protoLoader(
    'lucide-trash-icon',
    () => import('@proto.ui/prototypes-lucide/icons/trash'),
    false
  ),
  'lucide-scissors-icon': protoLoader(
    'lucide-scissors-icon',
    () => import('@proto.ui/prototypes-lucide/icons/scissors'),
    false
  ),
  'lucide-bold-icon': protoLoader(
    'lucide-bold-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/bold'),
    false
  ),
  'lucide-italic-icon': protoLoader(
    'lucide-italic-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/italic'),
    false
  ),
  'lucide-underline-icon': protoLoader(
    'lucide-underline-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/underline'),
    false
  ),
  'lucide-strikethrough-icon': protoLoader(
    'lucide-strikethrough-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/strikethrough'),
    false
  ),
  'lucide-icon': protoLoader(
    'lucide-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icon/index'),
    false
  ),
  'lucide-arrow-right-icon': protoLoader(
    'lucide-arrow-right-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/arrow-right'),
    false
  ),
  'lucide-search-icon': protoLoader(
    'lucide-search-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/search'),
    false
  ),
  'lucide-list-icon': protoLoader(
    'lucide-list-icon',
    () => import('@proto.ui/prototypes-lucide/icons/list'),
    false
  ),
  'lucide-chevron-down-icon': protoLoader(
    'lucide-chevron-down-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/chevron-down'),
    false
  ),
  'lucide-chevron-up-icon': protoLoader(
    'lucide-chevron-up-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/chevron-up'),
    false
  ),
  'lucide-chevron-left-icon': protoLoader(
    'lucide-chevron-left-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/chevron-left'),
    false
  ),
  'lucide-chevron-right-icon': protoLoader(
    'lucide-chevron-right-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/chevron-right'),
    false
  ),
  'lucide-x-icon': protoLoader(
    'lucide-x-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/x'),
    false
  ),
  'lucide-star-icon': protoLoader(
    'lucide-star-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/star'),
    false
  ),
  'lucide-plus-icon': protoLoader(
    'lucide-plus-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/plus'),
    false
  ),
  'lucide-minus-icon': protoLoader(
    'lucide-minus-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/minus'),
    false
  ),
  'lucide-arrow-left-icon': protoLoader(
    'lucide-arrow-left-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/arrow-left'),
    false
  ),
  'lucide-arrow-up-icon': protoLoader(
    'lucide-arrow-up-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/arrow-up'),
    false
  ),
  'lucide-arrow-down-icon': protoLoader(
    'lucide-arrow-down-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/arrow-down'),
    false
  ),
  'lucide-sparkles-icon': protoLoader(
    'lucide-sparkles-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/sparkles'),
    false
  ),
  'lucide-send-horizontal-icon': protoLoader(
    'lucide-send-horizontal-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/send-horizontal'),
    false
  ),
  'lucide-rotate-ccw-icon': protoLoader(
    'lucide-rotate-ccw-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/rotate-ccw'),
    false
  ),
  'lucide-circle-icon': protoLoader(
    'lucide-circle-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/circle'),
    false
  ),
  'lucide-circle-dot-icon': protoLoader(
    'lucide-circle-dot-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/circle-dot'),
    false
  ),
  'lucide-circle-check-icon': protoLoader(
    'lucide-circle-check-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/circle-check'),
    false
  ),
  'lucide-layout-grid-icon': protoLoader(
    'lucide-layout-grid-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/layout-grid'),
    false
  ),
  'lucide-calendar-icon': protoLoader(
    'lucide-calendar-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/calendar'),
    false
  ),
  'lucide-chart-bar-icon': protoLoader(
    'lucide-chart-bar-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/chart-bar'),
    false
  ),
  'lucide-ellipsis-icon': protoLoader(
    'lucide-ellipsis-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/ellipsis'),
    false
  ),
  'lucide-external-link-icon': protoLoader(
    'lucide-external-link-icon',
    () => import('../../../../../packages/prototypes/lucide/src/icons/external-link'),
    false
  ),
};

/**
 * 自动注册：扫描所有 *.demo.proto.ts
 */
const autoModuleLoaders =
  (import.meta as ImportMetaWithGlob).glob?.('../../content/**/*.demo.proto.ts') ?? {};
const autoPrototypeModules: Record<string, PrototypeModuleLoader> = {};

for (const [path, loader] of Object.entries(autoModuleLoaders)) {
  const id = getPrototypeIdFromPath(path);
  if (!id) continue;
  if (manualPrototypeModules[id] || autoPrototypeModules[id]) {
    throw new Error(
      `[PrototypePreviewer] 原型 ID 冲突: "${id}"。\n` +
        `请确保 *.demo.proto.ts 文件名唯一，且不与手动注册重复。\n` +
        `冲突文件: ${path}`
    );
  }

  autoPrototypeModules[id] = async () => {
    const mod = await (loader as PrototypeModuleLoader)();
    if (!mod?.default) {
      throw new Error(
        `[PrototypePreviewer] 原型模块 "${path}" 缺少默认导出。\n` +
          `请使用 default export 导出一个 Prototype。`
      );
    }
    registerPrototype(id, mod.default);
  };
}

/**
 * 原型模块注册表（自动 + 手动）
 * key: prototypeId
 * value: 动态导入函数
 */
export const prototypeModules: Record<string, PrototypeModuleLoader> = {
  ...autoPrototypeModules,
  ...manualPrototypeModules,
};

type PrototypeLoad = {
  loader: PrototypeModuleLoader;
  promise: Promise<boolean>;
  prototype?: ReturnType<typeof findRegisteredPrototype>;
};
const prototypeLoads = new Map<string, PrototypeLoad>();

/**
 * 动态加载并注册原型
 * @param prototypeId 原型 ID
 * @returns 加载成功返回 true，失败抛出错误
 */
export async function loadPrototype(prototypeId: string): Promise<boolean> {
  const loader = prototypeModules[prototypeId];

  if (!loader) {
    throw new Error(
      `[PrototypePreviewer] 未找到原型 "${prototypeId}" 的加载器。\n` +
        `可用的原型: ${Object.keys(prototypeModules).join(', ')}\n` +
        `请创建对应的 *.demo.proto.ts 文件，或在 prototype-modules.ts 中手动注册。`
    );
  }

  const current = prototypeLoads.get(prototypeId);
  if (
    current &&
    (!current.prototype ||
      (current.loader === loader && findRegisteredPrototype(prototypeId) === current.prototype))
  )
    return current.promise;

  const load: PrototypeLoad = {
    loader,
    promise: Promise.resolve()
      .then(loader)
      .then((mod) => {
        if (mod?.default) registerPrototype(prototypeId, mod.default);
        load.prototype = findRegisteredPrototype(prototypeId);
        if (!load.prototype) prototypeLoads.delete(prototypeId);
        return true;
      })
      .catch((err) => {
        prototypeLoads.delete(prototypeId);
        throw new Error(
          `[PrototypePreviewer] 加载原型模块 "${prototypeId}" 失败: ${(err as any)?.message || err}`
        );
      }),
  };
  prototypeLoads.set(prototypeId, load);
  return load.promise;
}

/**
 * 批量加载原型
 * @param prototypeIds 原型 ID 列表
 */
export async function loadPrototypes(prototypeIds: string[]): Promise<void> {
  await Promise.all(prototypeIds.map((id) => loadPrototype(id)));
}

/**
 * 获取所有可用的原型 ID
 */
export function getAvailablePrototypes(): string[] {
  return Object.keys(prototypeModules);
}
