#!/usr/bin/env node

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import ts from 'typescript';
import {
  factory as f,
  numberExpression,
  printSourceFile,
} from '../../../cli/src/services/emission/typescript-printer.ts';

const require = createRequire(import.meta.url);
const defaultPkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const GENERATOR_REL = 'packages/prototypes/lucide/scripts/generate-icons.mjs';
export const GENERATE_COMMAND = 'pnpm --filter @proto.ui/prototypes-lucide run generate:icons';
export const CHECK_COMMAND = 'pnpm --filter @proto.ui/prototypes-lucide run check:icons';

export const LUCIDE_LAYOUT = Object.freeze({
  generatedDir: 'src/generated',
  iconDir: 'src/icons',
  shapeDir: 'src/shapes',
  dataIconsDir: 'data/icons',
  dataManifest: 'data/manifest.json',
});

// Former aggregate locations replaced by src/generated/*; never emitted again.
export const RETIRED_REL_PATHS = Object.freeze([
  'src/icon/icons.generated.ts',
  'src/icons/index.generated.ts',
  'src/loaders.generated.ts',
  'src/manifest.generated.ts',
  'src/snippets.generated.ts',
]);

const WRITE_CONCURRENCY = 16;

const SUPPORTED_TAGS = new Set([
  'path',
  'circle',
  'line',
  'rect',
  'polyline',
  'ellipse',
  'polygon',
]);

class UsageError extends Error {}

export function compareCodepoint(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toPosix(rel) {
  return rel.split(path.sep).join('/');
}

const { SyntaxKind: k, NodeFlags } = ts;
const id = f.createIdentifier;
const ref = (name, args) => f.createTypeReferenceNode(name, args);
const stringType = () => f.createKeywordTypeNode(k.StringKeyword);
const exported = () => [f.createModifier(k.ExportKeyword)];
const asConst = (value) => f.createAsExpression(value, ref('const'));
const str = (value) => ts.setEmitFlags(f.createStringLiteral(value), ts.EmitFlags.NoAsciiEscaping);
const param = (name, type, initial) =>
  f.createParameterDeclaration(undefined, undefined, name, undefined, type, initial);
const field = (name, type) => f.createPropertySignature(undefined, name, undefined, type);
const member = (name, key) => f.createPropertyAccessExpression(id(name), key);
const at = (name, key) => f.createElementAccessExpression(id(name), key);
const call = (fn, args) => f.createCallExpression(fn, undefined, args);
const binary = (left, operator, right) => f.createBinaryExpression(left, operator, right);
const returnValue = f.createReturnStatement;

function declareConst(name, initializer, type, isExported = true) {
  return f.createVariableStatement(
    isExported ? exported() : undefined,
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(name, undefined, type, initializer)],
      NodeFlags.Const
    )
  );
}

function fn(name, parameters, body, type, typeParameters, isExported = true) {
  return f.createFunctionDeclaration(
    isExported ? exported() : undefined,
    undefined,
    name,
    typeParameters,
    parameters,
    type,
    f.createBlock(body, true)
  );
}

function arrow(parameters, body) {
  return f.createArrowFunction(
    undefined,
    undefined,
    parameters,
    undefined,
    f.createToken(k.EqualsGreaterThanToken),
    body
  );
}

function imports(path, names, typeOnly = false) {
  return f.createImportDeclaration(
    undefined,
    f.createImportClause(
      typeOnly ? k.TypeKeyword : undefined,
      undefined,
      f.createNamedImports(
        names.map((name) =>
          typeof name === 'string' ? f.createImportSpecifier(false, undefined, id(name)) : name
        )
      )
    ),
    str(path)
  );
}

function namedExports(specifiers, path, typeOnly = false) {
  return f.createExportDeclaration(
    undefined,
    typeOnly,
    f.createNamedExports(
      specifiers.map((item) =>
        typeof item === 'string' ? f.createExportSpecifier(false, undefined, item) : item
      )
    ),
    path === undefined ? undefined : str(path)
  );
}

// The formatter preserves blank lines between sections. Each section, including the
// comment-only header, is an independently printed list of TypeScript statements.
function section(statements) {
  return printSourceFile(
    f.createSourceFile(statements, f.createToken(k.EndOfFileToken), NodeFlags.None)
  );
}

function buildHeader(upstream) {
  const anchor = f.createNotEmittedStatement(f.createEmptyStatement());
  for (const line of [
    ' AUTO-GENERATED FILE. DO NOT EDIT.',
    ` Source: ${upstream.name}@${upstream.version} icon-nodes.json (license ${upstream.license}) + icons.config.json`,
    ` Command: ${GENERATE_COMMAND}`,
  ]) {
    ts.addSyntheticLeadingComment(anchor, k.SingleLineCommentTrivia, line, true);
  }
  return section([anchor]);
}

function printModule(header, ...groups) {
  return [header, ...groups.map(section)].join('\n');
}

function dataLiteral(value) {
  if (typeof value === 'string') return str(value);
  if (typeof value === 'number') return numberExpression(value);
  if (value === null) return f.createNull();
  if (typeof value === 'boolean') return value ? f.createTrue() : f.createFalse();
  if (value === undefined) return id('undefined');
  if (Array.isArray(value)) return f.createArrayLiteralExpression(value.map(dataLiteral));
  return f.createObjectLiteralExpression(
    Object.entries(value).map(([key, item]) =>
      f.createPropertyAssignment(str(key), dataLiteral(item))
    )
  );
}

function shapeBody(nodes, iconName) {
  const calls = nodes.map(([tag, rawAttrs]) => {
    if (!SUPPORTED_TAGS.has(tag)) {
      throw new Error(
        `Icon '${iconName}' uses unsupported svg tag '${tag}'. Extend renderer.svg.* before generating this icon.`
      );
    }
    const attrs = {};
    for (const [key, value] of Object.entries(rawAttrs ?? {})) {
      const prop = key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      const normalized = typeof value === 'string' ? value.trim() : value;
      attrs[prop] =
        typeof normalized === 'string' && /^-?\d+(\.\d+)?$/.test(normalized)
          ? Number(normalized)
          : normalized;
    }
    const props = Object.entries(attrs).map(([key, value]) =>
      f.createPropertyAssignment(key, dataLiteral(value))
    );
    return call(member('svg', tag), [f.createObjectLiteralExpression(props)]);
  });
  if (!calls.length) {
    throw new Error(`Icon '${iconName}' has no drawable nodes in lucide-static icon-nodes.json.`);
  }
  return calls.length === 1 ? calls[0] : f.createArrayLiteralExpression(calls, true);
}

function toPascalCase(value) {
  const chunks = value.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  return chunks.map((chunk) => chunk[0].toUpperCase() + chunk.slice(1)).join('');
}

function toConstCase(value) {
  return value
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toUpperCase();
}

export function normalizeIconNames(configuredIcons, nodeMap) {
  const raw =
    configuredIcons === 'all'
      ? Object.keys(nodeMap)
      : Array.isArray(configuredIcons)
        ? [...configuredIcons]
        : null;

  if (!raw || raw.length === 0) {
    throw new Error(
      'icons.config.json must provide "icons": "all" or a non-empty icon name array.'
    );
  }

  const seen = new Set();
  for (const name of raw) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error(`icons.config.json contains invalid icon name: ${JSON.stringify(name)}`);
    }
    if (seen.has(name)) {
      throw new Error(`icons.config.json contains duplicate icon name: ${JSON.stringify(name)}`);
    }
    if (!nodeMap[name]) {
      throw new Error(`Icon '${name}' not found in lucide-static icon-nodes.json.`);
    }
    seen.add(name);
  }
  return [...raw].sort(compareCodepoint);
}

function createIconModules(iconName, nodes, header) {
  const pascal = toPascalCase(iconName);
  const shapeFactory = `LUCIDE_${toConstCase(iconName)}_SHAPE_FACTORY`;
  const prototype = `lucide${pascal}Icon`;
  const shapeDeclarations = [
    declareConst('LUCIDE_ICON_NAME', asConst(str(iconName))),
    declareConst(
      shapeFactory,
      arrow([param('svg')], shapeBody(nodes, iconName)),
      ref('LucideShapeFactory')
    ),
  ];
  const icon = printModule(
    header,
    [
      imports('../icon/fixed', ['createLucideFixedIcon']),
      imports('../icon/contracts', ['LucideShapeFactory', 'SvgRendererHandle'], true),
      imports('../icon/render', [
        'renderLucideShape',
        f.createImportSpecifier(true, undefined, id('RenderLucideShapeOptions')),
      ]),
    ],
    shapeDeclarations,
    [
      fn(
        `renderLucide${pascal}Icon`,
        [
          param('renderer', ref('SvgRendererHandle')),
          param('options', ref('RenderLucideShapeOptions'), f.createObjectLiteralExpression()),
        ],
        [
          returnValue(
            call(id('renderLucideShape'), [id('renderer'), id(shapeFactory), id('options')])
          ),
        ]
      ),
    ],
    [
      declareConst(
        'fixed',
        call(id('createLucideFixedIcon'), [
          f.createObjectLiteralExpression(
            [
              f.createPropertyAssignment('asHookName', str(`as-lucide-${iconName}-icon`)),
              f.createPropertyAssignment('prototypeName', str(`lucide-${iconName}-icon`)),
              f.createPropertyAssignment('shapeFactory', id(shapeFactory)),
            ],
            true
          ),
        ]),
        undefined,
        false
      ),
    ],
    [
      declareConst(`asLucide${pascal}Icon`, member('fixed', 'asHook')),
      declareConst(prototype, member('fixed', 'prototype')),
      f.createExportAssignment(undefined, false, id(prototype)),
    ]
  );
  const shape = printModule(
    header,
    [imports('../icon/contracts', ['LucideShapeFactory'], true)],
    shapeDeclarations,
    [f.createExportAssignment(undefined, false, id(shapeFactory))]
  );
  return { icon, shape };
}

function scanEntries(collection, statements) {
  return f.createForStatement(
    f.createVariableDeclarationList(
      [f.createVariableDeclaration('index', undefined, undefined, f.createNumericLiteral(0))],
      NodeFlags.Let
    ),
    binary(id('index'), k.LessThanToken, member(collection, 'length')),
    binary(id('index'), k.PlusEqualsToken, f.createNumericLiteral(1)),
    f.createBlock(statements, true)
  );
}

function createIconNamesSource(iconNames, header) {
  const names = 'LUCIDE_ICON_NAMES';
  return printModule(
    header,
    [declareConst(names, asConst(f.createArrayLiteralExpression(iconNames.map(str), true)))],
    [
      f.createTypeAliasDeclaration(
        exported(),
        'LucideIconName',
        undefined,
        f.createIndexedAccessTypeNode(
          f.createParenthesizedType(f.createTypeQueryNode(id(names))),
          f.createKeywordTypeNode(k.NumberKeyword)
        )
      ),
    ],
    [
      fn(
        'isLucideIconName',
        [param('value', stringType())],
        [
          scanEntries(names, [
            ts.setEmitFlags(
              f.createIfStatement(
                binary(at(names, id('index')), k.EqualsEqualsEqualsToken, id('value')),
                returnValue(f.createTrue())
              ),
              ts.EmitFlags.SingleLine
            ),
          ]),
          returnValue(f.createFalse()),
        ],
        f.createTypePredicateNode(undefined, 'value', ref('LucideIconName'))
      ),
    ]
  );
}

// Pure metadata literals: zero runtime value imports, zero helper functions.
function createManifestSource(iconNames, upstream, header) {
  const entryType = 'LucideIconManifestEntry';
  const entries = iconNames.map((name) => {
    const pascal = toPascalCase(name);
    return f.createObjectLiteralExpression([
      f.createPropertyAssignment('name', str(name)),
      f.createPropertyAssignment('importPath', str(`@proto.ui/prototypes-lucide/icons/${name}`)),
      f.createPropertyAssignment('asHookExport', str(`asLucide${pascal}Icon`)),
      f.createPropertyAssignment('prototypeExport', str(`lucide${pascal}Icon`)),
      f.createPropertyAssignment('renderExport', str(`renderLucide${pascal}Icon`)),
    ]);
  });
  return printModule(
    header,
    [imports('./icon-names', ['LucideIconName'], true)],
    [
      declareConst('LUCIDE_UPSTREAM_PACKAGE', dataLiteral(upstream.name)),
      declareConst('LUCIDE_UPSTREAM_VERSION', dataLiteral(upstream.version)),
      declareConst('LUCIDE_UPSTREAM_LICENSE', dataLiteral(upstream.license)),
    ],
    [
      f.createInterfaceDeclaration(exported(), entryType, undefined, undefined, [
        field('name', ref('LucideIconName')),
        field('importPath', stringType()),
        field('asHookExport', stringType()),
        field('prototypeExport', stringType()),
        field('renderExport', stringType()),
      ]),
    ],
    [
      declareConst(
        'LUCIDE_ICON_MANIFEST',
        f.createSatisfiesExpression(
          asConst(f.createArrayLiteralExpression(entries, true)),
          f.createTypeOperatorNode(k.ReadonlyKeyword, f.createArrayTypeNode(ref(entryType)))
        )
      ),
    ],
    [
      declareConst(
        'LUCIDE_ICON_MANIFEST_MAP',
        f.createObjectLiteralExpression(
          iconNames.map((name, index) => f.createPropertyAssignment(str(name), entries[index])),
          true
        ),
        ref('Record', [ref('LucideIconName'), ref(entryType)])
      ),
    ]
  );
}

function createIconRegistrySource(iconNames, header) {
  const names = ['LUCIDE_ICON_NAMES', 'isLucideIconName'];
  const dependencies = [
    imports('../icon/contracts', ['LucideShapeFactory'], true),
    imports('./icon-names', names),
    imports('./icon-names', ['LucideIconName'], true),
  ];
  const entries = iconNames.map((name) => {
    const factoryName = `LUCIDE_${toConstCase(name)}_SHAPE_FACTORY`;
    dependencies.push(imports(`../shapes/${name}`, [factoryName]));
    return f.createPropertyAssignment(str(name), id(factoryName));
  });
  return printModule(
    header,
    dependencies,
    [namedExports(names), namedExports(['LucideIconName'], undefined, true)],
    [
      declareConst(
        'LUCIDE_ICON_REGISTRY',
        f.createObjectLiteralExpression(entries, true),
        ref('Record', [ref('LucideIconName'), ref('LucideShapeFactory')])
      ),
    ]
  );
}

function createIconExportsSource(iconNames, header) {
  const declarations = iconNames.flatMap((name) => {
    const pascal = toPascalCase(name);
    const constant = toConstCase(name);
    const path = `../icons/${name}`;
    return [
      namedExports(
        [
          f.createExportSpecifier(false, 'default', `lucide${pascal}Icon`),
          `asLucide${pascal}Icon`,
          `renderLucide${pascal}Icon`,
        ],
        path
      ),
      namedExports(
        [
          f.createExportSpecifier(false, 'LUCIDE_ICON_NAME', `LUCIDE_${constant}_ICON_NAME`),
          `LUCIDE_${constant}_SHAPE_FACTORY`,
        ],
        path
      ),
    ];
  });
  return printModule(header, declarations);
}

// These are the two documentation examples returned to callers. Keep interpolation in
// the public helper so its module needs neither a printer nor per-icon example bodies.
function example(parts, ...expressions) {
  return f.createTemplateExpression(
    f.createTemplateHead(parts[0]),
    expressions.map((expression, index) =>
      f.createTemplateSpan(
        expression,
        index === expressions.length - 1
          ? f.createTemplateTail(parts[index + 1])
          : f.createTemplateMiddle(parts[index + 1])
      )
    )
  );
}

function createSnippetsSource(iconNames, header) {
  const pairs = 'LUCIDE_SNIPPET_PAIRS';
  const pascal = id('pascal');
  const name = id('name');
  const render = example`import { renderLucide${pascal}Icon } from '@proto.ui/prototypes-lucide/icons/${name}';

return (renderer) =>
  renderer.el('span', [
    renderLucide${pascal}Icon(renderer, { size: 16, strokeWidth: 2 }),
  ]);`;
  const asHook = example`import { definePrototype } from '@proto.ui/core';
import { asLucide${pascal}Icon, renderLucide${pascal}Icon } from '@proto.ui/prototypes-lucide/icons/${name}';

const iconLikeTrigger = definePrototype({
  name: 'my-trigger',
  setup() {
    asLucide${pascal}Icon();
    return (renderer) => [
      renderer.r.slot(),
      renderLucide${pascal}Icon(renderer, { size: 16 }),
    ];
  },
});`;
  const entries = iconNames.map((name) =>
    f.createArrayLiteralExpression([str(name), str(toPascalCase(name))])
  );
  return printModule(
    header,
    [imports('./icon-names', ['LucideIconName'], true)],
    [
      f.createTypeAliasDeclaration(
        exported(),
        'LucideIconSnippetKind',
        undefined,
        f.createUnionTypeNode([
          f.createLiteralTypeNode(str('asHook')),
          f.createLiteralTypeNode(str('render')),
        ])
      ),
    ],
    [
      f.createInterfaceDeclaration(exported(), 'LucideIconSnippets', undefined, undefined, [
        field('asHook', stringType()),
        field('render', stringType()),
      ]),
    ],
    [declareConst(pairs, asConst(f.createArrayLiteralExpression(entries, true)), undefined, false)],
    [
      fn(
        'pascalForIcon',
        [param('name', stringType())],
        [
          scanEntries(pairs, [
            declareConst('pair', at(pairs, id('index')), undefined, false),
            ts.setEmitFlags(
              f.createIfStatement(
                binary(at('pair', 0), k.EqualsEqualsEqualsToken, id('name')),
                returnValue(at('pair', 1))
              ),
              ts.EmitFlags.SingleLine
            ),
          ]),
          returnValue(id('name')),
        ],
        stringType(),
        undefined,
        false
      ),
    ],
    [
      fn(
        'getLucideIconSnippet',
        [
          param('name', ref('LucideIconName')),
          param('kind', ref('LucideIconSnippetKind'), str('asHook')),
        ],
        [
          declareConst('pascal', call(id('pascalForIcon'), [id('name')]), undefined, false),
          f.createIfStatement(
            binary(id('kind'), k.EqualsEqualsEqualsToken, str('render')),
            f.createBlock([returnValue(render)], true)
          ),
          returnValue(asHook),
        ],
        stringType()
      ),
    ]
  );
}

function createLoadersSource(iconNames, header) {
  function loaderGroups(directory, prefix, table) {
    const moduleMap = `${prefix}ModuleMap`;
    const lookup = (key) => f.createIndexedAccessTypeNode(ref(moduleMap), ref(key));
    const promise = (key) => ref('Promise', [lookup(key)]);
    const modules = [];
    const loaders = [];
    for (const name of iconNames) {
      const path = `../${directory}/${name}`;
      const type = f.createImportTypeNode(
        f.createLiteralTypeNode(str(path)),
        undefined,
        undefined,
        undefined,
        true
      );
      modules.push(field(str(name), type));
      loaders.push(
        f.createPropertyAssignment(
          str(name),
          arrow([], call(f.createToken(k.ImportKeyword), [str(path)]))
        )
      );
    }
    const index = f.createMappedTypeNode(
      undefined,
      f.createTypeParameterDeclaration(undefined, 'K', ref('LucideIconName')),
      undefined,
      undefined,
      f.createFunctionTypeNode(undefined, [], promise('K')),
      undefined
    );
    return [
      [
        f.createTypeAliasDeclaration(
          exported(),
          moduleMap,
          undefined,
          f.createTypeLiteralNode(modules)
        ),
      ],
      [
        f.createTypeAliasDeclaration(
          exported(),
          `${prefix}Module`,
          undefined,
          lookup('LucideIconName')
        ),
      ],
      [declareConst(table, f.createObjectLiteralExpression(loaders, true), index, false)],
      [
        fn(
          `load${prefix}`,
          [param('name', ref('N'))],
          [returnValue(call(at(table, id('name')), []))],
          promise('N'),
          [f.createTypeParameterDeclaration(undefined, 'N', ref('LucideIconName'))]
        ),
      ],
    ];
  }
  return printModule(
    header,
    [imports('./icon-names', ['LucideIconName'], true)],
    ...loaderGroups('icons', 'LucideIcon', 'LUCIDE_ICON_LOADERS'),
    ...loaderGroups('shapes', 'LucideIconShape', 'LUCIDE_ICON_SHAPE_LOADERS')
  );
}

function createDataManifestSource(iconNames, upstream, iconNodesSha256) {
  return JSON.stringify(
    {
      generated: true,
      generator: GENERATOR_REL,
      command: GENERATE_COMMAND,
      checkCommand: CHECK_COMMAND,
      source: {
        package: upstream.name,
        version: upstream.version,
        license: upstream.license,
        iconNodesSha256,
        config: 'icons.config.json',
      },
      count: iconNames.length,
      icons: iconNames,
      exports: {
        icon: './icons/*',
        all: './all',
        manifest: './manifest',
        loaders: './loaders',
        snippets: './snippets',
      },
      layout: {
        generatedDir: LUCIDE_LAYOUT.generatedDir,
        perIconModulesDir: LUCIDE_LAYOUT.iconDir,
        shapeModulesDir: LUCIDE_LAYOUT.shapeDir,
      },
    },
    null,
    2
  );
}

// Pure, deterministic computation of every generated file. Never touches the filesystem.
export async function computeLucideGeneratedOutputs({
  config,
  nodeMap,
  upstream,
  iconNodesSha256,
  prettierConfig = {},
}) {
  if (!upstream || typeof upstream.version !== 'string' || !upstream.version) {
    throw new Error('upstream package metadata with an exact version is required');
  }
  const iconNames = normalizeIconNames(config?.icons, nodeMap);
  const header = buildHeader(upstream);

  const rawTasks = [];
  for (const iconName of iconNames) {
    const nodes = nodeMap[iconName];
    const { icon, shape } = createIconModules(iconName, nodes, header);
    rawTasks.push(
      {
        relPath: `${LUCIDE_LAYOUT.iconDir}/${iconName}.ts`,
        source: icon,
        parser: 'typescript',
      },
      {
        relPath: `${LUCIDE_LAYOUT.shapeDir}/${iconName}.ts`,
        source: shape,
        parser: 'typescript',
      },
      {
        relPath: `${LUCIDE_LAYOUT.dataIconsDir}/${iconName}.json`,
        compactJson: true,
        source: JSON.stringify({
          generated: true,
          name: iconName,
          sourceVersion: `${upstream.name}@${upstream.version}`,
          license: upstream.license,
          command: GENERATE_COMMAND,
          nodes,
        }),
        parser: 'json',
      }
    );
  }

  rawTasks.push(
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/icon-names.ts`,
      source: createIconNamesSource(iconNames, header),
      parser: 'typescript',
    },
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/manifest.ts`,
      source: createManifestSource(iconNames, upstream, header),
      parser: 'typescript',
      formatOptions: { printWidth: 500 },
    },
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/loader.ts`,
      source: createLoadersSource(iconNames, header),
      parser: 'typescript',
    },
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/snippets.ts`,
      source: createSnippetsSource(iconNames, header),
      parser: 'typescript',
    },
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/icon-registry.ts`,
      source: createIconRegistrySource(iconNames, header),
      parser: 'typescript',
    },
    {
      relPath: `${LUCIDE_LAYOUT.generatedDir}/icon-exports.ts`,
      source: createIconExportsSource(iconNames, header),
      parser: 'typescript',
      // Pure re-export barrel: keep each export statement on one line so Prettier does not fan it out.
      formatOptions: { printWidth: 200 },
    },
    {
      relPath: LUCIDE_LAYOUT.dataManifest,
      source: createDataManifestSource(iconNames, upstream, iconNodesSha256),
      parser: 'json',
    }
  );

  const formatted = new Array(rawTasks.length);
  let cursor = 0;
  async function worker() {
    while (cursor < rawTasks.length) {
      const index = cursor;
      cursor += 1;
      const task = rawTasks[index];
      formatted[index] = {
        relPath: task.relPath,
        content: task.compactJson
          ? `${JSON.stringify(JSON.parse(task.source))}\n`
          : await format(task.source, {
              ...prettierConfig,
              ...task.formatOptions,
              parser: task.parser,
            }),
      };
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(WRITE_CONCURRENCY, rawTasks.length) }, () => worker())
  );

  formatted.sort((a, b) => compareCodepoint(a.relPath, b.relPath));
  return {
    iconNames,
    source: { ...upstream, iconNodesSha256 },
    files: formatted,
  };
}

// Pure, read-only comparison plan between expected outputs and existing disk files.
export function planLucideSync({
  expectedFiles,
  actualManagedRelPaths,
  actualContents,
  retiredPresent = [],
}) {
  const expectedMap = new Map(expectedFiles.map((f) => [f.relPath, f.content]));
  const actualSet = new Set(actualManagedRelPaths);
  const missing = [];
  const mismatched = [];
  const stale = [];

  for (const relPath of expectedMap.keys()) {
    if (!actualSet.has(relPath)) missing.push(relPath);
  }
  for (const [relPath, content] of expectedMap) {
    if (actualSet.has(relPath) && actualContents.get(relPath) !== content) {
      mismatched.push(relPath);
    }
  }
  for (const relPath of actualManagedRelPaths) {
    if (!expectedMap.has(relPath)) stale.push(relPath);
  }

  missing.sort(compareCodepoint);
  mismatched.sort(compareCodepoint);
  stale.sort(compareCodepoint);
  const retired = [...retiredPresent].sort(compareCodepoint);

  return {
    ok:
      missing.length === 0 && mismatched.length === 0 && stale.length === 0 && retired.length === 0,
    missing,
    mismatched,
    stale,
    retired,
    expectedCount: expectedFiles.length,
  };
}

async function loadUpstreamInputs(pkgDir) {
  const configPath = path.join(pkgDir, 'icons.config.json');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  const lucidePkgPath = require.resolve('lucide-static/package.json', { paths: [pkgDir] });
  const lucideDir = path.dirname(lucidePkgPath);
  const lucidePackage = JSON.parse(await fs.readFile(lucidePkgPath, 'utf8'));
  const nodeMapPath = path.join(lucideDir, 'icon-nodes.json');
  const rawNodes = await fs.readFile(nodeMapPath);
  const nodeMap = JSON.parse(rawNodes.toString('utf8'));
  const iconNodesSha256 = crypto.createHash('sha256').update(rawNodes).digest('hex');
  const upstream = {
    name: lucidePackage.name,
    version: lucidePackage.version,
    license: lucidePackage.license,
  };
  return { config, nodeMap, upstream, iconNodesSha256 };
}

async function listTsFiles(dirRel, pkgDir, { exclude = new Set() } = {}) {
  const abs = path.join(pkgDir, dirRel);
  let entries;
  try {
    entries = await fs.readdir(abs, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts') && !exclude.has(entry.name))
    .map((entry) => toPosix(`${dirRel}/${entry.name}`));
}

async function listManagedFiles(pkgDir) {
  const out = [];
  out.push(
    ...(await listTsFiles(LUCIDE_LAYOUT.iconDir, pkgDir, { exclude: new Set(['index.ts']) }))
  );
  out.push(...(await listTsFiles(LUCIDE_LAYOUT.shapeDir, pkgDir)));
  out.push(...(await listTsFiles(LUCIDE_LAYOUT.generatedDir, pkgDir)));
  let dataEntries = [];
  try {
    dataEntries = await fs.readdir(path.join(pkgDir, LUCIDE_LAYOUT.dataIconsDir), {
      withFileTypes: true,
    });
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
  for (const entry of dataEntries) {
    if (entry.isFile() && entry.name.endsWith('.json')) {
      out.push(toPosix(`${LUCIDE_LAYOUT.dataIconsDir}/${entry.name}`));
    }
  }
  try {
    const st = await fs.stat(path.join(pkgDir, LUCIDE_LAYOUT.dataManifest));
    if (st.isFile()) out.push(LUCIDE_LAYOUT.dataManifest);
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
  return out.sort(compareCodepoint);
}

async function buildPlan(pkgDir) {
  const { config, nodeMap, upstream, iconNodesSha256 } = await loadUpstreamInputs(pkgDir);
  const prettierConfig =
    (await resolveConfig(path.join(pkgDir, LUCIDE_LAYOUT.generatedDir, 'manifest.ts'))) ?? {};
  const computed = await computeLucideGeneratedOutputs({
    config,
    nodeMap,
    upstream,
    iconNodesSha256,
    prettierConfig,
  });
  const actualManagedRelPaths = await listManagedFiles(pkgDir);
  const actualContents = new Map(
    await Promise.all(
      actualManagedRelPaths.map(async (rel) => [
        rel,
        await fs.readFile(path.join(pkgDir, rel), 'utf8'),
      ])
    )
  );
  const retiredPresent = [];
  for (const rel of RETIRED_REL_PATHS) {
    try {
      await fs.access(path.join(pkgDir, rel));
      retiredPresent.push(rel);
    } catch {
      // absent is expected
    }
  }
  const plan = planLucideSync({
    expectedFiles: computed.files,
    actualManagedRelPaths,
    actualContents,
    retiredPresent,
  });
  return { plan, computed };
}

// Public read-only check: never creates, deletes, or modifies any file.
export async function checkLucideGenerated({ pkgDir = defaultPkgDir } = {}) {
  return buildPlan(pkgDir);
}

async function writeExpectedFiles(pkgDir, computed) {
  for (const dirRel of [
    LUCIDE_LAYOUT.iconDir,
    LUCIDE_LAYOUT.shapeDir,
    LUCIDE_LAYOUT.generatedDir,
    LUCIDE_LAYOUT.dataIconsDir,
    path.dirname(LUCIDE_LAYOUT.dataManifest),
  ]) {
    await fs.mkdir(path.join(pkgDir, dirRel), { recursive: true });
  }

  const files = computed.files;
  let cursor = 0;
  async function worker() {
    while (cursor < files.length) {
      const index = cursor;
      cursor += 1;
      const entry = files[index];
      await fs.writeFile(path.join(pkgDir, entry.relPath), entry.content, 'utf8');
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(WRITE_CONCURRENCY, files.length) }, () => worker())
  );

  const { plan } = await buildPlan(pkgDir);
  for (const rel of plan.stale) {
    await fs.rm(path.join(pkgDir, rel), { force: true });
  }
  for (const rel of RETIRED_REL_PATHS) {
    await fs.rm(path.join(pkgDir, rel), { force: true });
  }
}

export function parseGeneratorArgs(argv) {
  let check = false;
  for (const arg of argv) {
    if (arg === '--check' && !check) {
      check = true;
      continue;
    }
    throw new UsageError(`unknown or duplicate argument: ${arg}`);
  }
  return { check };
}

const USAGE =
  'Usage: node packages/prototypes/lucide/scripts/generate-icons.mjs [--check]\n' +
  '  default   regenerate data/ and src/ icon modules and indexes from lucide-static\n' +
  '  --check   read-only verification: report missing/mismatched/stale/retired files and exit 1 without writing\n';

async function main(argv) {
  let opts;
  try {
    opts = parseGeneratorArgs(argv);
  } catch (error) {
    process.stderr.write(`[prototypes-lucide] ${error.message}\n${USAGE}`);
    return 64;
  }

  const pkgDir = defaultPkgDir;
  if (opts.check) {
    const { plan, computed } = await checkLucideGenerated({ pkgDir });
    if (!plan.ok) {
      const report = [
        `[prototypes-lucide] --check FAILED: missing=${plan.missing.length} mismatched=${plan.mismatched.length} stale=${plan.stale.length} retired=${plan.retired.length}`,
        ...plan.missing.slice(0, 10).map((p) => `  missing: ${p}`),
        ...plan.mismatched.slice(0, 10).map((p) => `  mismatched: ${p}`),
        ...plan.stale.slice(0, 10).map((p) => `  stale: ${p}`),
        ...plan.retired.map((p) => `  retired still present: ${p}`),
        `Run: ${GENERATE_COMMAND}`,
      ];
      process.stderr.write(`${report.join('\n')}\n`);
      return 1;
    }
    process.stdout.write(
      `[prototypes-lucide] --check OK: ${plan.expectedCount} files match lucide-static@${computed.source.version} (${computed.iconNames.length} icons, read-only)\n`
    );
    return 0;
  }

  await writeExpectedFiles(pkgDir, (await buildPlan(pkgDir)).computed);
  const { plan, computed } = await checkLucideGenerated({ pkgDir });
  if (!plan.ok) {
    process.stderr.write('[prototypes-lucide] post-write verification failed\n');
    return 1;
  }
  process.stdout.write(
    `[prototypes-lucide] generated ${computed.iconNames.length} icon modules and indexes from lucide-static@${computed.source.version}\n`
  );
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      process.stderr.write(`[prototypes-lucide] generation failed: ${error.message}\n`);
      process.exitCode = 1;
    });
}
