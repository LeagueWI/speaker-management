const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const sandbox={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../program-flow-model.js'),'utf8'),sandbox);
const model=sandbox.window.LeagueProgramModel;
const copy=x=>JSON.parse(JSON.stringify(x));
const day='2027-05-13', next='2027-05-14';
const sessions=[{id:'s1',eventId:'e',date:day,time:'9 AM',title:'Session one'},{id:'s2',eventId:'e',date:day,time:'9 AM',title:'Session two'},{id:'s3',eventId:'e',date:next,time:'10 AM',title:'Next day'}];
function fixture(){return [{id:'heading',kind:'heading',date:day,title:'Welcome',notes:'Keep heading',sessionIds:[],labels:{}},{id:'group',kind:'sessions',date:day,time:'9 AM',heading:'Breakouts',notes:'Keep notes',sessionIds:['s1','s2'],labels:{s1:'A',s2:'B'}},{id:'break',kind:'activity',date:day,time:'10 AM',title:'Break',notes:'Keep break',sessionIds:[],labels:{}},{id:'tomorrow',kind:'sessions',date:next,time:'10 AM',sessionIds:['s3'],labels:{}}];}
test('row moves retain every field and survive save/reconcile',()=>{
 const rows=fixture(),before=copy(rows),original=copy(sessions);
 assert.equal(model.moveRow(rows,'break','heading','before'),true);
 assert.deepEqual(rows.map(r=>r.id),['break','heading','group','tomorrow']);
 assert.deepEqual(rows.find(r=>r.id==='break'),before[2]);
 assert.deepEqual(rows.find(r=>r.id==='group'),before[1]);
 const saved=copy(rows.map(model.cleanRow));
 assert.deepEqual(copy(model.reconcile(saved,sessions,'e')).map(r=>r.id),rows.map(r=>r.id));
 assert.deepEqual(sessions,original);
});
test('invalid, self, adjacent no-op and cross-day moves do not change data',()=>{
 const rows=fixture(),before=copy(rows);
 for(const args of [['group','tomorrow','before'],['missing','heading','before'],['group','group','after'],['group','heading','after'],['group','break','invalid']])assert.equal(model.moveRow(rows,...args),false);
 assert.deepEqual(rows,before);
});
test('split moves one session, preserves labels, headings, notes and session IDs after reload',()=>{
 const rows=fixture(),before=copy(sessions);
 assert.equal(model.splitAndMove(rows,'group','s2','break','after','split',{s1:'9 AM',s2:'9 AM'}),true);
 assert.deepEqual(rows.map(r=>r.id),['heading','group','break','split','tomorrow']);
 assert.deepEqual(copy(rows[1].sessionIds),['s1']);
 assert.equal(rows[1].heading,'Breakouts');assert.equal(rows[1].notes,'Keep notes');
 assert.equal(rows[1].labels.s1,'A');assert.equal(rows[3].labels.s2,'B');
 const restored=copy(model.reconcile(copy(rows.map(model.cleanRow)),sessions,'e'));
 assert.deepEqual(restored.map(r=>r.id),rows.map(r=>r.id));
 assert.deepEqual(restored.flatMap(r=>r.sessionIds).sort(),['s1','s2','s3']);
 assert.equal(restored[3].labels.s2,'B');assert.deepEqual(sessions,before);
});
test('split updates only display time for mixed group and rejects invalid moves',()=>{
 const rows=fixture();rows[1].manualGroup=true;rows[1].time='8 AM';
 const before=copy(rows);
 assert.equal(model.splitAndMove(rows,'group','s1','tomorrow','before','split',{s1:'8 AM',s2:'9 AM'}),false);
 assert.deepEqual(rows,before);
 assert.equal(model.splitAndMove(rows,'group','s1','break','before','split',{s1:'8 AM',s2:'9 AM'}),true);
 assert.equal(rows.find(r=>r.id==='group').time,'9 AM');
 assert.equal(rows.find(r=>r.id==='split').time,'8 AM');
});
