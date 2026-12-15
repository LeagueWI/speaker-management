(()=>{
'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const model=window.LeagueProgramModel;
const uid=()=> 'flow_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8);
let data={events:[],sessions:[],speakers:[],programBlocks:[],programFlows:[]},eventId='',rows=[],dirty=false,busy=false;
const drafts = new Map();
let baseRevision = null;
let refreshSequence = 0;
let pendingState = null;
let draggedRowId = null;
const event=()=>data.events.find(e=>e.id===eventId);
const sess=id=>data.sessions.find(s=>s.id===id&&s.eventId===eventId);
const ix=id=>rows.findIndex(r=>r.id===id);
const labelDate=x=>x?new Date(x+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'}):'Date not assigned';
function room(s){
 if(!s)return'';
 if(String(s.room||'').trim())return s.room;
 const b=data.programBlocks.find(b=>b.id===s.blockId);
 const l=(event()?.programLayouts||[]).find(l=>l.id===b?.layoutId);
 return l?.columns?.find(c=>c.id===s.columnId)?.room||'';
}
function speakerNames(id){
 return data.speakers.filter(x=>x.sessionId===id&&x.speakerStatus!=='Declined').map(x=>[x.firstName,x.lastName].filter(Boolean).join(' ')).filter(Boolean).join(', ');
}
function message(s,bad=false){
 const x=$('pfeMessage');if(!x)return;x.hidden=false;x.textContent=s;x.className=bad?'notice error':'notice';
}
const option=(value,text)=>'<option value="'+esc(value)+'">'+esc(text)+'</option>';
const button=(action,id,symbol,title,sid,disabled=false)=>'<button type="button" class="btn small" data-pfe-action="'+action+'" data-pfe-id="'+esc(id)+'"'+(sid?' data-pfe-sid="'+esc(sid)+'"':'')+' title="'+esc(title)+'" aria-label="'+esc(title)+'"'+(disabled?' disabled':'')+'>'+symbol+'</button>';
function rowName(r){
 return (r.time?r.time+' · ':'')+(r.kind==='sessions'?(r.sessionIds.map(id=>sess(id)?.title).filter(Boolean).join(' / ')||'Session row'):r.title||'Agenda item');
}
function positionOptions(r){
 const targets=rows.filter(t=>t.id!==r.id&&t.date===r.date);
 return targets.map(t=>option('before:'+t.id,'Before '+rowName(t))+option('after:'+t.id,'After '+rowName(t))).join('');
}
function rowTools(r,position){
 const targets=positionOptions(r);
 const drag=targets?'<button type="button" class="btn small pfe-drag" draggable="true" data-pfe-drag="'+esc(r.id)+'" title="Drag to reorder within this day" aria-label="Drag row; alternatively use Move to">⠿</button>':'';
 const move=targets?'<select class="pfe-position" data-pfe-position="'+esc(r.id)+'" aria-label="Move row to another position">'+option('','Move to…')+targets+'</select>':'';
 return '<div class="pfe-tools">'+drag+button('up',r.id,'↑','Move row up','',position===0||rows[position-1].date!==r.date)+button('down',r.id,'↓','Move row down','',position===rows.length-1||rows[position+1].date!==r.date)+move+
 (r.kind==='sessions'?'':button('edit',r.id,'Edit','Edit agenda item')+button('remove',r.id,'Remove','Remove agenda item'))+'</div>';
}
function moveMenu(id,r){
 const candidates=rows.filter(t=>t.kind==='sessions'&&t.id!==r.id&&t.date===r.date);
 const split=r.sessionIds.length>1?option('new','Separate into new row'):'';
 const positions=r.sessionIds.length>1?positionOptions(r):'';
 const targets=candidates.map(t=>option(t.id,'Group with '+t.sessionIds.map(sid=>sess(sid)?.title).filter(Boolean).join(' / ')+' ('+(t.time||'Time TBD')+')')).join('');
 return '<select data-pfe-move="'+esc(id)+'" data-pfe-from="'+esc(r.id)+'" aria-label="Move or group session"'+(!targets&&!split?' disabled':'')+'>'+
 option('',targets||split?'Move or group…':'No other session rows this day')+split+(positions?'<optgroup label="Separate session and move">'+positions+'</optgroup>':'')+(targets?'<optgroup label="Group side by side">'+targets+'</optgroup>':'')+'</select>';
}
function mixedTimes(r){
 return new Set(r.sessionIds.map(id=>model.timeKey(sess(id)?.time))).size>1;
}
function sessionCard(sid,r,n){
 const s=sess(sid);if(!s)return'';
 const p=r.sessionIds.indexOf(sid),speakers=speakerNames(sid),place=room(s);
 return '<div class="pfe-card">'+
 (r.sessionIds.length>1?'<div class="pfe-card-head"><input data-pfe-label="'+esc(sid)+'" data-pfe-row="'+esc(r.id)+'" aria-label="Optional column label" placeholder="Column label (optional)" value="'+esc(r.labels?.[sid]||'')+'">'+button('left',r.id,'←','Move left',sid,p===0)+button('right',r.id,'→','Move right',sid,p===r.sessionIds.length-1)+'</div>':'')+
 '<strong>'+esc(s.title||'Untitled session')+'</strong>'+
 (place?'<small>'+esc(place)+'</small>':'')+(speakers?'<small>'+esc(speakers)+'</small>':'')+
 (mixedTimes(r)?'<small>'+esc(s.time||'Time TBD')+'</small>':'')+
 moveMenu(sid,r)+'</div>';
}
function render(){
 const preview=$('pfeRows');if(!preview)return;
 const editor=$('pfeEditor');editor.hidden=!eventId;
 $('pfeEvent').disabled=busy;
 $('pfeRefresh').disabled=busy;
 editor.inert=busy;
 $('pfeSave').disabled=!eventId||busy;
 $('pfeExport').disabled=!eventId||busy;
 $('pfeRebuild').disabled=!eventId||busy;
 $('pfeAddHeading').disabled=!eventId;
 $('pfeAddActivity').disabled=!eventId;
 $('pfeSaveState').textContent=dirty?'Unsaved layout changes':'Saved layout';
 if(!rows.length){preview.innerHTML='<div class="empty">No sessions yet. Add a session or an agenda item to get started.</div>';return;}
 let last=null;
 preview.innerHTML=rows.map((r,i)=>{
  const day=r.date===last?'':'<div class="pfe-day">'+esc(labelDate(r.date))+'</div>';last=r.date;
  if(r.kind==='heading')return day+'<div class="pfe-heading" data-pfe-drop="'+esc(r.id)+'"><strong>'+esc(r.title)+'</strong>'+rowTools(r,i)+'</div>';
  if(r.kind==='activity')return day+'<div class="pfe-row" data-pfe-drop="'+esc(r.id)+'"><div class="pfe-time">'+esc(r.time)+'</div><div class="pfe-activity"><strong>'+esc(r.title)+'</strong>'+(r.notes?'<small>'+esc(r.notes)+'</small>':'')+'</div>'+rowTools(r,i)+'</div>';
  return day+'<div class="pfe-row" data-pfe-drop="'+esc(r.id)+'"><div class="pfe-time">'+esc(mixedTimes(r)?'Session times':r.time||'Time TBD')+'</div><div class="pfe-session-area"><div class="pfe-row-header">'+
  (r.sessionIds.length>1?'<input data-pfe-heading="'+esc(r.id)+'" placeholder="Section heading (optional)" aria-label="Section heading" value="'+esc(r.heading||'')+'">':'<span class="pfe-muted">Session</span>')+
  rowTools(r,i)+'</div><div class="pfe-concurrent" style="--pfe-columns:'+Math.min(r.sessionIds.length||1,12)+'">'+
  (r.sessionIds.length?r.sessionIds.map(id=>sessionCard(id,r,r.sessionIds.length)).join(''):'<div class="pfe-empty">Empty row. Move a session here to fill it.</div>')+
  '</div></div></div>';
 }).join('');
}
function changed(){dirty=true;render();}
async function api(path,options={}){
 const response=await fetch(path,{...options,headers:{'content-type':'application/json',...(options.headers||{})}});
 const body=await response.json().catch(()=>({error:'Invalid server response'}));
 if(!response.ok||body.ok===false)throw Error(body.error||'Request failed: '+response.status);
 return body;
}
function rememberDraft() {
 if (dirty && eventId) drafts.set(eventId, {rows, baseRevision});
}
function applyState(shared, discardCurrent=false) {
 if (discardCurrent) drafts.delete(eventId);
 else rememberDraft();
 data={events:[],sessions:[],speakers:[],programBlocks:[],programFlows:[],...shared};
 const select=$('pfeEvent');
 select.innerHTML=option('','Choose an event')+data.events.map(e=>option(e.id,e.name)).join('');
 if (!data.events.some(e=>e.id===eventId)) {
  eventId=data.events.find(e=>['Planning','Active'].includes(e.status))?.id||data.events[0]?.id||'';
 }
 select.value=eventId;
 loadRows();
}
async function refresh(discardCurrent=false){
 const sequence=++refreshSequence;
 const incoming=await api('/api/state');
 if(sequence===refreshSequence) applyState(incoming.state,discardCurrent);
}
function loadRows(){
 const flow=data.programFlows.find(x=>x.eventId===eventId||x.id===eventId);
 const draft=drafts.get(eventId);
 baseRevision=draft ? draft.baseRevision : flow?._updatedAt??null;
 rows=model.reconcile(draft?.rows??flow?.rows,data.sessions,eventId,data.programBlocks);
 dirty=!!draft;
 render();
 message(dirty?'Unsaved changes for this event. Choose Save layout when ready.':'');
 $('pfeMessage').hidden=!dirty;
}
function rowMove(id,direction){
 const p=ix(id),q=p+direction;
 if(p<0||q<0||q>=rows.length)return;
 if(model.moveRow(rows,id,rows[q].id,direction<0?'before':'after'))changed();
}
function parsePosition(value){
 const separator=value.indexOf(':');
 const placement=value.slice(0,separator);
 return separator>0&&['before','after'].includes(placement)?{placement,targetId:value.slice(separator+1)}:null;
}
function clearDrop(){
 $('pfeRows')?.querySelectorAll('.pfe-drop-before,.pfe-drop-after').forEach(el=>el.classList.remove('pfe-drop-before','pfe-drop-after'));
}
function dropPosition(e){
 const target=e.target.closest('[data-pfe-drop]');
 if(!target||!draggedRowId||busy)return null;
 const from=rows[ix(draggedRowId)],to=rows[ix(target.dataset.pfeDrop)];
 if(!from||!to||from===to||from.date!==to.date)return null;
 const bounds=target.getBoundingClientRect();
 return {target,targetId:to.id,placement:e.clientY<bounds.top+bounds.height/2?'before':'after'};
}
function columnMove(id,sid,direction){
 const r=rows[ix(id)];if(!r)return;
 const p=r.sessionIds.indexOf(sid),q=p+direction;
 if(p<0||q<0||q>=r.sessionIds.length)return;
 [r.sessionIds[p],r.sessionIds[q]]=[r.sessionIds[q],r.sessionIds[p]];changed();
}
function assign(from,id,target){
 const r=rows[ix(from)];if(!r||!r.sessionIds.includes(id)||!target)return;
 const position=parsePosition(target);
 if(position){
  const times=Object.fromEntries(r.sessionIds.map(sid=>[sid,sess(sid)?.time||'']));
  if(model.splitAndMove(rows,from,id,position.targetId,position.placement,uid(),times))changed();
  return;
 }
 let into;
 if(target==='new'){
  if(r.sessionIds.length<2)return;
  into={id:uid(),kind:'sessions',date:r.date,time:sess(id)?.time||'',heading:'',notes:'',labels:{},sessionIds:[]};
  rows.splice(ix(from)+1,0,into);
 }else{
  into=rows[ix(target)];
  if(!into||into.kind!=='sessions'||into.date!==r.date||into===r)return;
 }
 if(target!=='new' && model.timeKey(sess(id)?.time)!==model.timeKey(into.time))into.manualGroup=true;
 r.sessionIds=r.sessionIds.filter(sid=>sid!==id);into.sessionIds.push(id);
 if(r.labels?.[id]){into.labels[id]=r.labels[id];delete r.labels[id];}
 if(!r.sessionIds.length){
  for(const key of ['heading','notes']){
   if(r[key] && r[key]!==into[key])into[key]=[into[key],r[key]].filter(Boolean).join(' / ');
  }
  rows.splice(ix(r.id),1);
 }else if(r.manualGroup)r.time=sess(r.sessionIds[0])?.time||'';
 changed();
}
function editItem(r,kind){
 $('pfeDialogHeading').textContent=r?'Edit agenda item':kind==='heading'?'Add section heading':'Add agenda item';
 $('pfeItemId').value=r?.id||'';
 $('pfeItemKind').value=r?.kind||kind;
 $('pfeItemDate').value=r?.date||rows[rows.length-1]?.date||event()?.startDate||'';
 $('pfeItemTime').value=r?.time||'';
 $('pfeItemTitle').value=r?.title||'';
 $('pfeItemNotes').value=r?.notes||'';
 $('pfeTimeField').hidden=(r?.kind||kind)==='heading';
 $('pfeDialog').showModal();
}
function saveItem(){
 const kind=$('pfeItemKind').value,id=$('pfeItemId').value;
 const item={id:id||uid(),kind,date:$('pfeItemDate').value,time:kind==='heading'?'':$('pfeItemTime').value.trim(),title:$('pfeItemTitle').value.trim(),notes:$('pfeItemNotes').value.trim(),sessionIds:[],labels:{}};
 if(!item.title||!item.date)return alert('Title and date are required.');
 const p=ix(id);
 if(p>=0)rows[p]=item;
 else{const q=rows.findIndex(r=>model.compare(item,r)<0);rows.splice(q<0?rows.length:q,0,item);}
 $('pfeDialog').close();changed();
}
async function save(){
 if(!eventId||busy)return;
 ++refreshSequence;busy=true;render();
 try{
  const previous=data.programFlows.find(x=>x.eventId===eventId||x.id===eventId);
  const id=previous?.id||eventId;
  const payload={...previous,eventId,version:1,rows:rows.map(model.cleanRow)};
  delete payload._updatedAt;
  delete payload.id;
  const result=await api('/api/record',{method:'POST',body:JSON.stringify({type:'program-flow',id,payload,expectedUpdatedAt:baseRevision})});
  data.programFlows=data.programFlows.filter(x=>x.eventId!==eventId&&x.id!==eventId);
  baseRevision=result.updatedAt;
  data.programFlows.push({...payload,id,_updatedAt:baseRevision});drafts.delete(eventId);dirty=false;
  message('Layout saved. Sessions, rooms and speakers have not been modified.');
 }catch(e){message('Could not save: '+e.message,true);throw e;}
 finally{finishRequest();}
}
function finishRequest(){
 busy=false;
 if(pendingState){
  // Fetch the post-save revision rather than applying a pre-save snapshot.
  pendingState=null;
  refresh().catch(e=>message(e.message,true));
 }
 render();
}
function download(blob,name){
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),10000);
}
async function exportDoc(){
 if(!eventId)return;
 try{
  if(dirty)await save();
  const output={...data,programFlowRows:rows.map(model.cleanRow)};
  const exportName=event()?.name||'Event';
  const doc=await window.LeagueStructuredWord.generate(output,eventId);
  download(doc,exportName.replace(/[\\/:*?"<>|]+/g,'-')+' - Program Flow.docx');
  message('Word document generated. Open it to make any final formatting edits.');
 }catch(e){message('Could not generate Word document: '+e.message,true);console.error(e);}
}
function init(){
 const view=$('view-events'),list=view?.querySelector('.panel.table-wrap');
 if(!view||!list||$('programFlowEditorPanel'))return;
 const div=document.createElement('section');div.className='panel';div.id='programFlowEditorPanel';
 div.innerHTML=[
 '<div class="toolbar"><div><h3>Program Flow Editor</h3><p class="hint">The schedule is assembled from your sessions. Arrange it visually, then export to Word. No additional scheduling setup.</p></div><button type="button" class="btn small" id="pfeRefresh">Refresh sessions</button></div>',
 '<div class="field"><label for="pfeEvent">Event</label><select id="pfeEvent"></select></div>',
 '<div id="pfeEditor" hidden><div class="toolbar"><div class="toolbar-left"><button type="button" class="btn small" id="pfeAddHeading">+ Section heading</button><button type="button" class="btn small" id="pfeAddActivity">+ Agenda item</button></div>',
 '<div class="toolbar-left"><button type="button" class="btn small" id="pfeRebuild">Rebuild from sessions</button><button type="button" class="btn" id="pfeSave">Save layout</button><button type="button" class="btn primary" id="pfeExport">Export Word</button></div></div>',
 '<div class="pfe-save-state" id="pfeSaveState"></div><div id="pfeRows" class="pfe-preview"></div>',
 '<p class="hint">Drag a row by its handle or use Move to to place it anywhere within the same day. Use Move or group to separate a concurrent session or arrange sessions side by side. This changes display order only; scheduled dates, times and speaker assignments stay unchanged. Save layout to keep your changes.</p></div>',
 '<div id="pfeMessage" class="notice" hidden></div>'
 ].join('');
 view.insertBefore(div,list);
 const modal=document.createElement('dialog');modal.id='pfeDialog';
 modal.innerHTML=[
 '<form method="dialog"><div class="modal-head"><h3 id="pfeDialogHeading">Agenda item</h3><button type="button" class="btn small" id="pfeDialogClose">Close</button></div>',
 '<div class="modal-body"><input type="hidden" id="pfeItemId"><input type="hidden" id="pfeItemKind"><div class="form-grid two">',
 '<div class="field span-2"><label>Title *</label><input id="pfeItemTitle"></div>',
 '<div class="field"><label>Date *</label><input id="pfeItemDate" type="date"></div>',
 '<div class="field" id="pfeTimeField"><label>Time</label><input id="pfeItemTime" placeholder="10:20–10:30 AM"></div>',
 '<div class="field span-2"><label>Notes (optional)</label><textarea id="pfeItemNotes"></textarea></div></div></div>',
 '<div class="modal-foot"><button type="button" class="btn" id="pfeDialogCancel">Cancel</button><button type="button" class="btn primary" id="pfeItemSave">Save</button></div></form>'
 ].join('');
 document.body.appendChild(modal);
 $('pfeEvent').addEventListener('change',()=>{
  rememberDraft();
  eventId=$('pfeEvent').value;loadRows();
 });
 $('pfeRefresh').addEventListener('click',async()=>{
  if(dirty&&!confirm('Discard unsaved changes and refresh session information?'))return;
  busy=true;render();
  try{await refresh(true)}catch(e){message(e.message,true);}finally{finishRequest();}
 });
 $('pfeSave').addEventListener('click',()=>save().catch(()=>{}));
 $('pfeExport').addEventListener('click',exportDoc);
 $('pfeRebuild').addEventListener('click',()=>{
  if(!confirm('Rebuild from the sessions? Custom arrangement, headings and agenda-only items will be cleared. No session or speaker records will be changed.'))return;
  rows=model.build(data.sessions,eventId,data.programBlocks);changed();
 });
 $('pfeAddHeading').addEventListener('click',()=>editItem(null,'heading'));
 $('pfeAddActivity').addEventListener('click',()=>editItem(null,'activity'));
 $('pfeDialogClose').addEventListener('click',()=>$('pfeDialog').close());
 $('pfeDialogCancel').addEventListener('click',()=>$('pfeDialog').close());
 $('pfeItemSave').addEventListener('click',saveItem);
 $('pfeRows').addEventListener('click',e=>{
  const b=e.target.closest('[data-pfe-action]');if(!b)return;
  const action=b.dataset.pfeAction,id=b.dataset.pfeId;
  if(action==='up'||action==='down')rowMove(id,action==='up'?-1:1);
  if(action==='left'||action==='right')columnMove(id,b.dataset.pfeSid,action==='left'?-1:1);
  if(action==='edit')editItem(rows[ix(id)],rows[ix(id)]?.kind);
  if(action==='remove'){
   const r=rows[ix(id)];if(r&&r.kind!=='sessions'&&confirm('Remove '+r.title+' from the program?')){rows.splice(ix(id),1);changed();}
  }
 });
 $('pfeRows').addEventListener('change',e=>{
  const t=e.target;
  if(t.dataset.pfePosition){
   const value=parsePosition(t.value);t.value='';
   if(value&&model.moveRow(rows,t.dataset.pfePosition,value.targetId,value.placement))changed();
   return;
  }
  if(t.dataset.pfeMove){const value=t.value;t.value='';assign(t.dataset.pfeFrom,t.dataset.pfeMove,value);return;}
 });
 $('pfeRows').addEventListener('dragstart',e=>{
  const handle=e.target.closest('[data-pfe-drag]');
  if(!handle||busy||ix(handle.dataset.pfeDrag)<0){e.preventDefault();return;}
  draggedRowId=handle.dataset.pfeDrag;
  e.dataTransfer.effectAllowed='move';
  e.dataTransfer.setData('text/plain',draggedRowId);
 });
 $('pfeRows').addEventListener('dragover',e=>{
  clearDrop();
  const drop=dropPosition(e);if(!drop)return;
  e.preventDefault();e.dataTransfer.dropEffect='move';
  drop.target.classList.add('pfe-drop-'+drop.placement);
 });
 $('pfeRows').addEventListener('dragleave',e=>{
  if(!$('pfeRows').contains(e.relatedTarget))clearDrop();
 });
 $('pfeRows').addEventListener('drop',e=>{
  const drop=dropPosition(e);clearDrop();
  if(!drop){draggedRowId=null;return;}
  e.preventDefault();const from=draggedRowId;draggedRowId=null;
  if(model.moveRow(rows,from,drop.targetId,drop.placement))changed();
 });
 $('pfeRows').addEventListener('dragend',()=>{draggedRowId=null;clearDrop();});
 $('pfeRows').addEventListener('input',e=>{
  const t=e.target;
  if(t.dataset.pfeHeading){const r=rows[ix(t.dataset.pfeHeading)];if(r){r.heading=t.value;dirty=true;$('pfeSaveState').textContent='Unsaved layout changes';}}
  if(t.dataset.pfeLabel){const r=rows[ix(t.dataset.pfeRow)];if(r){r.labels[t.dataset.pfeLabel]=t.value;dirty=true;$('pfeSaveState').textContent='Unsaved layout changes';}}
 });
 window.addEventListener('league-state-loaded',e=>{
  ++refreshSequence;
  if(busy){
   // A pending save owns the current rows. Update the event list after it completes.
   pendingState=e.detail;
   return;
  }
  applyState(e.detail);
 });
 document.querySelector('.nav button[data-view="events"]')?.addEventListener('click',()=>{
  if(!busy) refresh().catch(e=>message(e.message,true));
 });
 window.addEventListener('beforeunload',e=>{
  if(dirty||drafts.size){e.preventDefault();e.returnValue='';}
 });
 refresh().catch(e=>message('Could not load events: '+e.message,true));
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
