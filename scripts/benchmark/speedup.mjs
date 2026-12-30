// 输入为编译基准的 JSON 文件或 website.mjs 的完整日志。各次运行独立计算。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

// 假设只消除一个阶段。按同一次采样相除，保留计时波动之间的关联。
function estimate(name, total, fixed, removed) {
  assert.ok(total.length > 0 && total.length === fixed.length, name);
  const ceilings = total.map((ms, i) => {
    assert.ok(Number.isFinite(ms) && fixed[i] > 0 && fixed[i] <= ms, name);
    return ms / fixed[i];
  });
  const medianMs = median(total);
  const medianCeiling = median(ceilings);
  console.log(
    JSON.stringify({
      name,
      n: total.length,
      medianMs,
      targetMs: medianMs / 10000,
      removed,
      medianCeiling,
      remainingFactor: 10000 / medianCeiling,
    })
  );
}

function compiler(data) {
  if (data.workloads) {
    const { coldProcess, single, sharedProgram, editIncremental } = data.workloads;
    const { wallSamplesMs, compileSamplesMs } = coldProcess;
    const startup = wallSamplesMs.map((ms, i) => ms - compileSamplesMs[i]);
    estimate('cold', wallSamplesMs, startup, 'compile');
    estimate('single', single.samplesMs, single.prepareSamplesMs, 'emit');
    estimate('sharedProgram', sharedProgram.samplesMs, sharedProgram.prepareSamplesMs, 'emit');
    const { editedSamplesMs, editLookupSamplesMs } = editIncremental;
    estimate('edit', editedSamplesMs, editLookupSamplesMs, 'afterLookup');
    return;
  }
  for (const { checkout, metrics } of data.runs) {
    for (const [name, row] of Object.entries(metrics)) {
      estimate(`${checkout}/${name}`, row.samplesMs, row.prepareSamplesMs, 'emit');
    }
  }
}

function website(text) {
  const prefix = '[website-benchmark] ';
  const rows = text
    .split('\n')
    .filter((line) => line.startsWith(prefix))
    .map((line) => JSON.parse(line.slice(prefix.length)));
  const stage = (name) => {
    const matches = rows.filter((row) => row.stage === name);
    assert.equal(matches.length, 1, name);
    if (name !== 'preview' && name !== 'check') assert.equal(matches[0].status, 0, name);
    return matches[0];
  };
  const style = stage('style').ms;
  const generate = style + stage('tokens').ms;
  estimate('generation', [generate], [style], 'tokens');
  const other = generate + stage('sitemap').ms;
  estimate('site', [other + stage('build').ms], [other], 'build');
  const check = stage('check');
  assert.ok(check.status === 0 || check.status === 1, 'check');
  // 诊断失败也记录发现问题所需的时间，保留失败状态，避免混入成功样本。
  const diagnostics = check.status === 0 ? 'diagnostics' : 'diagnostics (exit 1)';
  estimate(diagnostics, [generate + check.ms], [generate], 'check');
  if (check.status !== 0) process.exitCode = 1;
  const { samples } = stage('preview');
  estimate(
    'preview',
    samples.map((s) => s.mountedMs),
    samples.map((s) => s.responseStartMs),
    'afterTTFB'
  );
}

const files = process.argv.slice(2);
assert.ok(files.length, '请传入编译基准 JSON 或官网基准日志路径');
for (const file of files) {
  const text = readFileSync(file, 'utf8').trim();
  if (text.startsWith('{')) compiler(JSON.parse(text));
  else website(text);
}
