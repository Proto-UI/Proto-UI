// One authored source used by the compiled and real Adapter group conformance tests.
export const partGroupSource = `
import {definePrototype, createAnatomyFamily, asAccessible} from '@proto.ui/core/authoring';
const FAMILY=createAnatomyFamily('ordered-relation-family',{
  roles:{root:{},headerCell:{},cell:{}},
  cardinality:{root:{min:1,max:1},headerCell:{min:0,max:10},cell:{min:0,max:10}},
  relations:[
    {kind:'contains',parent:'root',child:'headerCell'},
    {kind:'contains',parent:'root',child:'cell'},
  ],
});
export const Root=definePrototype({
  name:'part-group-root',
  setup(def){def.anatomy.claim(FAMILY,{role:'root'});asAccessible().role('table');return r=>r.el('div',{},[r.slot()]);}
});
export const Header=definePrototype({
  name:'part-group-header',
  setup(def){
    def.anatomy.claim(FAMILY,{role:'headerCell'});
    const props=def.props.define({name:{type:'string',default:'first'}});
    asAccessible().role('columnheader');asAccessible().part(FAMILY,{key:props.name});
    return r=>r.el('div',{},[r.slot()]);
  }
});
export const Cell=definePrototype({
  name:'part-group-cell',
  setup(def){
    def.anatomy.claim(FAMILY,{role:'cell'});
    const props=def.props.define({headers:{type:'string-list',default:['first','second']}});
    asAccessible().role('cell');
    asAccessible().relation('labelledBy',{target:{kind:'partGroup',family:FAMILY,role:'headerCell',keys:props.headers}});
    return r=>r.el('div',{},[r.slot()]);
  }
});
export default definePrototype({
  name:'part-group-shell',
  setup(){return r=>r.el('div',{},[
    r.child(Root,{key:'r',props:{}}),
    r.child(Header,{key:'h',props:{}}),
    r.child(Cell,{key:'c',props:{}}),
  ]);}
});`;
