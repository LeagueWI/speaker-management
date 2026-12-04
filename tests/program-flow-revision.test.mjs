import test from 'node:test';
import assert from 'node:assert/strict';
import {upsertRecord} from '../functions/api/lib/jotform.js';

test('prevent a stale program flow or duplicate first save from replacing another edit',async ()=>{
 const snapshot={form:{id:'test'},records:[
  {type:'event',id:'workshop',payload:{}},
  {type:'program-flow',id:'workshop',payload:{eventId:'workshop',rows:[]},updatedAt:'new revision'}
 ]};
 for(const expectedUpdatedAt of [null,'older revision']){
  await assert.rejects(upsertRecord({},{
   type:'program-flow',id:'workshop',payload:{eventId:'workshop',rows:[]},expectedUpdatedAt
  },snapshot),e=>e.status===409);
 }
});
