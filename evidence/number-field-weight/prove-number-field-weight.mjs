// Reproduce the browser proof with two explicit, trusted source checkouts (or their merge).
// Usage: LIQUID_GLASS_REPO=<checkout> COMPILER_REPO=<checkout> CHROME_PATH=<chromium>
//        [EVIDENCE_OUTPUT=<new-output>] node prove-number-field-weight.mjs
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const repo = path.resolve(process.env.LIQUID_GLASS_REPO || "."),
  coord = path.resolve(process.env.COMPILER_REPO || repo);
const dir = process.env.EVIDENCE_OUTPUT
  ? path.resolve(process.env.EVIDENCE_OUTPUT)
  : await mkdtemp(path.join(tmpdir(), "liquid-glass-weight-"));
await mkdir(dir, { recursive: true });
const req = createRequire(path.join(repo, "packages/compiler/package.json"));
const { chromium } = req("playwright-core"),
  { build } = req("esbuild");
const src = (root, id) => import(pathToFileURL(path.join(root, id)).href);
const { createProtoProgram } = await src(
  repo,
  "packages/compiler/src/frontend.ts",
);
const { produceComponentIR } = await src(
  repo,
  "packages/compiler/src/producer.ts",
);
const { planMultiPartSharing } = await src(
  repo,
  "packages/compiler/src/multi-part.ts",
);
const { emitTargetSync } = await src(
  repo,
  "packages/compiler/src/target-dispatch.ts",
);
const parts = ["root", "input", "label", "increment", "decrement"];
const files = parts.map((name) =>
  path.join(
    repo,
    "packages/prototypes/liquid-glass/src/number-field",
    name + ".proto.ts",
  ),
);
const program = createProtoProgram({
  rootNames: files,
  currentDirectory: repo,
});
const checked = files.map((fileName, i) => {
  const part = parts[i],
    name = "LiquidGlassNumberField" + part[0].toUpperCase() + part.slice(1);
  const r = produceComponentIR(program, {
    fileName,
    exportName: "default",
    publicName: name,
  });
  assert.equal(r.status, "produced");
  assert.deepEqual(r.diagnostics, []);
  return {
    component: r.component,
    declarations: [...r.declarations].map(([k, v]) => [
      k,
      {
        name: v.name,
        fileName: path.relative(repo, v.fileName).split(path.sep).join("/"),
      },
    ]),
  };
});
const inputs = (x) =>
    x.map((p) => ({ ...p, declarations: new Map(p.declarations) })),
  policies = { minUsers: 1, pureFunctions: false };
await build({
  entryPoints: {
    browser: path.join(coord, "packages/compiler/src/browser.ts"),
  },
  bundle: true,
  platform: "browser",
  format: "esm",
  splitting: true,
  outdir: dir + "/multipart",
  tsconfig: path.join(repo, "tsconfig.json"),
});
function edit(checked, token) {
  if (token !== "font-medium" && token !== "font-bold")
    throw Error("Unrecognized Label weight");
  const data = structuredClone(checked),
    label = data.find(
      (p) => p.component.name === "LiquidGlassNumberFieldLabel",
    );
  const matches = label.component.behaviors
    .flatMap((b) => b.body)
    .filter(
      (s) =>
        s.kind === "return" &&
        s.value?.kind === "lit" &&
        s.value.value?.kind === "tokens" &&
        s.value.value.values.includes("font-medium"),
    );
  if (matches.length !== 1)
    throw Error("Expected one owned token in the Liquid Glass Label");
  const list = matches[0].value.value.values;
  list[list.indexOf("font-medium")] = token;
  return data;
}
assert.throws(() => edit(checked, "unregistered"), /Unrecognized Label weight/);
const script = String(edit);
const website = new Map();
const server = createServer(async (req, res) => {
  try {
    let p = new URL(req.url, "http://127.0.0.1").pathname;
    if (p === "/")
      return res
        .writeHead(200, { "content-type": "text/html" })
        .end(
          '<!doctype html><title>Liquid Glass authoring probe</title><script type="module">import * as M from "/compiler/browser.js";window.compile=M.compileComponents</script>',
        );
    if (p === "/edit.js")
      return res
        .writeHead(200, { "content-type": "text/javascript" })
        .end("export default " + script);
    if (/^\/compiler\/[\w.-]+\.js$/.test(p))
      return res
        .writeHead(200, { "content-type": "text/javascript" })
        .end(await readFile(dir + "/multipart/" + p.slice(10)));
    const x = website.get(p);
    if (x) return res.writeHead(200, { "content-type": x[0] }).end(x[1]);
    res.writeHead(404).end();
  } catch (e) {
    res.writeHead(500).end(String(e));
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  chromiumSandbox: true,
  args: ["--disable-dev-shm-usage"],
});
try {
  let previous;
  const compiler = await browser.newPage();
  await compiler.route("**/*", (r) =>
    new URL(r.request().url()).origin === base ? r.continue() : r.abort(),
  );
  await compiler.goto(base);
  await compiler.waitForFunction(() => typeof window.compile === "function");
  for (const token of ["font-medium", "font-bold"]) {
    const graph = await compiler.evaluate(
      async ({ checked, token, sharing }) => {
        const { default: edit } = await import("/edit.js");
        const edited = edit(checked, token);
        const result = await window.compile({
          inputs: edited.map((v) => ({
            ...v,
            declarations: new Map(v.declarations),
          })),
          target: "web-components",
          sharing,
        });
        return {
          code: result.parts.map((p) => p.code),
          warnings: result.parts.map((p) => p.warnings.map((w) => w.message)),
          modules: result.modules,
        };
      },
      { checked, token, sharing: policies },
    );
    const now = inputs(edit(checked, token)),
      plan = await planMultiPartSharing(now, "web-components", policies);
    const expected = now.map((v, i) =>
      emitTargetSync("web-components", v.component, {
        ...plan.parts[i],
        trustedHostTypes: false,
      }),
    );
    assert.deepEqual(graph.code, expected);
    assert.deepEqual(graph.modules, plan.modules);
    assert.deepEqual(
      graph.warnings.map((v) => v.length),
      [0, 0, 0, 0, 0],
    );
    if (previous)
      assert.deepEqual(
        graph.code.map((x, i) => x !== previous[i]),
        [false, false, true, false, false],
      );
    previous = graph.code;
    const art = path.join(dir, "product-" + token);
    await mkdir(art, { recursive: true });
    const names = now.map((p) => p.component.name);
    await Promise.all(
      names.map((n, i) => writeFile(path.join(art, n + ".ts"), graph.code[i])),
    );
    await Promise.all(
      graph.modules.map((m) => writeFile(path.join(art, m.fileName), m.text)),
    );
    const id = (n) =>
      "lg-" + n.replace("LiquidGlassNumberField", "").toLowerCase();
    const entry = names
      .map(
        (n) =>
          `import {${n}} from './${n}.ts'; customElements.define('${id(n)}',${n});`,
      )
      .join("\n");
    const bundle = await build({
      stdin: {
        contents: entry,
        resolveDir: art,
        sourcefile: "entry.ts",
        loader: "ts",
      },
      tsconfig: repo + "/tsconfig.json",
      platform: "browser",
      format: "iife",
      bundle: true,
      write: false,
      nodePaths: [repo + "/apps/www/node_modules", repo + "/node_modules"],
    });
    website.set("/product-" + token + ".js", [
      "text/javascript",
      bundle.outputFiles[0].contents,
    ]);
    const markup =
      '<!doctype html><html><meta charset=utf-8><style>body{font:24px system-ui,sans-serif;margin:24px} .font-medium,[data-pui-style~="font-medium"]{font-weight:500}.font-bold,[data-pui-style~="font-bold"]{font-weight:700}lg-root{display:grid;gap:12px;width:250px}lg-label{display:block}lg-increment,lg-decrement{cursor:pointer}</style><lg-root><lg-label>Quantity</lg-label><lg-input></lg-input><lg-increment>+</lg-increment><lg-decrement>−</lg-decrement></lg-root><script src="/product-' +
      token +
      '.js"></script></html>';
    website.set("/" + token, ["text/html", markup]);
    const page = await browser.newPage({
      viewport: { width: 440, height: 275 },
    });
    await page.route("**/*", (r) =>
      new URL(r.request().url()).origin === base ? r.continue() : r.abort(),
    );
    await page.goto(base + "/" + token);
    const label = page.locator("lg-label");
    const editor = page.locator("lg-input input:not([type=hidden])");
    await editor.waitFor();
    await editor.fill("46");
    await editor.press("Enter");
    await editor.blur();
    await page.locator("lg-increment").click();
    await page.waitForFunction(
      () => document.querySelector("lg-root").getValue() === 47,
    );
    const state = await label.evaluate((n) => ({
      weight: getComputedStyle(n).fontWeight,
      font: getComputedStyle(n).fontFamily,
      cls: n.className,
      style: n.getAttribute("data-pui-style"),
      root: n.closest("lg-root").value,
    }));
    assert.equal(state.weight, token === "font-medium" ? "500" : "700");
    assert.equal(state.root, 47);
    await page.screenshot({ path: art + "/capture.png" });
    console.log(
      JSON.stringify({
        token,
        weight: state.weight,
        value: state.root,
        parts: names.length,
        sharedModules: graph.modules.length,
        bytes: graph.code.map((v) => v.length),
      }),
    );
    await page.close();
  }
  console.log(
    "PASS: same-batch Chromium recompilation, node byte parity, bounded label edit, computed styling plus real step.",
  );
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
