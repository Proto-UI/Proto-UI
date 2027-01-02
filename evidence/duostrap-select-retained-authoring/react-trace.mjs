import assert from 'node:assert/strict';
import path from 'node:path';
import {writeFileSync} from 'node:fs';
const retain=process.env.SELECT_TEST_MODE==='retain';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { planMultiPartSharing } from '../src/multi-part.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
const repoRoot=path.resolve(import.meta.dirname,'../../..');
const names=['Root','Trigger','Content','Item','Value'];
const roots=names.map(n=>path.join(repoRoot,'packages/prototypes/duostrap/src/select',n.toLowerCase()+'.proto.ts'));
const actual=(await import('../../../apps/www/src/content/docs/demo-duostrap-select.demo.ts')).default;
const items=[];
function collect(node){if(!node||typeof node==='string')return;if(node.kind==='proto'&&node.prototypeId==='duostrap-select-item')items.push(node.props);for(const c of node.children??[])collect(c)}
collect(actual.root);
assert.ok(items.some(p=>p.value==='apple'&&p.textValue==='Apple'));
assert.ok(items.some(p=>p.value==='banana'&&p.textValue==='Banana'));
const pg=createProtoProgram({rootNames:roots,project:path.join(repoRoot,'tsconfig.json')});
const inputs=roots.map((fileName,i)=>{const r=produceComponentIR(pg,{fileName,publicName:names[i],exportName:retain&&i===2?"webRetainedSelectContent":"default"});assert.equal(r.status,'produced',JSON.stringify(r.diagnostics));assert.deepEqual(r.diagnostics,[]);return r});
const presence=inputs[2].component.capabilities.filter(c=>c.kind==='presence');
assert.equal(presence.length,1);
assert.equal(presence[0].policies?.content==='retain',retain);
function instrument() {
  Error.stackTraceLimit=35;
  const original=console.error;
  window.proofWarnings=[];
  window.proofPhase='pre-mount';
  console.error=(...args)=>{
    if(args.some(a=>String(a).includes('useInsertionEffect must not schedule updates'))) {
      window.proofWarnings.push({phase:window.proofPhase,text:args.map(String).join(' '),stack:new Error().stack});
    }
    original.apply(console,args);
  };
}
function mountReact() {
  const {
    Root,
    Trigger,
    Content,
    Item,
    Value,
    createElement: e,
    createRoot,
    flushSync,
  } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const root = createRoot(host);
  const draw = (label = 'Apple') =>
    flushSync(() =>
      root.render(
        e(
          Root,
          { defaultValue: 'apple' },
          e(Trigger, { accessibleLabel: 'Produce selector' }, e(Value, { placeholder: 'Select a fruit' })),
          e(
            Content,
            { position: 'popper' },
            e(Item, { value: 'apple', textValue: label }, label),
            e(Item, { value: 'banana', textValue: 'Banana' }, 'Banana')
          )
        )
      )
    );
  window.proofPhase='mount';
  draw();
  window.proofPhase='after mount';
  window.renameApple = draw;
  window.releaseFixture = () => flushSync(() => root.unmount());
}

function mountVue() {
  const { Root, Trigger, Content, Item, Value, h, createApp, ref, nextTick } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const label = ref('Apple');
  const app = createApp({
    render: () =>
      h(Root, { defaultValue: 'apple' }, () => [
        h(Trigger, { accessibleLabel: 'Produce selector' }, () => [
          h(Value, { placeholder: 'Select a fruit' }),
        ]),
        h(Content, { position: 'popper' }, () => [
          h(Item, { value: 'apple', textValue: label.value }, () => label.value),
          h(Item, { value: 'banana', textValue: 'Banana' }, () => 'Banana'),
        ]),
      ]),
  });
  app.mount(host);
  window.renameApple = async (value) => {
    label.value = value;
    await nextTick();
  };
  window.releaseFixture = () => app.unmount();
}

function mountVue2() {
  const { Root, Trigger, Content, Item, Value, Vue } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const vm = new Vue({
    data: () => ({ label: 'Apple', rendered: true }),
    render(h) {
      return h(
        'main',
        this.rendered
          ? [
              h(Root, { props: { defaultValue: 'apple' } }, [
                h(Trigger, { props: { accessibleLabel: 'Produce selector' } }, [
                  h(Value, { props: { placeholder: 'Select a fruit' } }),
                ]),
                h(Content, { props: { position: 'popper' } }, [
                  h(Item, { props: { value: 'apple', textValue: this.label } }, [this.label]),
                  h(Item, { props: { value: 'banana', textValue: 'Banana' } }, ['Banana']),
                ]),
              ]),
            ]
          : []
      );
    },
  }).$mount(host);
  window.renameApple = async (value) => {
    vm.label = value;
    await vm.$nextTick();
  };
  window.releaseFixture = async () => {
    vm.rendered = false;
    await vm.$nextTick();
    vm.$destroy();
    vm.$el.remove();
  };
}

function mountWebComponents() {
  const { Root, Trigger, Content, Item, Value } = window.consumer;
  for (const [name, part] of Object.entries({ Root, Trigger, Content, Item, Value })) {
    const tag = 'retained-select-' + name.toLowerCase();
    if (!customElements.get(tag)) customElements.define(tag, part);
  }
  const host = document.body.appendChild(document.createElement('main'));
  const root = new Root(),
    trigger = new Trigger(),
    content = new Content(),
    value = new Value();
  root.defaultValue = 'apple';
  trigger.accessibleLabel = 'Produce selector';
  value.placeholder = 'Select a fruit';
  content.position = 'popper';
  const item = (value, label) => {
    const node = new Item();
    node.value = value;
    node.textValue = label;
    node.append(document.createTextNode(label));
    return node;
  };
  const apple = item('apple', 'Apple'),
    banana = item('banana', 'Banana');
  const appleText = apple.firstChild;
  content.append(apple, banana);
  trigger.append(value);
  root.append(trigger, content);
  host.append(root);
  window.renameApple = (label) => {
    apple.textValue = label;
    appleText.textContent = label;
  };
  window.appendFixtureOption = () => {
    window.extraFixtureOption = item('gamma', 'Gamma');
    content.append(window.extraFixtureOption);
  };
  window.removeFixtureOption = () => window.extraFixtureOption.remove();
  window.releaseFixture = () => host.remove();
}

async function exercise(page, retain, target, mountAgain) {
  page.setDefaultTimeout(3500);
  const trigger = page.getByRole('combobox');
  await trigger.waitFor();
  assert.equal(
    (await trigger.innerText()).trim(),
    retain || target === 'web-components' ? 'Apple' : 'apple'
  );
  const closed = await page.evaluate(() => {
    const options = [...document.querySelectorAll('[role=option]')];
    window.firstOptions = options;
    options[0]?.focus();
    return {
      instances: options.length,
      hidden: options.every((node) => node.getClientRects().length === 0),
      inert: options.every((node) => {
        const holder = node.closest('[inert][aria-hidden=true]');
        return holder && getComputedStyle(holder).display === 'none';
      }),
      focused: options.includes(document.activeElement),
    };
  });
  assert.deepEqual(closed, {
    instances: retain ? 2 : 0,
    hidden: true,
    inert: true,
    focused: false,
  });
  if (retain) {
    await page.evaluate(() => {window.proofPhase='closed rename';window.renameApple('Apple v2')});
    await page.waitForFunction(() =>
      document.querySelector('[role=combobox]').textContent.includes('Apple v2')
    );
    if (target === 'web-components') {
      // A caller can insert/remove a real slotted item while the holder is closed.
      await page.evaluate(() => window.appendFixtureOption());
      await page.waitForFunction(() => {
        const options = [...document.querySelectorAll('[role=option]')];
        return (
          options.length === 3 &&
          options.every(
            (node) =>
              node.getClientRects().length === 0 && node.closest('[inert][aria-hidden=true]')
          )
        );
      });
      await page.evaluate(() => window.removeFixtureOption());
      await page.waitForFunction(() => document.querySelectorAll('[role=option]').length === 2);
    }
  }
  await page.evaluate(()=>window.proofPhase="open");
  await trigger.click();
  const option = page.getByRole('option', { name: 'Banana' });
  await option.waitFor();
  if (retain) {
    assert.equal(
      await page.evaluate(
        () =>
          [...document.querySelectorAll('[role=option]')].every(
            (node, index) => node === window.firstOptions[index]
          ) && window.firstOptions.every((node) => !node.closest('[inert]'))
      ),
      true
    );
  }
  await page.evaluate(()=>window.proofPhase="select/close");
  await option.click();
  await page.waitForFunction(() => document.querySelector('[role=combobox][aria-expanded=false]'));
  assert.equal((await trigger.innerText()).trim(), 'Banana');
  if (!retain) {
    await page.waitForFunction(() => document.querySelectorAll('[role=option]').length === 0);
    await page.evaluate(() => {window.proofPhase='unmount';window.releaseFixture()});
    return;
  }
  const closedCommit = () =>
    window.firstOptions.every(
      (node) =>
        node.isConnected &&
        node.getClientRects().length === 0 &&
        node.closest('[inert][aria-hidden=true]')
    ) && !window.firstOptions.includes(document.activeElement);
  // A trigger's aria-expanded publication and the retained overlay view commit
  // can be scheduled independently. Require the actual withdrawal before reopening.
  await page.waitForFunction(closedCommit);
  assert.equal(await page.evaluate(closedCommit), true);
  if (target === 'web-components')
    assert.equal(
      await page.evaluate(
        () => document.activeElement === document.querySelector('[role=combobox]')
      ),
      true
    );
  await page.evaluate(()=>window.proofPhase='reopen');
  await trigger.click();
  await option.waitFor();
  assert.equal(await option.getAttribute('aria-selected'), 'true');
  assert.equal(
    await page.evaluate(() =>
      [...document.querySelectorAll('[role=option]')].every(
        (node, index) => node === window.firstOptions[index]
      )
    ),
    true
  );
  await page.evaluate(()=>window.proofPhase='escape/close');
  await trigger.press('Escape');
  await page.waitForFunction(() => document.querySelector('[role=combobox][aria-expanded=false]'));
  if (target === 'web-components') {
    await page.waitForFunction(closedCommit);
    assert.equal(await page.evaluate(closedCommit), true);
    assert.equal(
      await page.evaluate(
        () => document.activeElement === document.querySelector('[role=combobox]')
      ),
      true
    );
  }
  await page.evaluate(() => {window.proofPhase='unmount';window.releaseFixture()});
  assert.equal(
    await page.evaluate(() => window.firstOptions.every((node) => !node.isConnected)),
    true
  );
  if (mountAgain) {
    // A framework or native host must remove its holder when its owner dies while
    // the portal is physically elsewhere, not only after the normal close path.
    await page.evaluate(mountAgain);
    await trigger.waitFor();
    await trigger.click();
    await option.waitFor();
    const portalled = await page.evaluate(() => {
      window.openOptions = [...document.querySelectorAll('[role=option]')];
      const root = window.openOptions[0].closest('[role=listbox]');
      window.openHolder = root?.parentElement;
      return window.openHolder?.parentNode === document.body;
    });
    assert.equal(portalled, true);
    await page.evaluate(() => {window.proofPhase='unmount';window.releaseFixture()});
    assert.equal(
      await page.evaluate(
        () =>
          !window.openHolder.isConnected &&
          window.openOptions.every((node) => !node.isConnected) &&
          document.querySelectorAll('[role=option]').length === 0
      ),
      true
    );
  }
}

const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,chromiumSandbox:true,args:['--disable-dev-shm-usage','--disable-background-networking']});
try {
 const target='react',fn=mountReact;
 const plan=await planMultiPartSharing(inputs,target,{pureFunctions:false});
 const imports=Object.fromEntries(plan.modules.map(module=>[module.specifier,module.text]));
 const source=names.map((name,index)=>{imports[name]=emitters[target](inputs[index].component,{shared:new Map([...plan.parts[index].shared].map(([key,value])=>[key,'generated:'+value]))});return 'export { '+name+' } from "generated:'+name+'";'}).join('\n');
 const blocked=[],runtimeErrors=[],consoleWarnings=[];
 let trace,generatedLines=null;
 const wrapped={newPage:async()=>{const page=await browser.newPage({serviceWorkers:'block'});await page.route(/^https?:/,r=>{blocked.push(r.request().url());return r.abort()});page.on('console',m=>{if(m.text().includes('useInsertionEffect must not schedule updates'))consoleWarnings.push({text:m.text(),location:m.location()});else if(m.type()==='error'||/recursive|stack overflow/i.test(m.text()))runtimeErrors.push(m.text())});await page.evaluate(instrument);
 const addScriptTag=page.addScriptTag.bind(page);
 page.addScriptTag=async options=>{const bundle=options.content?.split('\n')??[];generatedLines=bundle.length;writeFileSync(path.join(process.env.SELECT_EXPORT_PROOF,process.env.SELECT_TEST_MODE+'-react-bundle.js'),options.content??'');return addScriptTag(options)};
 return page}};
 await inputTraces(wrapped,target,names,{select:source},fn,{imports,build:'development',exercise:async page=>{await exercise(page,retain,target);trace=await page.evaluate(()=>window.proofWarnings)}});
 assert.deepEqual(blocked,[]);assert.deepEqual(runtimeErrors,[]);assert.equal(trace.length,consoleWarnings.length);
 const counts={};for(const warning of trace)counts[warning.phase]=(counts[warning.phase]??0)+1;
 const result={mode:process.env.SELECT_TEST_MODE,target,generatedLines,functionalPass:true,initial:retain?'Apple':'apple',warningCount:trace.length,counts,first:trace[0]??null,firstByPhase:Object.fromEntries(Object.keys(counts).map(phase=>[phase,trace.find(w=>w.phase===phase)])),consoleFirst:consoleWarnings[0]??null,otherRuntimeErrors:runtimeErrors.length,external:blocked.length,strictConsoleClean:trace.length===0};
 writeFileSync(path.join(process.env.SELECT_EXPORT_PROOF,process.env.SELECT_TEST_MODE+'-react-trace.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result,null,2));
}finally{await browser.close()}
