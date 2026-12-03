import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker, {SpeakerWriteQueue} from '../src/index.js';

const types = {events:'event', sessions:'session', speakers:'speaker', programBlocks:'program-block',
  programFlows:'program-flow', communications:'communication', emailTemplates:'email-template'};
const minimal = Object.fromEntries(Object.keys(types).map(k => [k, []]));
minimal.events.push({id:'event'});
minimal.sessions.push({id:'first',eventId:'event'}, {id:'second',eventId:'event'});
minimal.speakers.push({id:'original',firstName:'Alex',email:'alex@example.invalid',sessionId:'first',eventId:'event',notes:'Original notes'});

test('restore snapshot, concurrently link, change details and remove assignments through the Worker', async t => {
  const input = process.env.SPEAKER_TEST_SNAPSHOT ? JSON.parse(readFileSync(process.env.SPEAKER_TEST_SNAPSHOT)).state : minimal;
  const env = {JOTFORM_API_KEY:'test',JOTFORM_DATA_FORM_ID:'test'};
  const queue = new SpeakerWriteQueue({}, env);
  env.SPEAKER_WRITES = {idFromName: n => n, get: () => queue};
  const rows = new Map();
  let serial = 0;
  for (const [collection,type] of Object.entries(types)) {
    for (const {id,_updatedAt,...payload} of input[collection]) {
      const key = String(++serial);
      rows.set(key,{id:key,answers:{1:{answer:type},2:{answer:id},3:{answer:JSON.stringify(payload)},4:{answer:_updatedAt || 'initial'}}});
    }
  }
  t.mock.method(globalThis,'fetch',async (url,options={}) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/questions')) return Response.json({content:['recordType','recordId','payloadJson','updatedAt'].map((name,i)=>({name,qid:String(i+1)}))});
    if (path.endsWith('/submissions') && !options.method) return Response.json({content:[...rows.values()]});
    const key = path.endsWith('/submissions') ? String(++serial) : path.split('/').pop();
    if (options.method === 'DELETE') rows.delete(key);
    else {
      const row = rows.get(key) || {id:key,answers:{}};
      for (const [name,answer] of options.body) row.answers[name.match(/\d+/)[0]] = {answer};
      rows.set(key,row);
    }
    return Response.json({content:{submissionID:key}});
  });
  const request = async (path,method='GET',body) => {
    const response = await worker.fetch(new Request('https://test.invalid'+path,{method,body:body && JSON.stringify(body)}),env,{});
    const result = await response.json();
    assert.equal(response.status,200,result.error);
    return result;
  };
  const state = async () => (await request('/api/state')).state;
  const saved = await state();
  if (process.env.SPEAKER_TEST_SNAPSHOT) assert.deepEqual(saved,input);
  const original = saved.speakers[0];
  const session = saved.sessions.find(s=>s.id!==original.sessionId && !saved.speakers.some(p=>p.email===original.email && p.sessionId===s.id));
  const link = () => request('/api/assignment','POST',{speakerId:original.id,sessionId:session.id});
  const before = structuredClone([...rows.values()]);
  const [a,b] = await Promise.all([link(),link()]);
  assert.equal(a.id,b.id);
  assert.deepEqual([...rows.values()].slice(0,before.length),before);
  const linked = await state();
  assert.equal(linked.speakers.length,saved.speakers.length+1);
  const added = linked.speakers.find(s=>s.id===a.id);
  assert.equal(added.email,original.email);
  assert.equal(added.notes,'');
  await request('/api/batch','POST',{records:[{type:'speaker',id:a.id,payload:{logisticsStatus:'Sent'}}]});
  assert.equal((await state()).speakers.find(s=>s.id===original.id).logisticsStatus,original.logisticsStatus);
  assert.equal((await state()).speakers.find(s=>s.id===a.id).logisticsStatus,'Sent');
  await request('/api/record?type=speaker&id='+a.id,'DELETE');
  assert.deepEqual(await state(),saved);
  const {id} = await link();
  await request('/api/record','POST',{type:'speaker',id,payload:{organization:'Updated contact',notes:'Second session only'}});
  const edited = await state();
  assert.equal(edited.speakers.find(s=>s.id===original.id).organization,'Updated contact');
  assert.equal(edited.speakers.find(s=>s.id===original.id).notes,original.notes);
  await request('/api/record?type=speaker&id='+original.id,'DELETE');
  assert.equal((await state()).speakers.find(s=>s.id===id).organization,'Updated contact');
  assert.deepEqual((await state()).communications,saved.communications);
});
