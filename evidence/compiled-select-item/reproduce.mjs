// Run with node from a checked-out Proto-UI repo with its declared dependencies installed.
// Set CHROME_PATH to Chromium and EVIDENCE_OUTPUT optionally to a new local directory.
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { mkdir, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const repo = process.cwd(),
  dir = process.env.EVIDENCE_OUTPUT
    ? path.resolve(process.env.EVIDENCE_OUTPUT)
    : await mkdtemp(path.join(tmpdir(), "liquid-glass-select-"));
await mkdir(dir, { recursive: true });
const req = createRequire(path.join(repo, "packages/compiler/package.json"));
const pw = req("playwright-core"),
  { build } = req("esbuild");
const imp = (s) =>
  import(
    pathToFileURL(path.join(repo, "packages/compiler/src", s + ".ts")).href
  );
const { createProtoProgram } = await imp("frontend"),
  { produceComponentIR } = await imp("producer"),
  { planMultiPartSharing } = await imp("multi-part"),
  { emitTargetSync } = await imp("target-dispatch");
const parts = ["root", "trigger", "item"];
const files = parts.map((s) =>
  path.join(
    repo,
    "packages/prototypes/liquid-glass/src/select",
    s + ".proto.ts",
  ),
);
const p = createProtoProgram({ rootNames: files, currentDirectory: repo });
const inputs = files.map((fileName, i) => {
  const r = produceComponentIR(p, {
    fileName,
    exportName: "default",
    publicName: "GlassSelect" + parts[i][0].toUpperCase() + parts[i].slice(1),
  });
  assert.equal(r.status, "produced", JSON.stringify(r.diagnostics));
  return { component: r.component, declarations: r.declarations };
});
const plan = await planMultiPartSharing(inputs, "web-components", {
  minUsers: 1,
  pureFunctions: false,
});
for (const [i, t] of inputs.entries()) {
  await writeFile(
    path.join(dir, t.component.name + ".ts"),
    emitTargetSync("web-components", t.component, {
      ...plan.parts[i],
      trustedHostTypes: false,
    }),
  );
}
for (const m of plan.modules)
  await writeFile(path.join(dir, m.fileName), m.text);
const entry = inputs
  .map(
    (s, i) =>
      `import {${s.component.name}} from './${s.component.name}.ts';customElements.define('lg-${parts[i]}',${s.component.name});`,
  )
  .join("\n");
const b = await build({
  stdin: { contents: entry, resolveDir: dir, loader: "ts" },
  tsconfig: repo + "/tsconfig.json",
  bundle: true,
  format: "iife",
  platform: "browser",
  write: false,
  nodePaths: [repo + "/apps/www/node_modules", repo + "/node_modules"],
});
const browser = await pw.chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 180 } });
  await page.route("**/*", (r) => r.abort());
  page.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
  await page.setContent(
    "<style>body{margin:16px;font:14px system-ui}lg-root,lg-item,lg-trigger{display:block;min-height:26px}</style>",
  );
  await page.addScriptTag({ content: b.outputFiles[0].text });
  await page.evaluate(() => {
    let root = document.createElement("lg-root");
    root.defaultValue = "Two";
    const trigger = document.createElement("lg-trigger");
    trigger.textContent = "Choose";
    root.append(trigger);
    for (const v of ["Two", "Three"]) {
      const item = document.createElement("lg-item");
      item.value = v;
      item.textValue = v;
      const label = document.createElement("span");
      label.textContent = v;
      if (v === "Two") label.id = "label";
      item.append(label);
      root.append(item);
    }
    document.body.append(root);
  });
  await page.waitForTimeout(100);
  const f = () =>
    page.evaluate(() => {
      const root = document.querySelector("lg-root"),
        items = [...document.querySelectorAll("lg-item")];
      return {
        value: root.value,
        info: items.map((i) => [
          i.selected,
          i.getAttribute("aria-selected"),
          [...(i.shadowRoot ?? i).querySelectorAll("svg path")].map((p) =>
            p.getAttribute("d"),
          ),
        ]),
        labels: document.getElementById("label")?.textContent,
      };
    });
  let before = await f();
  console.log("before", JSON.stringify(before));
  await page.screenshot({ path: path.join(dir, "two.png") });
  await page.evaluate(() => {
    window.saved = document.querySelector("#label");
    let api = document.querySelector("lg-root");
    console.log(
      api.requestValue({
        value: "Three",
        textValue: "Three",
        reason: "keyboard",
      }),
    );
  });
  await page.waitForTimeout(150);
  let after = await f();
  console.log("after", JSON.stringify(after));
  await page.screenshot({ path: path.join(dir, "three.png") });
  assert.deepEqual(
    before.info.map((v) => v[2].length),
    [1, 0],
  );
  assert.deepEqual(
    after.info.map((v) => v[2].length),
    [0, 1],
  );
  assert.equal(before.value, "Two");
  assert.equal(after.value, "Three");
  assert.equal(
    await page.evaluate(
      () => window.saved === document.querySelector("#label"),
    ),
    true,
  );
  console.log("PASS real compiled WC single tick and preserved slotted node.");
} finally {
  await browser.close();
}
