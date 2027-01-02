// Authored root-only Table validity; no duplicate structural validator.
export const tableValiditySource = `
import {asAccessible,createAnatomyFamily,createContextKey,definePrototype,list,data,type PlainValue,type AccessibleRoleValue} from '@proto.ui/core/authoring';
const F=createAnatomyFamily('global-table-validity-probe',{
  roles:{root:{actions:{validate:[]}},caption:{},row:{},
    headerCell:{states:{rowSpan:'number',columnSpan:'number',headerKey:'string',headerKind:'string',headers:'data'}},
    cell:{states:{rowSpan:'number',columnSpan:'number',headers:'data'}}},
  cardinality:{root:{min:1,max:1},caption:{min:0,max:1},row:{min:1,max:'*'},headerCell:{min:1,max:'*'},cell:{min:1,max:'*'}},
  relations:[{kind:'contains',parent:'root',child:'row'},{kind:'contains',parent:'root',child:'caption'},{kind:'contains',parent:'row',child:'headerCell'},{kind:'contains',parent:'row',child:'cell'}]
});
const V=createContextKey<boolean>('global-table-probe-valid');
const ROW=createContextKey<string>('global-table-probe-row');
export const Root=definePrototype({name:'global-table-probe-root',setup(def){
  def.anatomy.claim(F,{role:'root'});
  const valid=def.state.define<boolean>('valid',{initialize:()=>false});
  def.context.provide(V,read=>read.get(valid));
  def.context.provide(ROW,()=> '');
  const validate=def.action('validate',(run)=>{
    if(run.anatomy.order.indexOfSelf(F)<0){run.set(valid,false);return;}
    run.set(valid,run.anatomy.order.tableValidity(F,{headerKeyState:'headerKey',headerKindState:'headerKind',headersState:'headers',rowSpanState:'rowSpan',columnSpanState:'columnSpan'}));
  });
  def.anatomy.subscribeParts(F,'caption',validate);
  def.anatomy.subscribeParts(F,'row',validate);
  def.anatomy.subscribeParts(F,'headerCell',validate);
  def.anatomy.subscribeParts(F,'cell',validate);
  def.lifecycle.onCreated(validate);
  def.expose.action('validate',validate);
  def.expose.state('valid',valid);
  asAccessible().role(def.derive<AccessibleRoleValue>('role',read=>read.get(valid)?'table':''));
  return r=>r.el('div',{},[r.slot()]);
}});
export const Caption=definePrototype({name:'global-table-probe-caption',setup(def){def.anatomy.claim(F,{role:'caption'});const v=def.context.consume(V);asAccessible().role(def.derive<AccessibleRoleValue>('role',read=>read.get(v)?'caption':''));return r=>r.el('div',{},[r.slot()]);}});
export const Row=definePrototype({name:'global-table-probe-row',setup(def){def.anatomy.claim(F,{role:'row'});const v=def.context.consume(V);const id=def.state.define<string>('id',{initialize:()=>''});def.context.provide(ROW,read=>read.get(id));const sync=def.action('sync',run=>{if(run.anatomy.order.indexOfSelf(F)<0){run.set(id,'');return;}run.set(id,run.anatomy.order.idOfSelf(F));});def.lifecycle.onCreated(sync);def.anatomy.subscribeParts(F,'row',sync);asAccessible().role(def.derive<AccessibleRoleValue>('role',read=>read.get(v)?'row':''));return r=>r.el('div',{},[r.slot()]);}});
export const Header=definePrototype({name:'global-table-probe-header',setup(def){
  def.anatomy.claim(F,{role:'headerCell'});
  const props=def.props.define({name:{type:'string',default:'a'},kind:{type:'string',default:'column'},headers:{type:'string-list',default:[]},rowSpan:{type:'number',default:1},columnSpan:{type:'number',default:1}});
  const v=def.context.consume(V),row=def.context.consume(ROW);
  const refs=def.derive<PlainValue>('refs',read=>data.of(read.get(props.headers)));def.expose.state('headers',refs);def.expose.state('headerKey',props.name);def.expose.state('headerKind',props.kind);def.expose.state('rowSpan',props.rowSpan);def.expose.state('columnSpan',props.columnSpan);
  const notify=def.action('notifyRoot',run=>{if(run.anatomy.order.indexOfSelf(F)<0)return;const roots=run.anatomy.order.partsOf(F,'root');if(roots.length===1)roots.at(0).call('validate');});
  def.observe([row,props.name,props.kind,props.headers,props.rowSpan,props.columnSpan],notify);def.lifecycle.onCreated(notify);
  const a=asAccessible();a.part(F,{key:props.name});a.role(def.derive<AccessibleRoleValue>('role',read=>read.get(v)?(read.get(props.kind)==='row'?'rowheader':'columnheader'):''));
  return r=>r.el('div',{},[r.slot()]);
}});
export const Cell=definePrototype({name:'global-table-probe-cell',setup(def){
  def.anatomy.claim(F,{role:'cell'});
  const props=def.props.define({rowSpan:{type:'number',default:1},columnSpan:{type:'number',default:1},headers:{type:'string-list',default:['a']}});
  const v=def.context.consume(V),row=def.context.consume(ROW);
  const refs=def.derive<PlainValue>('refs',read=>data.of(read.get(props.headers)));def.expose.state('headers',refs);def.expose.state('rowSpan',props.rowSpan);def.expose.state('columnSpan',props.columnSpan);
  const notify=def.action('notifyRoot',run=>{if(run.anatomy.order.indexOfSelf(F)<0)return;const roots=run.anatomy.order.partsOf(F,'root');if(roots.length===1)roots.at(0).call('validate');});
  def.observe([row,props.headers,props.rowSpan,props.columnSpan],notify);def.lifecycle.onCreated(notify);
  const a=asAccessible();a.role(def.derive<AccessibleRoleValue>('role',read=>read.get(v)?'cell':''));
  const active=def.derive<readonly string[]>('activeHeaders',read=>read.get(v)?read.get(props.headers):[]);a.relation('labelledBy',{target:{kind:'partGroup',family:F,role:'headerCell',keys:active}});
  return r=>r.el('div',{},[r.slot()]);
}});
export default definePrototype({name:'global-table-probe-shell',setup:()=>r=>r.el('div',{},[r.child(Root,{key:'root',props:{}}),r.child(Row,{key:'row',props:{}}),r.child(Caption,{key:'caption',props:{}}),r.child(Header,{key:'header',props:{}}),r.child(Cell,{key:'cell',props:{}})])});
`;
