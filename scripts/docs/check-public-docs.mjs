import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { LOCAL_PATH_PATTERNS } from './internal-doc-policy.mjs';
import { publicDocPolicy } from './public-doc-policy.mjs';
import { runRepositoryDocsCheck } from './check-repository-docs.mjs';
import { runRepoHygieneCheck } from './repo-hygiene.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DOC_EXTENSIONS = ['.md', '.mdx', '/index.md', '/index.mdx'];
const PRERELEASE_PATTERN = /\b\d+\.\d+\.\d+-[0-9A-Za-z.-]+\b/g;
const INSTALL_CONTEXT =
  /(?:\bnpx\b|\bnpm\s+(?:i|install)\b|\bpnpm\s+(?:add|dlx)\b|\byarn\s+add\b)/i;
const PACKAGE_VERSION_CONTEXT = /@proto\.ui\/[\w-]+@/i;
const UNAVAILABLE_EXPORT_CONTEXT = /\b(?:does?|do)\s+not\s+export\b|(?:不|未)导出/i;
const CURRENT_CONTEXT =
  /\b(?:current|currently|latest|stable|recommended|install|use)\b|当前|目前|最新|稳定|推荐|安装|使用/i;
const HISTORICAL_CONTEXT =
  /\b(?:historical|archived|previous|former|preceding|prerelease evidence)\b|历史|归档|此前|先前|候选阶段|历史证据/i;
const DEVELOPMENT_CONTEXT =
  /\b(?:draft|workspace|development train|unpublished|available starting in|will be available|planned for)\b|草案|工作区|开发中|未发布|将于|及后续版本/i;
const PUBLIC_DOC_LEAK_RULES = [
  { pattern: /\bFinf\b/gi, label: 'internal codename "Finf"' },
  { pattern: /\bsocket\s+EPERM\b/gi, label: 'internal environment error "socket EPERM"' },
  { pattern: /\bsynthetic[-\s]DOM\b/gi, label: 'internal testing jargon "synthetic-DOM"' },
  ...LOCAL_PATH_PATTERNS.map((pattern) => ({
    pattern,
    label: 'local/ephemeral machine path',
    captureIndex: 1,
  })),
];
const UI_LIBRARY_ONLY_PROSE_RULES = [
  { pattern: /不宣称/g, label: 'defensive disclaimer "不宣称"' },
  { pattern: /不伪报/g, label: 'defensive disclaimer "不伪报"' },
  { pattern: /不混称/g, label: 'defensive disclaimer "不混称"' },
  {
    pattern: /不代表[^。！？\n]{0,40}验收/g,
    label: 'defensive acceptance disclaimer ("不代表…验收")',
  },
  { pattern: /验收缺口/g, label: 'internal audit phrase "验收缺口"' },
  {
    pattern: /\bdoes\s+not\s+claim[^.\n]{0,60}(?:parity|completion|acceptance)\b/gi,
    label: 'defensive acceptance/parity disclaimer ("does not claim ...")',
  },
  { pattern: /\bnot\s+a\s+claim\s+of\b/gi, label: 'defensive disclaimer "not a claim of"' },
  { pattern: /\brendered\s+parity\b/gi, label: 'internal audit phrase "rendered parity"' },
  { pattern: /\bvisual\s+parity\b/gi, label: 'internal audit phrase "visual parity"' },
];
const COMMIT_SHA_PATTERN = /\b[0-9a-f]{40}\b/gi;
const HAN_CHARACTER_PATTERN = /[\u4e00-\u9fff]/;
const API_PROPS_TABLE_OPEN = /<ApiPropsTable\b/g;
const API_PROPS_TABLE_HEADERS = /headers=\{\{([^}]*)\}\}/s;
const API_PROPS_DEFAULT_HEADER = /\bdefault\s*:\s*(['"])([^'"]+)\1/;
const API_PROPS_ROW_DEFAULT = /(?<=[\{\s,])default\s*:\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g;
const ALLOWED_API_TABLE_DEFAULT_HEADERS = new Set([
  'default',
  'defaults',
  'initial',
  '默认值',
  '默认',
  '初始值',
]);
const PROSE_SENTENCE_IN_DEFAULT = /[，。；！？]|(?:\.\s+[A-Z])/;
const HAND_DRAWN_DIAGRAM_FONT_PATTERN =
  /Excalifont|Xiaolai|Proto Diagram Hand|Kalam|Architects Daughter|Patrick Hand|Caveat|Comic Neue/i;
const DIAGRAM_REMEDIATION_PROMPT =
  'Model public diagrams on apps/www/public/diagrams/whitepaper-component-boundary.zh-cn.svg, whitepaper-switch-activation.zh-cn.svg, and apps/www/scripts/generate-whitepaper-diagrams.mjs: use a transparent canvas, two-pass hand-sketched <path> strokes, open V-stroke arrowheads (fill="none"), hand-drawn typography, and @media (prefers-color-scheme: dark). Do NOT weaken this diagram lint, wrap AI card grids in <path> lookalikes, or hack tests.';

function relative(root, file) {
  return path.relative(root, file).split(path.sep).join('/');
}

function lineNumber(text, offset) {
  return text.slice(0, offset).split('\n').length;
}

function parseSemver(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
  if (!match) throw new Error(`Invalid governed version: ${version}`);
  return {
    raw: version,
    core: `${match[1]}.${match[2]}.${match[3]}`,
    numbers: match.slice(1, 4).map(Number),
    prerelease: match[4],
  };
}

function compareIdentifiers(left, right) {
  const leftNumber = /^\d+$/.test(left) ? Number(left) : undefined;
  const rightNumber = /^\d+$/.test(right) ? Number(right) : undefined;
  if (leftNumber !== undefined && rightNumber !== undefined) return leftNumber - rightNumber;
  if (leftNumber !== undefined) return -1;
  if (rightNumber !== undefined) return 1;
  return left.localeCompare(right);
}

export function compareSemver(leftVersion, rightVersion) {
  const left = parseSemver(leftVersion);
  const right = parseSemver(rightVersion);
  for (let index = 0; index < 3; index += 1) {
    if (left.numbers[index] !== right.numbers[index]) {
      return left.numbers[index] - right.numbers[index];
    }
  }
  if (!left.prerelease && !right.prerelease) return 0;
  if (!left.prerelease) return 1;
  if (!right.prerelease) return -1;
  const leftParts = left.prerelease.split('.');
  const rightParts = right.prerelease.split('.');
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    if (leftParts[index] === undefined) return -1;
    if (rightParts[index] === undefined) return 1;
    const comparison = compareIdentifiers(leftParts[index], rightParts[index]);
    if (comparison !== 0) return comparison;
  }
  return 0;
}

async function walk(directory, predicate) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(entryPath, predicate)));
    if (entry.isFile() && predicate(entryPath)) files.push(entryPath);
  }
  return files;
}

async function loadVersionTruth(root, policy) {
  const directory = path.join(root, policy.release.versionEntities);
  const files = await walk(directory, (file) => /\.ya?ml$/.test(file));
  const entities = [];
  for (const file of files) {
    const entity = parseYaml(await fs.readFile(file, 'utf8'));
    if (entity?.type === 'version' && entity.release?.version) {
      entities.push({ ...entity, __file: relative(root, file) });
    }
  }
  const stable = entities
    .filter(
      (entity) =>
        entity.status === 'active' &&
        entity.release.channel === 'stable' &&
        !parseSemver(entity.release.version).prerelease
    )
    .sort((left, right) => compareSemver(right.release.version, left.release.version))[0];
  if (!stable) {
    throw new Error(
      `No active stable version entity found under ${policy.release.versionEntities}; the docs checker cannot infer current release truth.`
    );
  }
  const bomSource = stable.sources
    ?.map((source) => (typeof source === 'string' ? source : source?.path))
    .find((source) => typeof source === 'string' && source.endsWith('/package-bom.json'));
  if (!bomSource)
    throw new Error(`${stable.__file}: active stable entity does not reference a package BOM.`);
  const bom = JSON.parse(await fs.readFile(path.join(root, bomSource), 'utf8'));
  if (bom.releaseVersion !== stable.release.version) {
    throw new Error(
      `${bomSource}: releaseVersion ${bom.releaseVersion} does not match ${stable.__file} (${stable.release.version}).`
    );
  }
  const stableCore = parseSemver(stable.release.version).core;
  const precedingPrerelease = entities
    .filter((entity) => {
      const version = parseSemver(entity.release.version);
      return entity.status === 'active' && version.core === stableCore && version.prerelease;
    })
    .sort((left, right) => compareSemver(right.release.version, left.release.version))[0];
  return { stable, bom, bomSource, precedingPrerelease };
}

export function findStaleReleaseClaims({
  file,
  text,
  currentVersion,
  currentReleaseCandidate,
  governedSource,
  archived = false,
  pendingMarkers = [],
}) {
  if (archived) return [];
  const errors = [];
  for (const marker of pendingMarkers) {
    const offset = text.toLocaleLowerCase().indexOf(marker.toLocaleLowerCase());
    if (offset !== -1) {
      errors.push(
        `${file}:${lineNumber(text, offset)}: current page says "${marker}" after stable ${currentVersion} became active. Governed source: ${governedSource}. Remove the pending-publication claim or classify the route as archived with a reason.`
      );
    }
  }
  let lineOffset = 0;
  for (const line of text.split('\n')) {
    for (const match of line.matchAll(PRERELEASE_PATTERN)) {
      if (
        currentReleaseCandidate &&
        match[0] === currentReleaseCandidate &&
        compareSemver(match[0], currentVersion) > 0
      ) {
        continue;
      }
      const unavailableArtifact =
        UNAVAILABLE_EXPORT_CONTEXT.test(line) && !CURRENT_CONTEXT.test(line);
      const installClaim =
        INSTALL_CONTEXT.test(line) || (PACKAGE_VERSION_CONTEXT.test(line) && !unavailableArtifact);
      const currentClaim =
        CURRENT_CONTEXT.test(line) &&
        !HISTORICAL_CONTEXT.test(line) &&
        !DEVELOPMENT_CONTEXT.test(line);
      if (!installClaim && !currentClaim) continue;
      errors.push(
        `${file}:${lineNumber(text, lineOffset + (match.index ?? 0))}: ${match[0]} is presented as a current install/release claim, but ${currentVersion} is the active stable release. Governed source: ${governedSource}. Use the derived stable version or rewrite the text as explicitly historical.`
      );
    }
    lineOffset += line.length + 1;
  }
  return errors;
}

export function extractSidebarSlugs(source, sourcePath = 'apps/www/astro.config.mjs') {
  const slugs = [...source.matchAll(/\bslug:\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
  const duplicates = slugs.filter((slug, index) => slugs.indexOf(slug) !== index);
  if (duplicates.length > 0) {
    throw new Error(
      `${sourcePath}: duplicate primary sidebar slug(s): ${[...new Set(duplicates)].join(', ')}`
    );
  }
  return slugs;
}

async function resolveDocSource(root, locale, slug) {
  const base = path.join(root, 'apps/www/src/content/docs', locale, slug);
  for (const extension of DOC_EXTENSIONS) {
    const candidate = `${base}${extension}`;
    try {
      if ((await fs.stat(candidate)).isFile()) return candidate;
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
  return undefined;
}

export async function checkLocalizedRoutes({ root, slugs, locales, fallbacks = [] }) {
  const errors = [];
  const sources = [];
  for (const locale of locales) {
    for (const slug of slugs) {
      const source = await resolveDocSource(root, locale, slug);
      if (source) {
        sources.push({ locale, slug, file: source });
        continue;
      }
      const fallback = fallbacks.find((entry) => entry.locale === locale && entry.slug === slug);
      if (fallback?.reason) continue;
      errors.push(
        `apps/www/src/content/docs/${locale}/${slug}: missing primary sidebar route for locale=${locale}, slug=${slug}. Add .md/.mdx content or a reviewed navigation fallback with a reason in scripts/docs/public-doc-policy.mjs.`
      );
    }
  }
  return { errors, sources };
}

function catalogIdFor(library, exportName) {
  const subpath = exportName.slice(2);
  const family = library.familyAliases?.[subpath] ?? subpath;
  return {
    family,
    catalogId: `${library.catalogPrefix}${family.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`,
  };
}

function entityAvailableInRelease(entity, releaseVersion) {
  if (!entity?.since || compareSemver(entity.since, releaseVersion) > 0) return false;
  if (entity.status !== 'removed') return true;
  return entity.removedSince ? compareSemver(entity.removedSince, releaseVersion) > 0 : false;
}

export function checkLibraryInventory({
  releaseVersion,
  workspaceVersion = releaseVersion,
  bom,
  libraries,
  manifests,
  catalog,
  sidebarSlugs,
}) {
  const errors = [];
  const releasedPackages = new Set(bom.packages.map((entry) => entry.name));
  const catalogById = new Map(catalog.map((entity) => [entity.id, entity]));
  const sidebar = new Set(sidebarSlugs);
  const available = (entity) =>
    entityAvailableInRelease(entity, releaseVersion) ||
    entityAvailableInRelease(entity, workspaceVersion);
  for (const library of libraries) {
    if (!releasedPackages.has(library.packageName)) {
      errors.push(
        `${library.packageName}: library policy is configured, but the package is absent from the ${releaseVersion} BOM. Governed source: ${bom.__source ?? 'package BOM'}.`
      );
      continue;
    }
    const manifest = manifests.get(library.packageName);
    if (!manifest) {
      errors.push(
        `${library.packageName}: package manifest could not be loaded from the release BOM path.`
      );
      continue;
    }
    if (library.overviewSlug && !sidebar.has(library.overviewSlug)) {
      errors.push(
        `${library.packageName}: overview route ${library.overviewSlug} is missing from the primary sidebar.`
      );
    }
    for (const exportName of Object.keys(manifest.exports ?? {})) {
      const classification = library.exportClassifications?.[exportName];
      if (classification) {
        if (!classification.reason) {
          errors.push(
            `${library.packageName} ${exportName}: explicit classification requires a reason.`
          );
        }
        if (classification.kind === 'overview-only') {
          const entity = catalogById.get(classification.catalogId);
          if (!entity || !available(entity)) {
            errors.push(
              `${library.packageName} ${exportName}: overview-only classification points to unavailable catalog entity ${classification.catalogId} for ${releaseVersion}.`
            );
          }
        }
        continue;
      }
      if (!exportName.startsWith('./') || exportName.includes('*')) {
        errors.push(
          `${library.packageName} ${exportName}: unclassified export. Add a component catalog relation or a reasoned non-component/overview-only classification in scripts/docs/public-doc-policy.mjs.`
        );
        continue;
      }
      const { family, catalogId } = catalogIdFor(library, exportName);
      const entity = catalogById.get(catalogId);
      if (!entity) {
        errors.push(
          `${library.packageName} ${exportName}: unclassified family/export; expected catalog entity ${catalogId}. Add the relation or an explicit reasoned exception.`
        );
        continue;
      }
      if (!available(entity)) continue;
      const expectedSlug = library.familyRoutes?.[family] ?? `${library.detailPrefix}/${family}`;
      if (!sidebar.has(expectedSlug)) {
        errors.push(
          `${library.packageName} ${exportName}: available family ${family} (${catalogId}) is absent from primary sidebar slug ${expectedSlug}.`
        );
      }
    }
  }
  return errors;
}

export function checkScaffolding({ documents, markers, exceptions = [] }) {
  const errors = [];
  for (const document of documents) {
    for (const marker of markers) {
      let offset = document.text.indexOf(marker);
      while (offset !== -1) {
        const exception = exceptions.find(
          (entry) =>
            entry.locale === document.locale &&
            entry.slug === document.slug &&
            entry.marker === marker
        );
        if (!exception?.reason) {
          errors.push(
            `${document.file}:${lineNumber(document.text, offset)}: public primary route contains authoring marker "${marker}". Replace the scaffolding or add a reviewed route-specific exception with a reason in scripts/docs/public-doc-policy.mjs.`
          );
        }
        offset = document.text.indexOf(marker, offset + marker.length);
      }
    }
  }
  return errors;
}

export function checkSpecLifecycleProjection({ documents }) {
  const errors = [];
  for (const document of documents) {
    if (document.slug !== 'specifications/introduction') continue;
    if (!document.text.includes('`activeSince`')) {
      errors.push(
        `${document.file}: public spec lifecycle guide must explain \`activeSince\` as distinct from \`since\`.`
      );
      continue;
    }
    const allowsSameRelease =
      document.locale === 'zh-cn'
        ? document.text.includes('可以与 `since` 相同')
        : document.text.includes('may equal `since`');
    if (!allowsSameRelease) {
      errors.push(
        `${document.file}: public spec lifecycle guide must state that \`activeSince\` may equal \`since\` for an identity introduced stable.`
      );
    }
  }
  return errors;
}

function stripFencedCodeBlocks(text) {
  const lines = text.split('\n');
  let activeFence = null;
  return lines
    .map((line) => {
      const trimmed = line.replace(/\r$/, '');
      if (activeFence) {
        const closePattern = new RegExp(
          `^[ \\t]{0,3}${activeFence.char}{${activeFence.length},}[ \\t]*$`
        );
        if (closePattern.test(trimmed)) activeFence = null;
        return '';
      }
      const openMatch = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(trimmed);
      if (openMatch) {
        const marker = openMatch[1];
        const info = openMatch[2];
        if (marker[0] === '`' && info.includes('`')) return line;
        activeFence = { char: marker[0], length: marker.length };
        return '';
      }
      return line;
    })
    .join('\n');
}

function extractFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) return null;
  try {
    const data = parseYaml(match[1]);
    if (!data || typeof data !== 'object') return null;
    const descMatch = /^description\s*:/m.exec(match[1]);
    const descLine = descMatch ? lineNumber(match[1], descMatch.index) + 1 : 2;
    return { data, descLine };
  } catch {
    return null;
  }
}

export function checkPublicDocsLeakProse({ documents }) {
  const errors = [];
  for (const document of documents) {
    const lines = stripFencedCodeBlocks(document.text).split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const lineNo = index + 1;
      for (const rule of PUBLIC_DOC_LEAK_RULES) {
        for (const match of line.matchAll(rule.pattern)) {
          const matchedText = rule.captureIndex !== undefined ? match[rule.captureIndex] : match[0];
          errors.push(
            `${document.file}:${lineNo}: public doc prose contains ${rule.label} ("${matchedText}"). Remove internal codenames, sandbox errors, testing jargon, or local machine paths.`
          );
        }
      }
    }
  }
  return errors;
}

export function checkUiLibraryProse({ documents, includeGeneralLeakRules = true }) {
  const errors = [];
  const rules = includeGeneralLeakRules
    ? [...PUBLIC_DOC_LEAK_RULES, ...UI_LIBRARY_ONLY_PROSE_RULES]
    : UI_LIBRARY_ONLY_PROSE_RULES;
  for (const document of documents) {
    const normalizedFile = document.file.split(path.sep).join('/');
    const isDesignContract = path.posix.basename(normalizedFile) === 'design-contract.mdx';
    const isZhCnUiLibrary =
      document.locale === 'zh-cn' || /(?:^|\/)zh-cn\/ui-libraries\//.test(normalizedFile);

    if (isZhCnUiLibrary) {
      const frontmatter = extractFrontmatter(document.text);
      if (
        frontmatter &&
        Object.hasOwn(frontmatter.data, 'description') &&
        frontmatter.data.description !== undefined &&
        !HAN_CHARACTER_PATTERN.test(String(frontmatter.data.description))
      ) {
        errors.push(
          `${document.file}:${frontmatter.descLine}: zh-cn ui-libraries frontmatter description must contain Chinese text (per internal/governance/prototype-docs-style-guide.md).`
        );
      }
    }

    const lines = stripFencedCodeBlocks(document.text).split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const lineNo = index + 1;
      for (const rule of rules) {
        for (const match of line.matchAll(rule.pattern)) {
          const matchedText = rule.captureIndex !== undefined ? match[rule.captureIndex] : match[0];
          errors.push(
            `${document.file}:${lineNo}: ui-libraries prose contains ${rule.label} ("${matchedText}"). Rewrite for human readers per internal/governance/prototype-docs-style-guide.md.`
          );
        }
      }
      if (!isDesignContract) {
        for (const match of line.matchAll(COMMIT_SHA_PATTERN)) {
          errors.push(
            `${document.file}:${lineNo}: ui-libraries prose contains a 40-char commit SHA ("${match[0]}"). Remove internal commit hashes outside design-contract.mdx per internal/governance/prototype-docs-style-guide.md.`
          );
        }
      }
    }
  }
  return errors;
}

function scanJsxBalancedBrace(text, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findApiPropsTableBlocks(text) {
  const blocks = [];
  for (const match of text.matchAll(API_PROPS_TABLE_OPEN)) {
    const start = match.index ?? 0;
    let braceDepth = 0;
    let quote = null;
    for (let i = start + match[0].length; i < text.length; i++) {
      const ch = text[i];
      if (quote) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
      } else if (ch === '{') {
        braceDepth++;
      } else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
      } else if (braceDepth === 0 && ch === '/' && text[i + 1] === '>') {
        blocks.push({ block: text.slice(start, i + 2), start });
        break;
      }
    }
  }
  return blocks;
}

function extractJsxAttributeValue(block, attrName) {
  const prefix = `${attrName}=`;
  let braceDepth = 0;
  let quote = null;
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    } else if (ch === '{') {
      braceDepth++;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (
      braceDepth === 0 &&
      block.startsWith(prefix, i) &&
      (i === 0 || /\s/.test(block[i - 1]))
    ) {
      let valueStart = i + prefix.length;
      while (valueStart < block.length && /\s/.test(block[valueStart])) valueStart++;
      if (block[valueStart] === '{') {
        const valueEnd = scanJsxBalancedBrace(block, valueStart);
        if (valueEnd !== -1) {
          return { text: block.slice(valueStart, valueEnd + 1), offset: valueStart };
        }
      }
    }
  }
  return null;
}

export function checkApiPropsTables({ documents }) {
  const errors = [];
  const seen = new Set();
  for (const document of documents) {
    if (seen.has(document.file)) continue;
    seen.add(document.file);
    const stripped = stripFencedCodeBlocks(document.text);
    for (const { block, start: blockStart } of findApiPropsTableBlocks(stripped)) {
      const headerMatch = API_PROPS_TABLE_HEADERS.exec(block);
      if (!headerMatch) continue;
      const defaultHeader = API_PROPS_DEFAULT_HEADER.exec(headerMatch[1]);
      if (!defaultHeader) continue;
      const label = defaultHeader[2].trim();
      const headerLine = lineNumber(stripped, blockStart + headerMatch.index);
      if (!ALLOWED_API_TABLE_DEFAULT_HEADERS.has(label.toLowerCase())) {
        errors.push(
          `${document.file}:${headerLine}: <ApiPropsTable> uses "default" for non-default column "${label}". The "default" column renders non-wrapping <code> and crushes the adjacent "type" column into 1-char vertical lines. Move this column to headers.description / row.description (see internal/governance/prototype-docs-style-guide.md). Do NOT weaken this check or hack table tests.`
        );
        continue;
      }
      const rowsAttr = extractJsxAttributeValue(block, 'rows');
      if (!rowsAttr) continue;
      for (const rowMatch of rowsAttr.text.matchAll(API_PROPS_ROW_DEFAULT)) {
        const value = rowMatch[2].trim();
        if (PROSE_SENTENCE_IN_DEFAULT.test(value) || value.length > 60) {
          const rowLine = lineNumber(
            stripped,
            blockStart + rowsAttr.offset + (rowMatch.index ?? 0)
          );
          errors.push(
            `${document.file}:${rowLine}: <ApiPropsTable> row puts prose or overly long text into "default" ("${value.slice(0, 48)}${value.length > 48 ? '…' : ''}"). Keep "default" to short code default values and move explanations to "description" (see internal/governance/prototype-docs-style-guide.md). Do NOT weaken this check or hack table tests.`
          );
        }
      }
    }
  }
  return errors;
}

function markerUsesSolidFill(markerOpenAttrs, markerBody) {
  if (/\bfill\s*=\s*["'](?!none\b|transparent\b)[^"']+["']/i.test(markerOpenAttrs)) return true;
  const markerFillNone = /\bfill\s*=\s*["'](?:none|transparent)["']/i.test(markerOpenAttrs);
  for (const shapeMatch of markerBody.matchAll(
    /<(?:path|polygon|polyline|circle|ellipse|rect)\b([^>]*)>/gi
  )) {
    const attrs = shapeMatch[1] ?? '';
    const fillMatch = /\bfill\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (fillMatch) {
      if (!/^(?:none|transparent)$/i.test(fillMatch[1].trim())) return true;
    } else if (!markerFillNone) {
      return true;
    }
  }
  return false;
}

export function checkPublicDiagrams({ diagrams }) {
  const errors = [];
  for (const diagram of diagrams) {
    const raw = diagram.text;
    const withoutMasks = raw.replace(/<mask\b[\s\S]*?<\/mask>/gi, '');

    if (/<(?:script|foreignObject)\b|\son[a-z]+\s*=/i.test(raw)) {
      errors.push(
        `${diagram.file}: public diagram contains disallowed dynamic/foreign SVG markup (<script>, <foreignObject>, or inline event handler). Keep public diagrams static pure SVG. ${DIAGRAM_REMEDIATION_PROMPT}`
      );
    }

    if (/<(?:filter|feDropShadow)\b/i.test(raw)) {
      errors.push(
        `${diagram.file}: public diagram uses SVG <filter>/<feDropShadow> (AI-generated card-shadow style). Remove drop-shadow filters and use flat ink strokes on a transparent canvas. ${DIAGRAM_REMEDIATION_PROMPT}`
      );
    }

    if (/<(?:linearGradient|radialGradient)\b/i.test(raw)) {
      errors.push(
        `${diagram.file}: public diagram uses <linearGradient>/<radialGradient> (AI poster/dashboard style). Remove gradients and use flat transparent ink/tint accents. ${DIAGRAM_REMEDIATION_PROMPT}`
      );
    }

    if (/<rect\b/i.test(withoutMasks)) {
      errors.push(
        `${diagram.file}: public diagram contains <rect> outside <mask> (rigid rectangular card or opaque backdrop canvas). Redraw boxes/containers with organic hand-sketched <path> strokes on a transparent canvas instead of <rect> grids or backdrop panels. ${DIAGRAM_REMEDIATION_PROMPT}`
      );
    }

    const markerMatches = [...raw.matchAll(/<marker\b([^>]*)>([\s\S]*?)<\/marker>/gi)];
    if (markerMatches.some((match) => markerUsesSolidFill(match[1] ?? '', match[2] ?? ''))) {
      errors.push(
        `${diagram.file}: public diagram uses solid-filled <marker> arrowheads. Replace with open hand-drawn V-stroke arrowheads (fill="none" with stroke-linecap="round"). ${DIAGRAM_REMEDIATION_PROMPT}`
      );
    }

    if (!HAND_DRAWN_DIAGRAM_FONT_PATTERN.test(raw)) {
      errors.push(
        `${diagram.file}: public diagram does not declare a hand-drawn diagram font (e.g., Excalifont, Xiaolai, Proto Diagram Hand). Plain system/UI fonts make diagrams look like stiff corporate templates. ${DIAGRAM_REMEDIATION_PROMPT}`
      );
    }

    if (!/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)/i.test(raw)) {
      errors.push(
        `${diagram.file}: public diagram is missing @media (prefers-color-scheme: dark) theme tokens. Define adaptive CSS variables for both light and dark modes on a transparent canvas. ${DIAGRAM_REMEDIATION_PROMPT}`
      );
    }
  }
  return errors;
}

async function loadPublicDiagrams(root) {
  const directory = path.join(root, 'apps/www/public/diagrams');
  let files;
  try {
    files = await walk(directory, (file) => file.endsWith('.svg'));
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  return Promise.all(
    files.map(async (file) => ({
      file: relative(root, file),
      text: await fs.readFile(file, 'utf8'),
    }))
  );
}

async function loadAllContentDocuments(root) {
  const directory = path.join(root, 'apps/www/src/content/docs');
  let files;
  try {
    files = await walk(directory, (file) => /\.mdx?$/.test(file));
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  return Promise.all(
    files.map(async (file) => {
      const rel = relative(root, file);
      const localeMatch = /^apps\/www\/src\/content\/docs\/([^/]+)\//.exec(rel);
      return {
        locale: localeMatch ? localeMatch[1] : null,
        file: rel,
        text: await fs.readFile(file, 'utf8'),
      };
    })
  );
}

async function loadCatalog(root) {
  const files = await walk(path.join(root, 'spec/prototypes'), (file) => /\.ya?ml$/.test(file));
  return Promise.all(files.map(async (file) => parseYaml(await fs.readFile(file, 'utf8'))));
}

async function loadLibraryManifests(root, bom, libraries) {
  const byName = new Map(bom.packages.map((entry) => [entry.name, entry]));
  const manifests = new Map();
  for (const library of libraries) {
    const packageEntry = byName.get(library.packageName);
    if (!packageEntry) continue;
    const manifest = JSON.parse(
      await fs.readFile(path.join(root, packageEntry.path, 'package.json'), 'utf8')
    );
    manifests.set(library.packageName, manifest);
  }
  return manifests;
}

export async function runPublicDocsCheck({ root = DEFAULT_ROOT, policy = publicDocPolicy } = {}) {
  const errors = [];
  const repositoryDocs = await runRepositoryDocsCheck({ root });
  errors.push(...repositoryDocs.errors);
  const repoHygiene = runRepoHygieneCheck({ root });
  errors.push(...repoHygiene.errors);
  const releaseTruth = await loadVersionTruth(root, policy);
  const workspaceVersion = (await fs.readFile(path.join(root, 'VERSION'), 'utf8')).trim();
  releaseTruth.bom.__source = releaseTruth.bomSource;
  const navigationPath = path.join(root, policy.navigation.source);
  const sidebarSlugs = extractSidebarSlugs(
    await fs.readFile(navigationPath, 'utf8'),
    policy.navigation.source
  );
  const routeCheck = await checkLocalizedRoutes({
    root,
    slugs: sidebarSlugs,
    locales: policy.locales,
    fallbacks: policy.navigation.fallbacks,
  });
  errors.push(...routeCheck.errors);

  const archived = new Set(
    policy.release.archivedRoutes.flatMap((entry) =>
      entry.locales.map((locale) => `${locale}:${entry.slug}`)
    )
  );
  const primaryDocuments = await Promise.all(
    routeCheck.sources.map(async (source) => ({
      ...source,
      file: relative(root, source.file),
      text: await fs.readFile(source.file, 'utf8'),
    }))
  );
  errors.push(...checkSpecLifecycleProjection({ documents: primaryDocuments }));
  for (const entry of policy.release.archivedRoutes) {
    if (!entry.reason)
      errors.push(`archived route ${entry.slug}: classification requires a reason.`);
  }
  const releaseDocuments = [
    ...primaryDocuments,
    ...(await Promise.all(
      policy.release.additionalCurrentProjections.map(async (file) => ({
        locale: 'repository',
        slug: file,
        file,
        text: await fs.readFile(path.join(root, file), 'utf8'),
      }))
    )),
  ];
  for (const document of releaseDocuments) {
    errors.push(
      ...findStaleReleaseClaims({
        file: document.file,
        text: document.text,
        currentVersion: releaseTruth.stable.release.version,
        currentReleaseCandidate: policy.release.currentReleaseCandidate,
        governedSource: releaseTruth.stable.__file,
        archived: archived.has(`${document.locale}:${document.slug}`),
        pendingMarkers: policy.release.pendingMarkers,
      })
    );
  }
  errors.push(
    ...checkScaffolding({
      documents: primaryDocuments,
      markers: policy.scaffolding.markers,
      exceptions: policy.scaffolding.exceptions,
    })
  );

  const allContentDocuments = await loadAllContentDocuments(root);
  errors.push(...checkPublicDocsLeakProse({ documents: allContentDocuments }));
  const localeSet = new Set(policy.locales);
  const uiLibraryDocuments = allContentDocuments.filter(
    (doc) =>
      doc.locale &&
      localeSet.has(doc.locale) &&
      doc.file.startsWith(`apps/www/src/content/docs/${doc.locale}/ui-libraries/`)
  );
  errors.push(
    ...checkUiLibraryProse({ documents: uiLibraryDocuments, includeGeneralLeakRules: false })
  );
  errors.push(...checkApiPropsTables({ documents: [...primaryDocuments, ...uiLibraryDocuments] }));
  errors.push(...checkPublicDiagrams({ diagrams: await loadPublicDiagrams(root) }));

  errors.push(
    ...checkLibraryInventory({
      releaseVersion: releaseTruth.stable.release.version,
      workspaceVersion,
      bom: releaseTruth.bom,
      libraries: policy.libraries,
      manifests: await loadLibraryManifests(root, releaseTruth.bom, policy.libraries),
      catalog: await loadCatalog(root),
      sidebarSlugs,
    })
  );
  return {
    errors,
    releaseTruth,
    workspaceVersion,
    sidebarSlugs,
    primaryDocuments,
    repositoryDocs,
    repoHygiene,
  };
}

async function main() {
  const result = await runPublicDocsCheck();
  if (result.errors.length > 0) {
    console.error(`[public-docs] ${result.errors.length} drift issue(s) found:`);
    for (const error of result.errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `[public-docs] OK: stable ${result.releaseTruth.stable.release.version} from ${result.releaseTruth.stable.__file}; workspace ${result.workspaceVersion}; ${result.sidebarSlugs.length} bilingual primary routes; ${publicDocPolicy.libraries.length} library inventories; ${result.repositoryDocs.counts.maintained} maintained repository documents.`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[public-docs] ${error.stack ?? error.message}`);
    process.exitCode = 1;
  });
}
