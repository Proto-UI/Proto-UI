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
const parts = ["root","trigger","value","content","surface","viewport","group","label","separator","item","item-text"];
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
    publicName: "GlassSelect" + parts[i].split("-").map(a=>a[0].toUpperCase()+a.slice(1)).join(""),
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
    const el = (name,props={},...kids) => {const n=document.createElement("lg-"+name);Object.assign(n,props);n.append(...kids);return n;};
    document.body.append(el("root",{defaultValue:"Two"},el("trigger",{},el("value")),el("content",{},el("surface",{},el("viewport",{},el("group",{},el("label",{},"Numbers"),el("separator"),...["Two","Three"].map((v)=>el("item",{value:v,textValue:v},el("item-text",v==="Two"?{id:"label"}:{},v)))))))));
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
          (i.shadowRoot??i).querySelector('[role="option"]')?.getAttribute("aria-selected"),
          [...(i.shadowRoot ?? i).querySelectorAll("svg path")].map((p) =>
            p.getAttribute("d"),
          ),
        ]),
        labels: document.getElementById("label")?.textContent,
      };
    });
  console.log("grouped definitions",inputs.length,plan.modules.length);
  await page.locator("lg-trigger").click(); await page.waitForFunction(()=>document.querySelector("lg-root").open===true);
  console.log("opened",await page.locator("lg-root").evaluate(r=>[r.open,r.value]));
  await page.waitForFunction(()=>document.querySelectorAll("lg-item").length===2);
  let before = await f();
  console.log("before", JSON.stringify(before));
  await page.screenshot({ path: path.join(dir, "two.png") });
  await page.evaluate(()=>{window.saved=document.querySelector("#label");});
  await page.locator("lg-item").nth(1).click({timeout:8000}); 
  await page.waitForFunction(()=>document.querySelector("lg-root").open===false && document.querySelector("lg-root").value==="Three");
  await page.waitForTimeout(750);
  await page.locator("lg-trigger").click();
  await page.waitForFunction(()=>document.querySelector("lg-root").open===true && document.querySelectorAll("lg-item").length===2);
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
  assert.equal(await page.locator("lg-root").evaluate(r=>r.open),true);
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
