import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { installPackages, workspacePackages } from './fixtures/installed-consumer.mjs';
import { openVueConsumer } from './fixtures/open-vue-consumer.mjs';

if (!process.env.PUI_CHROMIUM_EXECUTABLE && existsSync('/usr/bin/google-chrome'))
  process.env.PUI_CHROMIUM_EXECUTABLE = '/usr/bin/google-chrome';

const ownershipImport = '@proto.ui/module-base/web/pointer-ownership';
const source = authoredSource(
  new URL('./fixtures/authoring-presentation/presentation.proto.ts.txt', import.meta.url),
  'Axis',
  'Axis'
);
assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));

function inside(root, file) {
  const relative = path.relative(root, file);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function importFrom(metafile, input, specifier) {
  const entry = metafile.inputs[input];
  assert.ok(entry, `missing metafile input ${input}`);
  const matches = entry.imports.filter((item) => item.original === specifier && !item.external);
  assert.equal(matches.length, 1, `${input} must import ${specifier} once`);
  assert.ok(metafile.inputs[matches[0].path], `missing resolved input for ${specifier}`);
  return matches[0].path;
}

async function inspectBundle(consumer, isSplit) {
  const { metafile, directory } = consumer;
  assert.ok(metafile);
  const modules = await realpath(consumer.modules);
  const compilerRoot = await realpath(path.join(modules, '@proto.ui/compiler'));
  const adapterRoot = await realpath(path.join(modules, '@proto.ui/adapter-base'));
  const axisRoot = await realpath(path.join(modules, '@proto.ui/module-axis-input'));
  const baseRoot = await realpath(path.join(modules, '@proto.ui/module-base'));
  let nestedBase, nestedAxis;
  for (const name of ['compiler', 'adapter-base', 'module-axis-input', 'module-base']) {
    assert.ok(
      (await lstat(path.join(modules, '@proto.ui', name))).isDirectory(),
      `${name} must be physically present in the installed consumer`
    );
  }
  if (isSplit) {
    const nested = path.join(adapterRoot, 'node_modules/@proto.ui/module-base');
    assert.ok((await lstat(nested)).isDirectory(), 'split module-base must be a copied package');
    nestedBase = await realpath(nested);
    nestedAxis = await realpath(path.join(adapterRoot, 'node_modules/@proto.ui/module-axis-input'));
    assert.ok(inside(adapterRoot, nestedAxis));
    assert.ok(inside(adapterRoot, nestedBase));
  }

  const used = new Set();
  for (const output of Object.values(metafile.outputs))
    for (const [input, details] of Object.entries(output.inputs))
      if (details.bytesInOutput > 0) used.add(input);
  const absolute = (input) => path.resolve(process.cwd(), input);
  const physical = (input) => realpath(absolute(input));
  const keyFor = async (file) => {
    const actual = await realpath(file);
    const matches = Object.keys(metafile.inputs).filter((input) => absolute(input) === actual);
    assert.equal(matches.length, 1, `missing or duplicated input ${actual}`);
    return matches[0];
  };

  const axis = await keyFor(path.join(directory, 'Axis.ts'));
  const client = await keyFor(path.join(directory, 'axis-move-ownership-client.ts'));
  const support = importFrom(metafile, axis, '@proto.ui/compiler/support/axis-gesture');
  const axisBinding = importFrom(metafile, support, '@proto.ui/module-axis-input/web');
  const adapter = importFrom(metafile, client, '@proto.ui/adapter-base');
  assert.ok(inside(compilerRoot, await physical(support)), 'Axis support escaped its compiler');
  assert.ok(inside(axisRoot, await physical(axisBinding)), 'Axis escaped module-axis-input');
  assert.ok(inside(adapterRoot, await physical(adapter)), 'Move escaped adapter-base');
  assert.ok(used.has(axisBinding), 'Axis binding did not enter the bundle');

  const moveRoot = nestedAxis ?? axisRoot;
  const moveCandidates = [];
  for (const input of used) {
    const entry = metafile.inputs[input];
    if (!entry?.imports.some((item) => item.original === ownershipImport)) continue;
    if (inside(moveRoot, await physical(input))) moveCandidates.push(input);
  }
  const axisPointer = importFrom(metafile, axisBinding, ownershipImport);
  const movePointers = new Set(
    moveCandidates.map((input) => importFrom(metafile, input, ownershipImport))
  );
  assert.equal(movePointers.size, 1, 'Move must resolve one pointer owner in its axis package');
  const [movePointer] = movePointers;
  assert.ok(
    inside(baseRoot, await physical(axisPointer)),
    'Axis did not resolve its installed base'
  );
  assert.ok(
    inside(isSplit ? nestedBase : baseRoot, await physical(movePointer)),
    'Move did not resolve the expected base package'
  );
  if (isSplit) assert.notEqual(axisPointer, movePointer);
  else assert.equal(axisPointer, movePointer);
  const pointerInputs = [...used]
    .filter((input) => /(?:^|\/)pointer-ownership\.[cm]?[jt]s$/.test(input))
    .sort();
  assert.deepEqual(pointerInputs, [...new Set([axisPointer, movePointer])].sort());
  for (const input of [support, axisBinding, adapter, ...moveCandidates, axisPointer, movePointer])
    assert.ok(inside(modules, await physical(input)), `${input} escaped the installed consumer`);
  return {
    metafile,
    directory: await realpath(directory),
    modules,
    used,
    nestedBase,
    nestedAxis,
    movePointer,
  };
}

async function usedSourceBytes(proof) {
  const result = new Map();
  const record = (key, bytes) => {
    if (result.has(key)) assert.deepEqual(result.get(key), bytes, `different copies of ${key}`);
    else result.set(key, bytes);
  };
  const sourceKey = (file) => {
    if (proof.nestedAxis && inside(proof.nestedAxis, file)) {
      return path.join(
        'node_modules/@proto.ui/module-axis-input',
        path.relative(proof.nestedAxis, file)
      );
    }
    if (proof.nestedBase && inside(proof.nestedBase, file)) {
      return path.join('node_modules/@proto.ui/module-base', path.relative(proof.nestedBase, file));
    }
    if (inside(proof.modules, file))
      return path.join('node_modules', path.relative(proof.modules, file));
    assert.ok(inside(proof.directory, file), `${file} escaped the installed consumer`);
    return path.join('consumer', path.relative(proof.directory, file));
  };
  const nearestManifest = async (file) => {
    const boundary = inside(proof.modules, file) ? proof.modules : proof.directory;
    let directory = path.dirname(file);
    while (directory === boundary || inside(boundary, directory)) {
      const candidate = path.join(directory, 'package.json');
      let stat;
      try {
        stat = await lstat(candidate);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (stat) {
        assert.ok(stat.isFile(), `${candidate} must be a physical manifest`);
        const manifestFile = await realpath(candidate);
        assert.ok(inside(boundary, manifestFile), `${candidate} escaped the installed consumer`);
        return manifestFile;
      }
      if (directory === boundary) break;
      directory = path.dirname(directory);
    }
    assert.fail(`no consumer package.json owns ${file}`);
  };
  const virtualKey = (input) => {
    const name = input.slice('(disabled):'.length);
    assert.ok(name, 'disabled input has no identity');
    const candidate = path.resolve(process.cwd(), name);
    if (inside(proof.modules, candidate) || inside(proof.directory, candidate))
      return `(disabled):${sourceKey(candidate)}`;
    return input;
  };
  const disabled = Object.entries(proof.metafile.inputs).filter(([input]) =>
    input.startsWith('(disabled):')
  );
  if (disabled.length) {
    const inputKeys = [];
    const edges = [];
    const manifests = new Map();
    for (const [input, details] of disabled) {
      assert.equal(details.bytes, 0);
      assert.deepEqual(details.imports, []);
      const disabledKey = virtualKey(input);
      inputKeys.push(disabledKey);
      let count = 0;
      for (const [importer, entry] of Object.entries(proof.metafile.inputs)) {
        for (const edge of entry.imports) {
          if (edge.path !== input) continue;
          count++;
          assert.notEqual(edge.external, true, 'a disabled input cannot be an external edge');
          assert.ok(
            !importer.startsWith('(disabled):'),
            'disabled importer is not a physical input'
          );
          assert.ok(
            typeof edge.original === 'string' && edge.original.length > 0,
            `disabled edge ${importer} -> ${input} lacks its original specifier`
          );
          const importerFile = await realpath(path.resolve(process.cwd(), importer));
          const importerKey = sourceKey(importerFile);
          const importerBytes = await readFile(importerFile);
          assert.equal(importerBytes.length, entry.bytes, `${importer} changed since the bundle`);
          record(`disabled-importer:${importerKey}`, importerBytes);
          const manifestFile = await nearestManifest(importerFile);
          const manifestBytes = await readFile(manifestFile);
          const manifest = JSON.parse(manifestBytes.toString('utf8'));
          assert.ok(
            manifest.browser &&
              typeof manifest.browser === 'object' &&
              !Array.isArray(manifest.browser),
            `${manifestFile} has no browser map`
          );
          assert.ok(
            Object.hasOwn(manifest.browser, edge.original) &&
              manifest.browser[edge.original] === false,
            `${manifestFile} does not disable the exact specifier ${edge.original}`
          );
          const manifestKey = sourceKey(manifestFile);
          const sha256 = createHash('sha256').update(manifestBytes).digest('hex');
          record(`disabled-manifest:${manifestKey}`, manifestBytes);
          if (manifests.has(manifestFile)) assert.equal(manifests.get(manifestFile), sha256);
          else manifests.set(manifestFile, sha256);
          edges.push(
            JSON.stringify({
              importer: importerKey,
              target: disabledKey,
              kind: edge.kind,
              specifier: edge.original,
              attributes: Object.entries(edge.with ?? {}).sort(([a], [b]) =>
                a < b ? -1 : a > b ? 1 : 0
              ),
              manifest: manifestKey,
              manifestSha256: sha256,
            })
          );
        }
      }
      assert.ok(count > 0, `disabled input ${input} has no importer edge`);
    }
    for (const [file, sha256] of manifests)
      assert.equal(
        createHash('sha256')
          .update(await readFile(file))
          .digest('hex'),
        sha256,
        `${file} changed during disabled-input inspection`
      );
    record('disabled-inputs', Buffer.from(JSON.stringify(inputKeys.sort())));
    record('disabled-edges', Buffer.from(JSON.stringify(edges.sort())));
  }
  for (const input of proof.used) {
    if (input.startsWith('(disabled):')) continue;
    const file = await realpath(path.resolve(process.cwd(), input));
    if (
      proof.nestedBase &&
      inside(proof.nestedBase, file) &&
      /pointer-ownership\.[cm]?[jt]s$/.test(file)
    )
      assert.equal(input, proof.movePointer, 'only the Move pointer owner may be split');
    record(sourceKey(file), await readFile(file));
  }
  return result;
}

async function sameInstalledSources(normal, control) {
  const first = await usedSourceBytes(normal);
  const second = await usedSourceBytes(control);
  assert.deepEqual([...first.keys()].sort(), [...second.keys()].sort(), 'bundle inputs changed');
  for (const [key, bytes] of first)
    assert.deepEqual(second.get(key), bytes, `bundle input changed: ${key}`);
}

function assertStarts(trace, winner) {
  assert.deepEqual(trace.axis, winner === 'axis' ? ['start'] : []);
  assert.deepEqual(trace.move, winner === 'move' ? ['start'] : []);
}

function assertFinished(trace, winner) {
  assert.deepEqual(trace.axis, winner === 'axis' ? ['start', 'move', 'end'] : []);
  assert.deepEqual(trace.move, winner === 'move' ? ['start', 'move', 'end'] : []);
}

async function gesture(page, name) {
  const root = page.locator(`#${name} section`);
  const bounds = await root.boundingBox();
  assert.ok(bounds);
  assert.equal(bounds.width, 160);
  assert.equal(bounds.height, 60);
  const x = bounds.x + 20;
  const y = bounds.y + 10;
  await page.mouse.move(x, y);
  await root.evaluate((element) => {
    const events = [];
    window.__axisMoveNative = events;
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
      element.addEventListener(
        type,
        (event) => {
          events.push({
            type: event.type,
            id: event.pointerId,
            trusted: event.isTrusted,
            primary: event.isPrimary,
            pointerType: event.pointerType,
            target: event.target === element,
            currentTarget: event.currentTarget === element,
          });
        },
        { capture: true, once: true }
      );
    }
  });
  await page.mouse.down();
  const down = await page.evaluate((key) => window.axisMoveOwnership.traces[key], name);
  const captured = await root.evaluate((element) => {
    const sample = window.__axisMoveNative[0];
    return !!sample && element.hasPointerCapture(sample.id);
  });
  await page.mouse.move(x + 40, y + 5);
  await page.mouse.up();
  const native = await page.evaluate(() => window.__axisMoveNative);
  const finished = await page.evaluate((key) => window.axisMoveOwnership.traces[key], name);
  assert.deepEqual(
    native.map((sample) => sample.type),
    ['pointerdown', 'pointermove', 'pointerup']
  );
  for (const sample of native) {
    assert.equal(sample.trusted, true);
    assert.equal(sample.primary, true);
    assert.equal(sample.pointerType, 'mouse');
    assert.equal(sample.target, true);
    assert.equal(sample.currentTarget, true);
    assert.equal(sample.id, native[0].id);
  }
  assert.equal(captured, true, 'the winning host must capture the native pointer');
  return { down, finished };
}

async function ancestorGesture(page) {
  const root = page.locator('#ancestor section');
  const bounds = await root.boundingBox();
  assert.ok(bounds);
  const x = bounds.x + 20;
  const y = bounds.y + 10;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const observed = await page.evaluate(() => ({
    trace: window.axisMoveOwnership.traces.ancestor,
    witness: window.axisMoveOwnership.witness,
  }));
  await page.mouse.move(x + 40, y + 5);
  await page.mouse.up();
  return observed;
}

function assertAncestor({ trace, witness }, isSplit) {
  assert.deepEqual(trace.axis, ['start', 'cancel']);
  assert.deepEqual(trace.move, isSplit ? ['start'] : []);
  assert.equal(witness.setupError, '');
  assert.equal(witness.downTrusted, true);
  assert.equal(witness.downPrimary, true);
  assert.equal(witness.downPointerType, 'mouse');
  assert.ok(witness.downPointerId >= 0);
  assert.equal(witness.downAtAxis, true);
  assert.equal(witness.capturedBeforeCancel, true);
  assert.equal(witness.connectedBeforeCancel, true);
  assert.equal(witness.syntheticSent, true);
  assert.equal(witness.syntheticTrusted, false);
  assert.equal(witness.syntheticPointerId, witness.downPointerId);
  assert.equal(witness.syntheticReturned, true);
  assert.equal(witness.cancelReason, 'pointercancel');
  assert.equal(witness.bubbled, true);
  assert.equal(witness.bubbleTrusted, true);
  assert.equal(witness.sameDown, true);
  assert.equal(witness.connectedAtBubble, true);
}

async function disabledAncestorGesture(page) {
  const parent = page.locator('#disabled-ancestor');
  const root = parent.locator('section');
  const bounds = await root.boundingBox();
  assert.ok(bounds);
  const x = bounds.x + 20;
  const y = bounds.y + 10;
  await page.mouse.move(x, y);
  await parent.evaluate((element) => {
    const child = element.querySelector('section');
    const events = [];
    window.__axisMoveDisabledNative = events;
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
      element.addEventListener(
        type,
        (event) => {
          events.push({
            type: event.type,
            id: event.pointerId,
            trusted: event.isTrusted,
            primary: event.isPrimary,
            pointerType: event.pointerType,
            childTarget: event.target === child,
            parentTarget: event.target === element,
            connected:
              !!child && child.isConnected && element.isConnected && element.contains(child),
          });
        },
        { capture: true, once: true }
      );
    }
  });
  await page.mouse.down();
  const down = await page.evaluate(() => window.axisMoveOwnership.traces['disabled-ancestor']);
  const captured = await parent.evaluate((element) => {
    const sample = window.__axisMoveDisabledNative[0];
    return !!sample && element.hasPointerCapture(sample.id);
  });
  await page.mouse.move(x + 40, y + 5);
  await page.mouse.up();
  const native = await page.evaluate(() => window.__axisMoveDisabledNative);
  const finished = await page.evaluate(() => window.axisMoveOwnership.traces['disabled-ancestor']);
  assert.deepEqual(
    native.map((sample) => sample.type),
    ['pointerdown', 'pointermove', 'pointerup']
  );
  for (const sample of native) {
    assert.equal(sample.trusted, true);
    assert.equal(sample.primary, true);
    assert.equal(sample.pointerType, 'mouse');
    assert.equal(sample.connected, true);
    assert.equal(sample.id, native[0].id);
  }
  assert.equal(native[0].childTarget, true);
  assert.equal(native[1].parentTarget, true);
  assert.equal(native[2].parentTarget, true);
  assert.equal(captured, true, 'the ancestor Move must capture the native pointer');
  assertStarts(down, 'move');
  assertFinished(finished, 'move');
}

async function exercise(t, consumer, isSplit) {
  const { page, errors } = consumer;
  await page.waitForSelector('#disabled-ancestor section');
  assert.deepEqual(await page.evaluate(() => window.axisMoveOwnership.sameTargets()), {
    axisFirst: true,
    moveFirst: true,
    ancestor: true,
    disabledAncestor: true,
  });
  const lifecycle = await page.evaluate(() => window.axisMoveOwnership.lifecycle);
  for (const marker of [
    'axis-first:mounted',
    'move-first:beforeMount',
    'move-first:mounted',
    'app:mounted',
    'axis-first:attach',
  ])
    assert.equal(lifecycle.filter((item) => item === marker).length, 1);
  assert.ok(lifecycle.indexOf('move-first:beforeMount') < lifecycle.indexOf('move-first:mounted'));
  assert.ok(lifecycle.indexOf('axis-first:mounted') < lifecycle.indexOf('app:mounted'));
  assert.ok(lifecycle.indexOf('app:mounted') < lifecycle.indexOf('axis-first:attach'));

  for (const [name, winner] of [
    ['axis-first', 'axis'],
    ['move-first', 'move'],
  ]) {
    await t.test(name, async () => {
      const { down, finished } = await gesture(page, name);
      if (isSplit) {
        assert.deepEqual(down.axis, ['start'], 'split control did not reach the Axis start');
        assert.deepEqual(down.move, ['start'], 'split control did not reach the Move start');
        assert.throws(() => assertStarts(down, winner), { code: 'ERR_ASSERTION' });
      } else {
        assertStarts(down, winner);
        assertFinished(finished, winner);
      }
    });
  }
  await t.test('reentrant Axis cancellation before ancestor Move', async () => {
    assertAncestor(await ancestorGesture(page), isSplit);
  });
  await t.test('disabled Axis leaves the native down available to ancestor Move', async () => {
    await disabledAncestorGesture(page);
  });
  await t.test('adopted Move target rejects an old-document synthetic down', async () => {
    const result = await page.evaluate(() => window.axisMoveOwnership.documentAdoptionProbe());
    assert.equal(result.sameOrigin, true);
    assert.equal(result.differentDocuments, true);
    assert.equal(result.frameConnected, true);
    assert.deepEqual(result.captures, [
      {
        trusted: false,
        currentIsParentDocument: true,
        targetIsMoveTarget: true,
        oldOwner: true,
        oldConnected: true,
        oldContainsTarget: true,
        adoptedSameTarget: true,
        newOwner: true,
        newConnected: true,
        newContainsTarget: true,
        oldStillContainsTarget: false,
      },
    ]);
    assert.deepEqual(result.stale, {
      synthetic: true,
      accepted: true,
      defaultPrevented: false,
      phases: [],
    });
    assert.deepEqual(result.fresh, {
      downSynthetic: true,
      upSynthetic: true,
      downAccepted: false,
      upAccepted: false,
      downDefaultPrevented: true,
      upDefaultPrevented: true,
      downPhases: ['start'],
      upPhases: ['start', 'end'],
    });
    assert.deepEqual(result.observations, [
      {
        kind: 'stale-down',
        trusted: false,
        currentIsTarget: true,
        targetIsMoveTarget: true,
        newOwner: true,
        connected: true,
        oldDocumentInPath: true,
        newDocumentInPath: false,
        defaultPrevented: false,
      },
      ...['fresh-down', 'fresh-up'].map((kind) => ({
        kind,
        trusted: false,
        currentIsTarget: true,
        targetIsMoveTarget: true,
        newOwner: true,
        connected: true,
        oldDocumentInPath: false,
        newDocumentInPath: true,
        defaultPrevented: true,
      })),
    ]);
  });
  assert.deepEqual(errors, []);
}

test('Vue Axis and the public Move host share native pointer ownership', async (t) => {
  const options = {
    source,
    files: [['vue3/axis-move-ownership-client.ts.in', 'axis-move-ownership-client.ts']],
    client: 'axis-move-ownership-client.ts',
  };
  const packages = await workspacePackages();
  const installed = await installPackages(t, packages);
  const normal = await openVueConsumer(t, 'vue3', { ...options, nodeModules: installed });
  const normalProof = await inspectBundle(normal, false);
  await t.test('installed consumer', (t) => exercise(t, normal, false));
  await t.test('split installed consumer', async (t) => {
    const split = await installPackages(t, packages, {
      '@proto.ui/adapter-base': ['@proto.ui/module-axis-input', '@proto.ui/module-base'],
    });
    const control = await openVueConsumer(t, 'vue3', { ...options, nodeModules: split });
    const splitProof = await inspectBundle(control, true);
    assert.equal(control.generated.get('Axis'), normal.generated.get('Axis'));
    await sameInstalledSources(normalProof, splitProof);
    await exercise(t, control, true);
  });
});
