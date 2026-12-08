const packageName = /^@proto\.ui\/[a-z0-9][a-z0-9.-]*$/;
const exactVersion =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const stageTagPattern = /^proto-(?:stage|promote)-[0-9A-Za-z.-]+$/;
const integrity = /^sha512-[A-Za-z0-9+/]{86}==$/;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Read fresh metadata for already-public packages. A missing exact version
 * in a successful package response is absence; a package-level error (even
 * 404) cannot prove absence and must not enable an upload.
 */
export function createReleaseRegistryReader({
  registry = 'https://registry.npmjs.org/',
  timeoutMs = 10_000,
} = {}) {
  const root = new URL(registry);
  const loopback = root.protocol === 'http:' && root.hostname === '127.0.0.1';
  if (
    (!loopback && root.protocol !== 'https:') ||
    root.username ||
    root.password ||
    root.pathname !== '/' ||
    root.search ||
    root.hash ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > 60_000
  ) {
    throw new Error(
      'Expected an HTTPS registry or a loopback test registry, with a bounded timeout'
    );
  }

  async function read(name) {
    if (typeof name !== 'string' || !packageName.test(name))
      throw new Error('Invalid release package');
    const response = await fetch(new URL(encodeURIComponent(name), root), {
      headers: { accept: 'application/vnd.npm.install-v1+json', 'cache-control': 'no-cache' },
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status !== 200)
      throw new Error(`Registry metadata unavailable for ${name}: HTTP ${response.status}`);
    const metadata = await response.json();
    if (
      metadata?.name !== name ||
      !isRecord(metadata.versions) ||
      !isRecord(metadata['dist-tags'])
    ) {
      throw new Error(`Invalid registry metadata for ${name}`);
    }
    // A dangling or mismatched tag is evidence that this response cannot
    // establish absence, even if the caller only asked about version integrity.
    for (const [tag, target] of Object.entries(metadata['dist-tags'])) {
      const entry =
        typeof target === 'string' && Object.hasOwn(metadata.versions, target)
          ? metadata.versions[target]
          : null;
      if (entry?.name !== name || entry.version !== target) {
        throw new Error(`Invalid registry tag ${tag} for ${name}`);
      }
    }
    return metadata;
  }

  return {
    async readIntegrity(name, version) {
      if (typeof version !== 'string' || !exactVersion.test(version)) {
        throw new Error('Expected an exact release version');
      }
      const { versions } = await read(name);
      if (!Object.hasOwn(versions, version)) return null;
      const entry = versions[version];
      if (
        entry?.name !== name ||
        entry.version !== version ||
        typeof entry.dist?.integrity !== 'string' ||
        !integrity.test(entry.dist.integrity)
      ) {
        throw new Error(`Invalid registry integrity for ${name}@${version}`);
      }
      return entry.dist.integrity;
    },
    async readTag(name, channel) {
      if (!['latest', 'next'].includes(channel)) throw new Error('Invalid consumer channel');
      const { 'dist-tags': tags } = await read(name);
      if (!Object.hasOwn(tags, channel)) return null;
      const target = tags[channel];
      if (!exactVersion.test(target)) {
        throw new Error(`Invalid registry tag ${channel} for ${name}`);
      }
      return target;
    },
    async readStageTag(name, tag) {
      if (typeof tag !== 'string' || !stageTagPattern.test(tag)) {
        throw new Error('Invalid stage/probe dist-tag');
      }
      const { 'dist-tags': tags } = await read(name);
      if (!Object.hasOwn(tags, tag)) return null;
      const target = tags[tag];
      if (!exactVersion.test(target)) {
        throw new Error(`Invalid registry tag ${tag} for ${name}`);
      }
      return target;
    },
  };
}
