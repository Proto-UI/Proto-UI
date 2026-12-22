import type { PublicRuntimeId } from './PrototypePreviewer/runtimes/ids';
import type {
  CodeExampleFile,
  CodeExamplesByHost,
  CodeExampleProps,
  CodeExampleTargetMapping,
  PrototypeUsageDefinition,
  PrototypeUsageHostSource,
} from './code-example-types';

type Locale = 'zh-cn' | 'en';

export interface BuiltPrototypeUsage {
  files: CodeExamplesByHost;
  commands: NonNullable<CodeExampleProps['commands']>;
  mappings: NonNullable<CodeExampleProps['mappings']>;
  guidance: NonNullable<CodeExampleProps['guidance']>;
  pendingHosts: NonNullable<CodeExampleProps['pendingHosts']>;
  layout: 'browser';
  labels: NonNullable<CodeExampleProps['labels']>;
}

function appFileHint(h: PrototypeUsageHostSource, file: CodeExampleFile, locale: Locale): string {
  if (file.hint) return file.hint;
  const zh = locale === 'zh-cn';
  if (file.name === 'src/main.ts') {
    return zh
      ? `应用入口：导入一次生成的样式表并加载本地封装 \`${h.facadeImport}\`，注册自定义元素 \`<${h.elementTag}>\`。`
      : `Application entry: imports the generated stylesheet once and loads \`${h.facadeImport}\`, registering \`<${h.elementTag}>\`.`;
  }
  if (file.lang === 'html') {
    return zh
      ? `页面标记：直接使用自定义元素 \`<${h.elementTag}>\`，通过属性传入原型输入；脚本入口引用上方的模块文件。`
      : `Page markup: uses \`<${h.elementTag}>\` with prototype inputs as attributes and loads the module entry above.`;
  }
  if (file.lang === 'css') {
    return zh
      ? `应用自有样式：Base 原型不绑定默认视觉预设，这里用普通 CSS 类定义示例布局、边框与禁用外观。`
      : `Application-owned CSS: Base prototypes do not impose a visual preset, so plain classes style example layout, borders, and disabled appearance.`;
  }
  if (h.host === 'react') {
    return zh
      ? `React 应用代码：从本地封装 \`${h.facadeImport}\` 导入 \`${h.targetExport}\`，以 JSX 属性传入原型 props，并使用 React 事件监听（如 \`onClick\`）。`
      : `React app code: imports \`${h.targetExport}\` from \`${h.facadeImport}\`, passing prototype props as JSX attributes and handling React events such as \`onClick\`.`;
  }
  if (h.host === 'vue') {
    return zh
      ? `Vue 3 应用代码：从本地封装 \`${h.facadeImport}\` 导入 \`${h.targetExport}\`，在模板中绑定 props（如 \`variant\` / \`:disabled\`）与事件。`
      : `Vue 3 app code: imports \`${h.targetExport}\` from \`${h.facadeImport}\` and binds props (\`variant\`, \`:disabled\`) and events in the template.`;
  }
  return zh
    ? `Vue 2.6 应用代码：从本地封装 \`${h.facadeImport}\` 导入并注册 \`${h.targetExport}\`，在模板中绑定属性与事件。`
    : `Vue 2.6 app code: imports and registers \`${h.targetExport}\` from \`${h.facadeImport}\` and binds attributes and events in the template.`;
}

function hostGuidance(
  h: PrototypeUsageHostSource,
  version: string,
  preset: PrototypeUsageDefinition['stylePreset'],
  locale: Locale
): string {
  const zh = locale === 'zh-cn';
  let base: string;
  if (h.host === 'wc') {
    base = zh
      ? `适用于带打包器的 Web 应用：在 \`src/main.ts\` 中加载一次 \`./styles/proto-ui-style.css\` 与 \`${h.facadeImport}\`，再在 HTML 中使用 \`<${h.elementTag}>\`；需要传复杂对象时使用 \`@proto.ui/adapter-web-component\` 的 \`setElementProps\`。`
      : `For bundled web apps: load \`./styles/proto-ui-style.css\` and \`${h.facadeImport}\` once in \`src/main.ts\`, then render \`<${h.elementTag}>\` in HTML. Pass rich objects with \`setElementProps\` from \`@proto.ui/adapter-web-component\`.`;
  } else if (h.host === 'react') {
    base = zh
      ? `导入路径 \`${h.facadeImport}\` 相对于 \`src/\` 目录指向 \`${h.facadePath}\`；props、事件与 \`ref\` 按 React 组件惯例传入。`
      : `\`${h.facadeImport}\` resolves from \`src/\` to \`${h.facadePath}\`. Props, events, and \`ref\` follow normal React conventions.`;
  } else if (h.host === 'vue') {
    base = zh
      ? `导入路径 \`${h.facadeImport}\` 相对于 \`src/\` 目录指向 \`${h.facadePath}\`；使用 Vue 3 SFC（\`<script setup>\`）与模板事件语法。`
      : `\`${h.facadeImport}\` resolves from \`src/\` to \`${h.facadePath}\`. Use a Vue 3 SFC (\`<script setup>\`) with template bindings.`;
  } else {
    base = zh
      ? `需要 Vue \`>=2.6.0 <2.7\`。导入路径 \`${h.facadeImport}\` 相对于 \`src/\` 目录指向 \`${h.facadePath}\`；使用组件选项注册（非 \`<script setup>\`）。`
      : `Requires Vue \`>=2.6.0 <2.7\`. \`${h.facadeImport}\` resolves from \`src/\` to \`${h.facadePath}\`. Register with component options (not \`<script setup>\`).`;
  }
  if (preset === 'brutalist') {
    base += zh
      ? ` Brutalist 组件要求 \`proto-ui/config.json\` 的样式预设为 \`brutalist\`（初始化时用 \`npx @proto.ui/cli@${version} init --prototypes brutalist\`，或关闭预设后自行提供完整 token）。`
      : ` Brutalist components require the \`brutalist\` preset in \`proto-ui/config.json\` (initialize with \`npx @proto.ui/cli@${version} init --prototypes brutalist\`, or disable presets and supply the full token set).`;
  }
  return base;
}

function buildTargetMapping(
  def: PrototypeUsageDefinition,
  h: PrototypeUsageHostSource,
  version: string,
  locale: Locale
): CodeExampleTargetMapping {
  const zh = locale === 'zh-cn';
  const exportPhrase = h.elementTag
    ? zh
      ? `导出自定义元素注册项 \`${h.targetExport}\`（标签 \`<${h.elementTag}>\`）`
      : `exports \`${h.targetExport}\` (registering \`<${h.elementTag}>\`)`
    : zh
      ? `导出组件 \`${h.targetExport}\``
      : `exports ${h.targetExport}`;

  const summary = zh
    ? `同一份 \`${def.prototypeFileName}\` 默认导出原型定义，包入口 \`${def.packageImport}\` 以 \`${def.prototypeExport}\` 命名导出它。运行 \`npx @proto.ui/cli@${version} add ${h.host} ${def.cliComponent}\` 后，CLI 安装原型与 \`${h.adapterPackage}\` 并生成 \`${h.facadePath}\`，其中用 \`${h.adapterFactory}\` 把 \`${def.prototypeExport}\` 适配为 ${h.targetLabel} 入口（${exportPhrase}）。点选上方任意文件步骤可在下方文件树中直接对照。`
    : `\`${def.prototypeFileName}\` default-exports the prototype definition, and \`${def.packageImport}\` re-exports it as \`${def.prototypeExport}\`. Running \`npx @proto.ui/cli@${version} add ${h.host} ${def.cliComponent}\` installs the prototype and \`${h.adapterPackage}\` and writes \`${h.facadePath}\`, which calls \`${h.adapterFactory}\` to adapt \`${def.prototypeExport}\` for ${h.targetLabel} and ${exportPhrase}. Select any file step above to inspect it in the file list below.`;

  return {
    title: `${def.prototypeFileName} → ${h.targetLabel}`,
    summary,
    sourceHref: def.prototypeSourceHref,
    steps: [
      {
        label: zh ? '原型源码' : 'Proto source',
        value: def.prototypeFileName,
        fileName: def.prototypeFileName,
      },
      {
        label: zh ? 'CLI + Adapter' : 'CLI + Adapter',
        value: `${h.adapterPackage} (${h.adapterFactory})`,
      },
      {
        label: zh ? '本地封装' : 'Local facade',
        value: h.facadePath,
        fileName: h.facadePath,
      },
      {
        label: zh ? '应用文件' : 'App file',
        value: h.appFiles[0]!.name,
        fileName: h.appFiles[0]!.name,
      },
    ],
    concepts: [
      { slug: 'prototype', label: zh ? 'Prototype（原型）' : 'Prototype' },
      { slug: 'adapter', label: zh ? 'Adapter（适配器）' : 'Adapter' },
      { slug: 'host', label: zh ? 'Host（宿主）' : 'Host' },
    ],
  };
}

export function buildPrototypeUsage(
  def: PrototypeUsageDefinition,
  locale: Locale
): BuiltPrototypeUsage {
  const zh = locale === 'zh-cn';
  const version = def.cliVersion ?? '0.3.0';
  const files: CodeExamplesByHost = {};
  const commands: NonNullable<CodeExampleProps['commands']> = {};
  const mappings: NonNullable<CodeExampleProps['mappings']> = {};
  const guidance: NonNullable<CodeExampleProps['guidance']> = {};
  const defineLineIndex = def.prototypeCode
    .split('\n')
    .findIndex((line) => line.includes('definePrototype({'));
  const defineLine = defineLineIndex >= 0 ? String(defineLineIndex + 1) : undefined;

  for (const h of def.hosts) {
    const appFiles = h.appFiles.map((file) => ({ ...file, hint: appFileHint(h, file, locale) }));
    const facadeFile: CodeExampleFile = {
      name: h.facadePath,
      lang: 'typescript',
      code: h.facadeCode,
      hint: zh
        ? `CLI 生成的本地封装（请勿手改）：调用 \`${h.adapterPackage}\` 的 \`${h.adapterFactory}\` 绑定原型导出 \`${def.prototypeExport}\`，产出 \`${h.targetExport}\`。切换上方目标页签可对比不同 Adapter 的生成结果。`
        : `Generated by the CLI (do not edit): binds prototype export \`${def.prototypeExport}\` through \`${h.adapterFactory}\` from \`${h.adapterPackage}\` to produce \`${h.targetExport}\`. Switch target tabs above to compare adapters.`,
    };
    const sourceFile: CodeExampleFile = {
      name: def.prototypeFileName,
      lang: 'typescript',
      code: def.prototypeCode,
      highlightLines: defineLine,
      hint: zh
        ? `共享原型源码（仓库路径 \`${def.prototypeSourcePath}\`）：声明 props、状态、事件、组合与样式规则，与目标框架无关；默认导出定义。四个目标页签中这份源码完全相同。`
        : `Shared prototype source (repo path \`${def.prototypeSourcePath}\`): declares props, state, events, composition, and style rules independently of any framework and default-exports the definition. Identical across all four target tabs.`,
    };
    files[h.host] = [...appFiles, facadeFile, sourceFile];
    commands[h.host] = {
      label: zh ? '终端' : 'Terminal',
      code: `npx @proto.ui/cli@${version} add ${h.host} ${def.cliComponent}`,
    };
    mappings[h.host] = buildTargetMapping(def, h, version, locale);
    guidance[h.host] = hostGuidance(h, version, def.stylePreset, locale);
  }

  const pendingHosts: NonNullable<CodeExampleProps['pendingHosts']> = [
    {
      id: 'gpui',
      label: 'GPUI',
      message: zh
        ? 'WIP。Compiler 已有 GPUI 编译目标与原型编译验证，但公开应用接入尚不是已发布的官方 Adapter，也没有稳定 CLI add 路径，因此不编造本地封装文件。'
        : 'WIP. The compiler has a GPUI target and prototype compilation checks, but there is no published official Adapter or stable CLI add path yet, so no local facade files are invented here.',
    },
    {
      id: 'qt',
      label: 'Qt',
      message: zh
        ? 'WIP。Qt 已列为编译目标，但当前 profile 尚未实现，编译会明确拒绝；不提供 CLI add 命令或伪造代码。'
        : 'WIP. Qt is listed as a compile target, but its profile is not implemented and compilation rejects it; no CLI add command or sample files are invented.',
    },
    {
      id: 'flutter',
      label: 'Flutter',
      message: zh
        ? 'WIP。Flutter 已列为编译目标，但当前 profile 尚未实现，编译会明确拒绝；不提供 CLI add 命令或伪造代码。'
        : 'WIP. Flutter is listed as a compile target, but its profile is not implemented and compilation rejects it; no CLI add command or sample files are invented.',
    },
  ];

  return {
    files,
    commands,
    mappings,
    guidance,
    pendingHosts,
    layout: 'browser',
    labels: {
      install: zh ? '安装命令' : 'Install command',
      usage: zh ? '用法文件' : 'Usage files',
      copy: zh ? '复制' : 'Copy',
      pending: zh ? '开发中' : 'WIP',
      overflow: zh ? '横向滚动查看所有目标 →' : 'Scroll to see all targets →',
      files: zh ? '相关文件' : 'Files',
      mapping: zh ? '原型到目标映射' : 'Source-to-target mapping',
      sourceLink: zh ? '在 GitHub 查看原型源码 ↗' : 'View prototype source on GitHub ↗',
    },
  };
}
