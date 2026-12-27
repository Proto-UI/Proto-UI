import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { PartDomain } from '@proto.ui/compiler/support/anatomy';
import { bindScrollSurface, createWebMoveGestureHost } from '@proto.ui/compiler/support/viewport';
import { createParts, webEmitters, openDom, flush } from './fixtures/web-hosts.mjs';
import { inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';

const ids = ['base/scroll-area/viewport','shadcn/scroll-area/viewport'];
const component = createParts(ids, {
  'base/illegal-surface-write': `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({name:'illegal-surface-write',setup(def){
      const surface = def.view.scroll({mode:'both'});
      const write = def.action('write', run => run.set(surface.horizontal.position as never, 1));
      def.expose.action('write', write);
      return r => r.el('div',{},[]);
    }});`,
});

test('scroll facts cannot be written by authored actions', () => {
  assert.throws(() => component('base/illegal-surface-write'), /read-only/);
});

test('dual-axis declarations reject malformed chrome, single-axis inputs and incomplete facts', () => {
  const ir = component(ids[0]);
  for (const emit of [emitGpui, emitFlutter]) assert.throws(() => emit(ir), {code:'host-lowering'});
  for (const edit of [
    (cap) => { cap.meta.chrome.scope = 'missing'; },
    (cap) => { cap.meta.chrome.thumbRole = 'missing'; },
    (cap) => { cap.meta.chrome.orientationExpose = 'missing'; },
    (cap) => { cap.mode = 'horizontal'; },
    (cap) => { cap.inputs.push({name:'position',fn:'missing'}); },
    (_, domain) => { domain.entries.pop(); },

  ]) {
    const copy = structuredClone(ir);
    edit(copy.capabilities.find(c => c.kind==='scroll'), copy.domains.find(d => d.kind==='scroll'));
    assert.throws(() => webEmitters.react(copy), {code:'ir-shape'});
  }
  const reordered = structuredClone(ir);
  reordered.domains.find(d => d.kind === 'scroll').entries.reverse();
  assert.throws(() => webEmitters.react(reordered), {code:'type-mismatch'});
});

async function mountSurface({target,name}) {
  const {createRoot,createElement,flushSync,createApp,Vue} = window.consumer;
  const Part = window.consumer[name];
  document.body.innerHTML='<button id="before">Before</button><main></main><button id="after">After</button>';
  const main = document.querySelector('main');
  let instance;
  if(target==='react') {
    const root = createRoot(main);
    flushSync(()=>root.render(createElement(Part,{ref: value => {instance=value;}})));
  } else if(target==='vue2') {
    const vm = new Vue({render: h=>h(Part,{ref:'part'})}).$mount(main.appendChild(document.createElement('div')));
    instance=vm.$refs.part.handle;
  } else if(target==='vue3') instance=createApp(Part).mount(main);
  else {
    customElements.define('test-scroll-viewport',Part);
    instance=main.appendChild(document.createElement('test-scroll-viewport'));
  }
  const root=main.querySelector('[data-pui-scroll-projection]');
  Object.assign(root.style,{display:'block',width:'100px',height:'100px'});
  const child=root.appendChild(document.createElement('div'));
  child.style.cssText='width:50px;height:50px';
  window.surface={root,child,instance};
  return root.getAttribute('role');
}

async function checkSurface(page) {
  const focused = () => page.evaluate(()=>document.activeElement === window.surface.root);
  const tab = () => page.keyboard.press('Tab');
  const resize = (width,height) => page.evaluate(([w,h])=> {
    Object.assign(window.surface.child.style,{width:w+'px',height:h+'px'});
  },[width,height]);
  await page.waitForFunction(()=>window.surface.root.tabIndex===-1);
  await page.locator('#before').focus();
  await tab();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'after');
  await resize(300,50);
  await page.waitForFunction(()=>window.surface.root.tabIndex===0 && window.surface.instance.canScrollRight);
  assert.equal(await focused(),false);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focused(),true);
  assert.equal(await page.evaluate(()=>window.surface.instance.canScrollDown),false);
  await resize(300,400);
  await page.waitForFunction(()=>window.surface.instance.canScrollDown);
  await page.evaluate(()=>{const {root}=window.surface; root.dir='rtl';root.scrollLeft=-100;root.scrollTop=150;});
  await page.waitForFunction(()=>{const {instance:s}=window.surface;return s.scrollXPosition===0.5 && s.scrollYPosition===0.5;});
  await page.evaluate(()=>{window.surface.root.scrollTop=300;});
  await page.waitForFunction(()=>!window.surface.instance.canScrollDown);
  assert.deepEqual(await page.evaluate(()=>{const {instance:s}=window.surface;return [s.scrollXPosition,s.scrollYPosition,s.canScrollLeft,s.canScrollUp];}),[0.5,1,true,true]);
  await resize(50,50);
  await page.waitForFunction(()=>window.surface.root.tabIndex===-1);
  assert.equal(await focused(),true);
  await tab();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'after');
  await page.evaluate(()=>window.surface.root.focus());
  assert.equal(await focused(),true);
}

test('dual-axis Web surfaces update independent RTL facts and sequential focus on resize',async t=>{
  const browser=await chromium.launch({executablePath:process.env.PUI_CHROMIUM_EXECUTABLE});
  t.after(()=>browser.close());
  const base=component(ids[0]);
  const styled=component(ids[1]);
  for (const [target,emit] of Object.entries(webEmitters)) await t.test(target, async()=>{
    typecheckNativeModule(emit(base),target);
    const source=emit(styled);
    typecheckNativeModule(source,target);
    const result=await inputTraces(browser,target,'Part',{viewport:source},mountSurface,{exercise:checkSurface});
    assert.equal(result.viewport,null);
  });
});

test('composed tracks skip missing surfaces and retire the drag when a thumb leaves',async t=>{
  const {window}=openDom();
  const controller=new AbortController();
  t.after(async()=>{controller.abort();await window.happyDOM.close();});
  const domain=new PartDomain();
  const element=(parent=document.body)=>parent.appendChild(document.createElement('div'));
  const root=element();
  Object.defineProperties(root,{clientWidth:{value:100},clientHeight:{value:100},scrollWidth:{value:200},scrollHeight:{value:400}});
  const control=(direction)=>{
    const track=element();
    const thumb=element(track);
    Object.defineProperties(track,{clientWidth:{value:100},clientHeight:{value:100}});
    domain.join('rail', track, ()=>({direction:()=>direction}));
    const attach=()=>domain.join('grip',thumb,()=>({}));
    return {track,thumb,attach,leave:attach()};
  };
  const x=control('horizontal');
  domain.join('rail',element(),()=>assert.fail('no target'),()=>null);
  const y=control('vertical');
  const connect=bindScrollSurface(root,controller.signal,'composed',createWebMoveGestureHost(),()=>{});
  const off=connect(domain,{},'rail','grip','direction');
  const size=thumb=>thumb.style.getPropertyValue('--proto-ui-scroll-thumb-size');
  assert.deepEqual([size(x.thumb),size(y.thumb)],['50px','25px']);
  document.body.prepend(y.track);
  await flush();
  assert.deepEqual([size(x.thumb),size(y.thumb)],['50px','25px']);
  let captured=false;
  Object.assign(y.thumb,{setPointerCapture(){captured=true;},hasPointerCapture(){return captured;},releasePointerCapture(){captured=false;}});
  const pointer=(type,clientY)=>y.thumb.dispatchEvent(new window.PointerEvent(type,{pointerId:4,pointerType:'mouse',isPrimary:true,clientY,clientX:5,button:0,buttons:1,bubbles:true,cancelable:true}));
  pointer('pointerdown',5);
  assert.equal(captured,true);
  pointer('pointermove',30);
  assert.equal(root.scrollTop,100);
  assert.equal(root.scrollLeft,0);
  y.leave();
  await flush();
  assert.equal(captured,false);
  assert.equal(size(y.thumb),'');
  pointer('pointermove',45);
  assert.equal(root.scrollTop,100);
  y.attach();
  await flush();
  assert.equal(size(y.thumb),'25px');
  pointer('pointerdown',5);
  assert.equal(captured,true);
  pointer('pointercancel',5);
  assert.equal(captured,false);
  off();
  assert.equal(size(x.thumb),'');
  assert.equal(size(y.thumb),'');
  controller.abort();
  assert.equal(root.getAttribute('data-pui-scroll-projection'),null);
});
