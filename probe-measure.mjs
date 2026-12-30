// Throwaway probe (never merged): producer status of the 22 Shadcn 0.3 entries,
// one already migrated sibling, and one 0.4 wrapper over a 0.3 Base hook.
import path from 'node:path';
import { analyzeProtoProgram, createProtoProgram } from './packages/compiler/src/frontend.ts';
import { produceComponentIR } from './packages/compiler/src/producer.ts';

const root = process.cwd();
const rel = (f) => (f ? path.relative(root, f) : f);
const count = (values) =>
  values.reduce((c, v) => ((c[v] = (c[v] ?? 0) + 1), c), {});
const brief = (d) => ({
  code: d.code,
  category: d.category,
  message: String(d.message).slice(0, 300),
  file: rel(d.location?.file),
});

const S = 'packages/prototypes/shadcn/src/';
const entries = [
  [S + 'data-table/data-table.proto.ts', 'dataTableRoot'],
  [S + 'data-table/data-table.proto.ts', 'dataTableRow'],
  [S + 'data-table/data-table.proto.ts', 'dataTableCell'],
  [S + 'data-table/data-table.proto.ts', 'dataTableHeader'],
  [S + 'data-table/data-table.proto.ts', 'dataTableCaption'],
  [S + 'data-table/header-row.proto.ts', 'dataTableHeaderRow'],
  [S + 'table/caption.proto.ts', 'default'],
  [S + 'table/cell.proto.ts', 'default'],
  [S + 'table/header-cell.proto.ts', 'default'],
  [S + 'table/root.proto.ts', 'default'],
  [S + 'table/row.proto.ts', 'default'],
  [S + 'tree/tree.proto.ts', 'treeRoot'],
  [S + 'tree/tree.proto.ts', 'treeItem'],
  [S + 'tree/tree.proto.ts', 'treeGroup'],
  [S + 'tree/tree.proto.ts', 'treeToggle'],
  [S + 'virtual-list/virtual-list.proto.ts', 'virtualListRoot'],
  [S + 'virtual-list/virtual-list.proto.ts', 'virtualListViewport'],
  [S + 'virtual-list/virtual-list.proto.ts', 'virtualListContent'],
  [S + 'resizable/resizable.proto.ts', 'resizableRoot'],
  [S + 'resizable/resizable.proto.ts', 'resizablePanel'],
  [S + 'resizable/resizable.proto.ts', 'resizableHandle'],
  [S + 'carousel/carousel.proto.ts', 'carouselRoot'],
  [S + 'carousel/carousel.proto.ts', 'carouselViewport'],
  [S + 'carousel/carousel.proto.ts', 'carouselSlide'],
  [S + 'slider/field-thumb.proto.ts', 'default'],
  [S + 'slider/values-indicator.proto.ts', 'default'],
  [S + 'slider/values-label.proto.ts', 'default'],
  [S + 'slider/values-root.proto.ts', 'default'],
  [S + 'slider/values-thumb.proto.ts', 'default'],
  [S + 'slider/values-track.proto.ts', 'default'],
  [S + 'slider/values-value.proto.ts', 'default'],
  [S + 'message-scroller/message-scroller.proto.ts', 'messageScrollerRoot'],
  [S + 'message-scroller/message-scroller.proto.ts', 'messageScrollerViewport'],
  [S + 'transition/transition.proto.ts', 'default'],
  [S + 'toast/root.proto.ts', 'default'],
  [S + 'toast/viewport.proto.ts', 'default'],
  // already migrated siblings, for contrast
  [S + 'carousel/next.proto.ts', 'default'],
  [S + 'slider/root.proto.ts', 'default'],
  [S + 'toast/title.proto.ts', 'default'],
  [S + 'virtual-list/content.proto.ts', 'default'],
  // the probe: 0.4 Shadcn wrapper over a 0.3 Base hook
  [S + 'table/caption-probe04.proto.ts', 'default'],
];

for (const [file, exportName] of entries) {
  const abs = path.resolve(root, file);
  let out;
  try {
    const program = createProtoProgram({ rootNames: [abs], currentDirectory: root });
    const analysis = analyzeProtoProgram(program);
    const result = produceComponentIR(program, { fileName: abs, exportName, publicName: 'Probe' });
    out = {
      file,
      exportName,
      status: result.status,
      closureComplete: result.sourceClosure.complete,
      sourceValid: analysis.sourceValid,
      analysisComplete: analysis.analysisComplete,
      analysisByCategory: count(analysis.diagnostics.map((d) => d.category)),
      analysisFirst: analysis.diagnostics.slice(0, 3).map(brief),
      producerByCategory: count(result.diagnostics.map((d) => d.category)),
      producerFirst: result.diagnostics.slice(0, 3).map(brief),
      closureFiles: result.sourceClosure.files.length,
      baseFilesInClosure: result.sourceClosure.files
        .map((f) => rel(f.path))
        .filter((p) => p.startsWith('packages/prototypes/base/src/')),
    };
  } catch (error) {
    out = { file, exportName, error: String(error?.stack ?? error).slice(0, 600) };
  }
  console.log(JSON.stringify(out));
}
