import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROTO_UI_PREFIX = '@proto.ui/';
export const PROTO_UI_REPOSITORY_ROOT = fileURLToPath(new URL('../../../..', import.meta.url));

/** @param {unknown} value @returns {string | null} */
function selectExportTarget(value) {
  if (typeof value === 'string') return value.startsWith('./') ? value : null;
  if (value == null) return null;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const selected = selectExportTarget(entry);
      if (selected) return selected;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const key of ['import', 'default', 'types']) {
      if (!Object.hasOwn(value, key)) continue;
      if (value[key] === null) return null;
      const selected = selectExportTarget(value[key]);
      if (selected) return selected;
    }
  }
  return null;
}

/** @param {unknown} exportsField @param {string} subpath */
function resolveExportEntry(exportsField, subpath) {
  if (exportsField == null) return null;
  if (typeof exportsField === 'string' || Array.isArray(exportsField)) {
    return subpath === '.' ? { value: exportsField, matched: '' } : null;
  }
  if (typeof exportsField !== 'object') return null;
  const keys = Object.keys(exportsField);
  if (keys.length === 0) return null;
  if (!keys.some((key) => key.startsWith('.'))) {
    return subpath === '.' ? { value: exportsField, matched: '' } : null;
  }
  if (!subpath.includes('*') && Object.hasOwn(exportsField, subpath)) {
    return { value: exportsField[subpath], matched: '' };
  }
  /** @type {{ value: unknown; matched: string; prefixLength: number; suffixLength: number } | null} */
  let best = null;
  for (const key of keys) {
    const starIndex = key.indexOf('*');
    if (starIndex === -1 || starIndex !== key.lastIndexOf('*')) continue;
    const prefix = key.slice(0, starIndex);
    const suffix = key.slice(starIndex + 1);
    if (
      subpath.length < prefix.length + suffix.length ||
      !subpath.startsWith(prefix) ||
      (suffix.length > 0 && !subpath.endsWith(suffix))
    ) {
      continue;
    }
    const matched = subpath.slice(
      prefix.length,
      suffix.length > 0 ? subpath.length - suffix.length : undefined
    );
    if (
      !best ||
      prefix.length > best.prefixLength ||
      (prefix.length === best.prefixLength && suffix.length > best.suffixLength)
    ) {
      best = {
        value: exportsField[key],
        matched,
        prefixLength: prefix.length,
        suffixLength: suffix.length,
      };
    }
  }
  return best;
}

/** @param {string} id @param {{ repositoryRoot?: string }} [options] */
export function resolveProtoUiSource(id, { repositoryRoot = PROTO_UI_REPOSITORY_ROOT } = {}) {
  if (!id.startsWith(PROTO_UI_PREFIX)) return null;
  const [packageSegment, ...rest] = id.slice(PROTO_UI_PREFIX.length).split('/');
  if (!packageSegment || packageSegment === '.' || packageSegment === '..') return null;
  if (rest.some((segment) => segment === '' || segment === '.' || segment === '..')) return null;
  const packageDirectory = packageSegment.startsWith('module-')
    ? path.join('modules', packageSegment.slice('module-'.length))
    : packageSegment.startsWith('adapter-')
      ? path.join('adapters', packageSegment.slice('adapter-'.length))
      : packageSegment.startsWith('prototypes-')
        ? path.join('prototypes', packageSegment.slice('prototypes-'.length))
        : packageSegment;
  const packageRoot = path.join(repositoryRoot, 'packages', packageDirectory);
  const manifestPath = path.join(packageRoot, 'package.json');
  if (!fs.existsSync(manifestPath)) return null;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const subpath = rest.length ? `./${rest.join('/')}` : '.';

  const entry = resolveExportEntry(manifest.exports, subpath);
  if (!entry) return null;
  const exportTarget = selectExportTarget(entry.value);
  if (!exportTarget) return null;
  const sourceTarget = exportTarget
    .replaceAll('*', entry.matched)
    .replace(/^\.\/dist\//, './src/')
    .replace(/\.d\.ts$/, '.ts')
    .replace(/\.js$/, '.ts');
  const sourcePath = path.resolve(packageRoot, sourceTarget);
  const relativePath = path.relative(packageRoot, sourcePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) return null;
  if (fs.existsSync(sourcePath)) return sourcePath.split(path.sep).join('/');
  return null;
}

/** @param {{ repositoryRoot?: string }} [options] @returns {import('vite').Plugin} */
export function createProtoUiSourcePlugin(options = {}) {
  return {
    name: 'proto-ui-source',
    enforce: 'pre',
    /** @param {string} id */
    resolveId(id) {
      return resolveProtoUiSource(id, options);
    },
  };
}
