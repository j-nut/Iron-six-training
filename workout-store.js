/* An edit is an immutable record, not a replacement of a user's entire profile. */
(() => {
  const PREFIX='ironSixEntry:', events=new Map();
  let db=null, localError='', cloudError='', flushing=null, timer=null, transport=null, lastHistoryStatusStamp=null, sendTimeout=10000;
  // fresh: events created in this page session that no upload has attempted yet. Only these may be
  // revised in place; once a request has left the device the event is immutable (it may have landed).
  // failed: events the database itself refused (constraint errors). They stay in the local journal.
  const fresh=new Set(), failed=new Map();
  const owner=()=>window.ironSixAccountScope||'guest';
  const copy=value=>JSON.parse(JSON.stringify(value));
  const uuid=()=>crypto.randomUUID();
  function storageKey(event){return PREFIX+event.user_id+':'+event.event_id}
  function persist(event,requireImmediateSave=false){
    let stored=false;
    try{localStorage.setItem(storageKey(event),JSON.stringify(event));stored=true}catch(_){localError='Device storage is full or unavailable. Keep this page open and export your log.'}
    // A rejected session transition must never reach a later IndexedDB replay or upload.
    if(requireImmediateSave&&!stored)return false;
    if(db)try{const tx=db.transaction('entries','readwrite');tx.objectStore('entries').put(copy(event));tx.oncomplete=()=>{event._durable=true;status()};tx.onerror=()=>{localError='The local backup could not be written.';status()}}catch(_){localError='The local backup could not be written.'}
    event._durable=stored||event._durable;
    return stored;
  }
  function ingest(event){const previous=events.get(event.event_id);if(previous?.sequence&&!event.sequence)return;events.set(event.event_id,event);persist(event)}
  function all(scope=owner()){return [...events.values()].filter(e=>e.user_id===scope).sort((a,b)=>{
    if(a.sequence&&b.sequence)return Number(a.sequence)-Number(b.sequence);
    if(a.sequence!==undefined&&b.sequence===undefined)return -1;
    if(b.sequence!==undefined&&a.sequence===undefined)return 1;
    return a._order-b._order||a.event_id.localeCompare(b.event_id);
  })}
  function pending(scope=owner()){return all(scope).filter(event=>!event.sequence)}
  function snapshot(u,plan){return {key:u.program.currentWorkoutKey,plan:copy(plan||u.workoutDraft?.plan||finalWorkout(u)),today:copy(u.today||{}),exposure:Number(u.program.exposures?.[u.program.currentWorkoutKey])||0,workoutMinutes:u.workoutMinutes,readiness:copy(u.readiness||{}),trainingMode:u.trainingMode||'traditional',circuitPace:u.circuitPace||'balanced',difficulty:window.IronSixDifficulty?.effectiveFor(u)||u.workoutDifficulty||'balanced',sessionDifficulty:normalizedWorkoutDifficultyOverride(u.sessionDifficulty),timer:u.workoutDraft?.timer||null}}
  // Typing "102.5" must not create five journal records. A set revision that has not been uploaded yet
  // and is still the row's head is rewritten in place (same event_id, so chain heads stay valid) and
  // re-persisted immediately. A done/undone change or anything already attempted appends instead.
  function coalesce(u,kind,rowKey,payload,fields){
    const draft=u.workoutDraft;
    if(kind!=='set'||fields.event_id||!draft)return null;
    const head=events.get(draft.heads?.[rowKey]);
    if(!head||head.kind!=='set'||head.sequence||!fresh.has(head.event_id)||head.user_id!==owner()||head.session_id!==draft.id||head.profile_client_id!==u.id||head.completed!==!!fields.completed)return null;
    Object.assign(head,fields,{payload:copy(payload),client_at:new Date().toISOString()});
    persist(head);return head;
  }
  function append(u,kind,rowKey,payload,fields={}){
    const draft=u.workoutDraft;
    const merged=coalesce(u,kind,rowKey,payload,fields);
    if(merged){status();schedule();return merged}
    const order=pending().reduce((n,e)=>Math.max(n,(e._order||0)+1),Date.now());
    const event={event_id:uuid(),user_id:owner(),profile_client_id:u.id,session_id:draft.id,kind,row_key:rowKey,base_event_id:draft.heads?.[rowKey]||null,payload:copy(payload),client_at:new Date().toISOString(),completed:false,...fields,_order:order};
    const transition=kind==='archive'||kind==='finish'&&!fields.event_id||kind==='plan'&&rowKey==='session'&&payload.changedIndex==null;
    if(!persist(event,transition)&&transition){status();return event}
    events.set(event.event_id,event);fresh.add(event.event_id);
    draft.heads=draft.heads||{};draft.heads[rowKey]=event.event_id;
    status();schedule();return event;
  }
  function ensure(u,plan){
    if(u.workoutDraft)return u.workoutDraft;
    u.workoutDraft={id:uuid(),plan:copy(plan||finalWorkout(u)),key:u.program.currentWorkoutKey,heads:{},difficulty:window.IronSixDifficulty?.effectiveFor(u)||u.workoutDifficulty||'balanced'};
    append(u,'start','session',snapshot(u));return u.workoutDraft;
  }
  function captureSet(u,plan,exerciseIndex,setIndex,set){
    ensure(u,plan);
    const exercise=u.workoutDraft.plan[exerciseIndex],rowKey=`${exerciseIndex}-${setIndex}`;
    if(!exercise)throw new Error('This exercise is no longer in the saved workout.');
    const valueUnit=window.IronSixLoadAccounting?.timed(exercise,set)?'seconds':'reps';
    return append(u,'set',rowKey,{...set,exerciseIndex,setIndex,exerciseName:exercise.name,valueUnit},{exercise_name:exercise.name,set_index:setIndex,weight_text:String(set.weight??'').slice(0,32),reps_text:String(set.reps??'').slice(0,32),rir_text:String(set.rir??'').slice(0,32),completed:!!set.done});
  }
  function archive(u,reason){
    window.IronSixCircuit?.pause(reason);
    if(!u.workoutDraft&&!Object.keys(u.today||{}).length)return true;
    ensure(u);const event=append(u,'archive','session',{...snapshot(u),reason});
    if(!event._durable){toast('Cannot safely reset yet. Export your log or restore device storage.');return false}
    recordInterruptedRoutine(u,u.workoutDraft.plan,u.workoutDraft.id);
    u.workoutDraft=null;return true;
  }
  function finish(u,session){
    window.IronSixCircuit?.pause('Workout finished');
    ensure(u);session.sessionId=u.workoutDraft.id;
    const event=append(u,'finish','session',{...snapshot(u),history:session});
    if(!event._durable){toast('Cannot safely finish yet. Export your log or restore device storage.');return false}
    u.workoutDraft=null;return true;
  }
  function changePlan(u,index,exercise){
    if(!u.workoutDraft)return;
    u.workoutDraft.plan[index]=copy(exercise);
    append(u,'plan','session',{...snapshot(u),changedIndex:index});
  }
  function replacePlan(u,plan,fields={}){
    if(!u.workoutDraft||!Array.isArray(plan)||!plan.length)return false;
    const draft=u.workoutDraft;
    const selected=fields.difficulty||draft.difficulty||'balanced';
    const difficulty=window.IronSixDifficulty?.normalize(selected)||selected;
    const payload={...snapshot(u,plan),difficulty,sessionDifficulty:normalizedWorkoutDifficultyOverride(Object.hasOwn(fields,'sessionDifficulty')?fields.sessionDifficulty:u.sessionDifficulty)};
    const event=append(u,'plan','session',payload);
    if(!event._durable)return false;
    draft.plan=copy(plan);draft.difficulty=difficulty;
    if(Object.hasOwn(fields,'sessionDifficulty'))u.sessionDifficulty=normalizedWorkoutDifficultyOverride(fields.sessionDifficulty);
    if(Object.hasOwn(fields,'workoutDifficulty'))u.workoutDifficulty=window.IronSixDifficulty?.normalize(fields.workoutDifficulty)||fields.workoutDifficulty;
    return true;
  }
  function timerCheckpoint(u,timer){
    ensure(u);u.workoutDraft.timer=copy(timer);
    append(u,'plan','timer',{timer:copy(timer),timerOnly:true});
  }
  function legacyId(value){const hex=[0,1,2,3].map(n=>stableNumber(n+':'+value).toString(16).padStart(8,'0')).join('');return hex.slice(0,8)+'-'+hex.slice(8,12)+'-4'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20)}
  function migrateUser(u,plan){
    const known=new Set(all().filter(e=>e.profile_client_id===u.id&&e.kind==='finish').map(e=>e.session_id));
    const original=u.workoutDraft;
    for(const h of u.history||[]){
      h.sessionId=h.sessionId||legacyId(owner()+':'+u.id+':'+h.ts);
      if(known.has(h.sessionId))continue;
      known.add(h.sessionId);
      // A restored copy retains its session identity for deduplication, but the
      // events belong to the new owner and profile, including on other devices.
      const namespace=JSON.stringify([owner(),u.id,h.sessionId]);
      const migratedPlan=(h.details||[]).map(d=>({...d,sets:Math.max(1,d.sets?.length||0,...(d.sets||[]).map(s=>Number.isInteger(s.setIndex)&&s.setIndex>=0&&s.setIndex<=50?s.setIndex+1:0))})),today={};
      u.workoutDraft={id:h.sessionId,plan:migratedPlan,key:h.workoutKey,heads:{}};
      (h.details||[]).forEach((d,ei)=>(d.sets||[]).forEach((s,i)=>{
        const index=Number.isInteger(s.setIndex)&&s.setIndex>=0&&s.setIndex<=50?s.setIndex:i;
        const key=ei+'-'+index,timed=window.IronSixLoadAccounting?.timed(d,s);
        // Active rows still use one editor for reps and seconds.
        const row={...s,reps:timed?String(s.seconds??s.duration??s.reps??''):s.reps,valueUnit:timed?'seconds':'reps'};
        delete row.seconds;delete row.duration;
        today[key]=copy(row);
        append(u,'set',key,{...row,exerciseIndex:ei,setIndex:index,exerciseName:d.name},{event_id:legacyId(namespace+':'+key),exercise_name:d.name,set_index:index,weight_text:String(s.weight??''),reps_text:String(row.reps??''),rir_text:String(s.rir??''),completed:!!s.done});
      }));
      append(u,'finish','session',{key:h.workoutKey,plan:migratedPlan,today,history:h,workoutMinutes:h.duration||60,trainingMode:h.trainingMode||'traditional'},{event_id:legacyId(namespace+':finish')});
    }
    u.workoutDraft=original;
    if(!u.workoutDraft&&Object.keys(u.today||{}).length)ensure(u,plan);
  }
  function importDraft(u,draft,today){
    const plan=draft.plan,key=draft.key;
    if(!Object.hasOwn(WORKOUT_META,key)||!Array.isArray(plan)||!plan.length||plan.length>100||
       plan.some(ex=>!ex||typeof ex.name!=='string'||!Number.isInteger(ex.sets)||ex.sets<1||ex.sets>51))return false;
    const rows={};
    for(const [row,value] of Object.entries(today)){
      if(!/^\d+-\d+$/.test(row)||!value||typeof value!=='object')continue;
      const [ei,si]=row.split('-').map(Number);
      if(plan[ei]&&si<plan[ei].sets)rows[row]=copy(value);
    }
    if(!Object.keys(rows).length)return false;
    // Build a fresh archived copy without switching the active profile,
    // reusing foreign event IDs or restoring a running timer.
    const temp={...u,today:rows,program:{...u.program,currentWorkoutKey:key},
      workoutDraft:{id:uuid(),key,heads:{},plan,difficulty:draft.difficulty||'balanced'}};
    const event=append(temp,'archive','session',{...snapshot(temp),reason:'Backup recovery'});
    return !!event._durable;
  }
  function replay(profileId,scope=owner()){
    const sessions=new Map();
    for(const event of all(scope).filter(e=>e.profile_client_id===profileId)){
      let s=sessions.get(event.session_id);
      if(!s){s={id:event.session_id,heads:{},today:{},conflicts:0,status:'active'};sessions.set(s.id,s)}
      if(event.base_event_id&&s.heads[event.row_key]&&event.base_event_id!==s.heads[event.row_key])s.conflicts++;
      s.heads[event.row_key]=event.event_id;s.lastAt=event.client_at;
      if(event.payload.timerOnly){s.timer=event.payload.timer;continue}
      if(event.kind==='set')s.today[event.row_key]=copy(event.payload);
      else {Object.assign(s,{key:event.payload.key,plan:event.payload.plan,exposure:event.payload.exposure,workoutMinutes:event.payload.workoutMinutes,readiness:event.payload.readiness,difficulty:event.payload.difficulty||'balanced',sessionDifficulty:normalizedWorkoutDifficultyOverride(event.payload.sessionDifficulty)});
        // Plan changes may clear the replaced movement, but the old records remain in this journal.
        if(event.kind==='plan'&&Number.isInteger(event.payload.changedIndex)){for(const key of Object.keys(s.today))if(key.startsWith(event.payload.changedIndex+'-'))delete s.today[key]}
        else s.today=copy(event.payload.today||s.today);
        s.trainingMode=event.payload.trainingMode||'traditional';s.circuitPace=event.payload.circuitPace||'balanced';s.timer=event.payload.timer||s.timer;
        if(event.kind==='finish'){s.status='finished';s.history=event.payload.history}
        if(event.kind==='archive')s.status='archived';
      }
    }
    return [...sessions.values()];
  }
  function restore(u){
    const sessions=replay(u.id),known=new Set((u.history||[]).map(h=>h.sessionId||String(h.ts)));
    for(const s of sessions)if(s.history&&!known.has(s.history.sessionId||String(s.history.ts))){u.history.unshift(copy(s.history));known.add(s.history.sessionId||String(s.history.ts))}
    u.history.sort((a,b)=>b.ts-a.ts);
    for(const key of Object.keys(WORKOUT_META))u.program.exposures[key]=Math.max(Number(u.program.exposures[key])||0,u.history.filter(h=>h.workoutKey===key).length);
    const current=sessions.find(s=>s.id===u.workoutDraft?.id);
    if(current&&current.status!=='active'){
      u.workoutDraft=null;u.today={};u.sessionDifficulty=null;
      // An archive is not a completion. Recover a finish from its own key, once,
      // even if a stale profile snapshot already points at the following workout.
      if(current.status==='finished')completeRoutine(u,current.history||{workoutKey:current.key,sessionId:current.id});
    }
    const s=current?.status==='active'?current:[...sessions].reverse().find(s=>s.status==='active'&&s.plan?.length);
    if(!s)return;
    u.workoutDraft={id:s.id,key:s.key,plan:copy(s.plan),heads:copy(s.heads),timer:s.timer,difficulty:s.difficulty};
    u.sessionDifficulty=normalizedWorkoutDifficultyOverride(s.sessionDifficulty);
    u.trainingMode=s.trainingMode||'traditional';u.circuitPace=s.circuitPace||'balanced';
    u.program.currentWorkoutKey=s.key;u.workoutMinutes=s.workoutMinutes||60;u.today=copy(s.today);
    u.draftWorkoutKey=s.key;
  }
  function withTimeout(promise,ms){
    let handle;
    const limit=new Promise((_,reject)=>{handle=setTimeout(()=>reject(Object.assign(new Error('The database did not respond in time. Will retry.'),{timeout:true})),ms)});
    return Promise.race([promise,limit]).finally(()=>clearTimeout(handle));
  }
  // The database refused this exact record (data/constraint error). Retrying cannot help, so it must not
  // block later edits. Connectivity, auth, timeout and missing-profile errors are NOT permanent.
  function rejected(error){const code=String(error?.code||'');return /^(22|23)\d{3}$/.test(code)&&code!=='23503'}
  async function flush(options={}){
    if(flushing)return flushing;
    const scope=owner();if(scope==='guest'||!transport||navigator.onLine===false){status();return false}
    if(options.retryFailed===true)for(const event of pending(scope))failed.delete(event.event_id);
    flushing=(async()=>{
      const tried=new Set();let clean=true;
      try{
        // Drain until nothing new is waiting: edits appended while this flush was uploading go out now.
        for(let pass=0;pass<100;pass++){
          const batch=pending(scope).filter(e=>!tried.has(e.event_id)&&!failed.has(e.event_id));
          if(!batch.length)break;
          for(const event of batch){
            if(scope!==owner())return false;
            tried.add(event.event_id);fresh.delete(event.event_id);
            let saved;
            try{saved=await withTimeout(transport(copy(event)),sendTimeout)}
            catch(error){
              if(!rejected(error))throw error;
              failed.set(event.event_id,error.message||'The database rejected this entry.');clean=false;status();continue;
            }
            if(!saved?.sequence)throw new Error('The database did not confirm this entry.');
            ingest({...event,...saved});failed.delete(event.event_id);cloudError='';status();
          }
        }
        return clean&&!pending(scope).some(e=>failed.has(e.event_id));
      }catch(error){cloudError=error.message||'Cloud save failed';status();return false}
    })();
    const run=flushing;
    try{return await run}finally{if(flushing===run)flushing=null}
  }
  function schedule(){clearTimeout(timer);timer=setTimeout(()=>flush(),700)}
  function status(){
    // Status messages update frequently during automatic sync. The History table
    // should only rebuild if the underlying user's journal entries changed.
    if(document.getElementById('history')?.classList.contains('active')){
      const u=typeof activeUser==='function'?activeUser():null;
      const stamp=u?owner()+':'+u.id+':'+all().filter(e=>e.profile_client_id===u.id)
        .map(e=>e.event_id+':'+(e.sequence||0)+':'+Number(!!e.completed)+':'+e.client_at+':'+e.weight_text+':'+e.reps_text+':'+e.rir_text).join('|'):null;
      if(stamp!==lastHistoryStatusStamp){lastHistoryStatusStamp=stamp;renderTable()}
    }else lastHistoryStatusStamp=null;
    const items=pending(),unsaved=items.some(e=>!e._durable),scope=owner(),refusedItems=items.filter(e=>failed.has(e.event_id)),refused=refusedItems.length,refusal=refused?failed.get(refusedItems[0].event_id):'';
    const message=unsaved?'NOT SAVED — keep this page open':localError||(refused?`${refused} edit${refused===1?'':'s'} saved on this device but refused by the database (${refusal}) · tap Retry saves`:null)||
      (scope==='guest'?'Saved on this device only — sign in to back up':items.length?`${items.length} edits saved locally · ${cloudError?'cloud retry needed':navigator.onLine===false?'offline':'sending to database…'}`:'All workout edits saved to database');
    const element=document.getElementById('workoutSaveStatus');if(element){element.textContent=message;element.dataset.state=unsaved||localError||refused?'error':items.length||scope==='guest'?'pending':'saved'}
    const error=cloudError||localError||(refused?refusal:'');
    window.dispatchEvent(new CustomEvent('iron-six-save-status',{detail:{message,pending:items.length,failed:refused,error}}));
    return {message,pending:items.length,failed:refused,error};
  }
  function exportLog(){
    if(window.IronSixNative){return window.IronSixNative.exportBackup(JSON.stringify({exportedAt:new Date().toISOString(),profiles:data,entries:all()},null,2)).catch(()=>{if(typeof toast==='function')toast('Backup could not be exported. Your saved workout is still on this device.');});}
    const blob=new Blob([JSON.stringify({exportedAt:new Date().toISOString(),profiles:data,entries:all()},null,2)],{type:'application/json'}),link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='iron-six-workout-backup.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  function renderTable(){
    const u=activeUser(),el=document.getElementById('savedWorkoutTable');if(!el)return;
    const rows=all().filter(e=>e.profile_client_id===u.id&&e.kind==='set').slice(-100).reverse();
    el.innerHTML=`<p>Last 100 edits, newest first. Earlier revisions are retained. Blank means not entered—not zero.</p><div style="overflow:auto"><table><thead><tr><th>Exercise / set</th><th>lb</th><th>Reps or seconds</th><th>RIR</th><th>Done</th><th>Save</th></tr></thead><tbody>${rows.map(e=>`<tr><td>${escapeHtml(e.exercise_name)} · ${e.set_index+1}</td><td>${escapeHtml(e.weight_text)}</td><td>${escapeHtml(e.reps_text)}${e.payload?.valueUnit==='seconds'&&e.reps_text?' sec':''}</td><td>${escapeHtml(e.rir_text)}</td><td>${e.completed?'✓':'—'}</td><td>${e.sequence?'Database':'Local / pending'}</td></tr>`).join('')||'<tr><td colspan="6">No recorded edits yet.</td></tr>'}</tbody></table></div>`;
    const sessions=replay(u.id);const recovery=document.getElementById('workoutRecovery');
    if(recovery){recovery.innerHTML=sessions.slice(-20).reverse().map(s=>`<button type="button" class="btn secondary" data-recover="${s.id}">${escapeHtml(WORKOUT_META[s.key]?.short||s.key)} · ${escapeHtml(s.status)}${s.conflicts?' · concurrent edits retained':''} · Restore copy</button>`).join('');recovery.querySelectorAll('[data-recover]').forEach(b=>b.addEventListener('click',()=>{
      const s=sessions.find(x=>x.id===b.dataset.recover);if(!s?.plan)return;
      if(!confirm('Restore a copy of this saved session? Your current session will be archived, not deleted.'))return;
      if(!archive(u,'Restore another session'))return;
      u.program.currentWorkoutKey=s.key;u.workoutMinutes=s.workoutMinutes;u.trainingMode=s.trainingMode||'traditional';u.circuitPace=s.circuitPace||'balanced';u.today=copy(s.today);
      u.sessionDifficulty={level:s.difficulty||'balanced',workoutKey:s.key,exposure:Number(u.program.exposures?.[s.key])||0};
      ensure(u,s.plan);saveData();renderAll();showView('today');
    }))}
  }
  function installUI(){
    if(!document.getElementById('workoutSaveStatus')){const statusBox=document.createElement('div');statusBox.id='workoutSaveStatus';statusBox.setAttribute('role','status');statusBox.setAttribute('aria-live','polite');document.getElementById('exerciseList')?.before(statusBox)}
    if(!document.getElementById('savedWorkoutTable')){const section=document.createElement('div');section.className='section';section.innerHTML='<h2>Saved workout table</h2><button type="button" class="btn secondary" id="retryWorkoutSaves">Retry saves</button> <button type="button" class="btn secondary" id="exportWorkoutLog">Export backup</button><div id="savedWorkoutTable"></div><h3>Recover a session</h3><div id="workoutRecovery"></div>';document.getElementById('history')?.append(section);section.querySelector('#retryWorkoutSaves').onclick=async()=>{await flush({retryFailed:true});renderTable()};section.querySelector('#exportWorkoutLog').onclick=exportLog}
    status();renderTable();
  }
  try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith(PREFIX)){try{const event=JSON.parse(localStorage.getItem(key));event._durable=true;events.set(event.event_id,event)}catch(_){localError='A local journal record needs recovery.'}}}}catch(_){localError='Device storage is unavailable.'}
  const hydrated=new Promise(resolve=>{
    if(!window.indexedDB){resolve();return}
    const request=indexedDB.open('iron-six-workout-journal',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('entries',{keyPath:'event_id'});
    request.onerror=()=>resolve();request.onblocked=()=>resolve();
    request.onsuccess=()=>{db=request.result;const read=db.transaction('entries').objectStore('entries').getAll();read.onsuccess=()=>{for(const event of read.result){const local=events.get(event.event_id);if(!local||(!local.sequence&&event.sequence)){event._durable=true;events.set(event.event_id,event)}}resolve()};read.onerror=()=>resolve()};
  });
  // Removes every local record of one profile: the in-memory map, the localStorage mirror and
  // the IndexedDB copy. Deleting a profile has to take its journal with it, otherwise the
  // entries linger and a later restore or replay can surface workouts the user deleted.
  function forget(profileClientId){
    const id=String(profileClientId||'');
    if(!id)return 0;
    const doomed=[...events.values()].filter(event=>event.profile_client_id===id&&event.user_id===owner());
    for(const event of doomed){
      events.delete(event.event_id);
      try{localStorage.removeItem(storageKey(event))}catch(_){}
      if(db)try{db.transaction('entries','readwrite').objectStore('entries').delete(event.event_id)}catch(_){}
    }
    return doomed.length;
  }

  window.IronSixJournal={forget,captureSet,ensure,archive,finish,changePlan,replacePlan,timerCheckpoint,migrateUser,importDraft,restore,replay,pending,all,ingest,flush,status,renderTable,installUI,exportLog,hydrated,setSendTimeout:ms=>{sendTimeout=Number(ms)>0?Number(ms):10000},setTransport:fn=>{transport=fn;schedule()}};
  window.addEventListener('online',schedule);
  window.addEventListener('storage',event=>{if(event.key?.startsWith(PREFIX)&&event.newValue){try{const record=JSON.parse(event.newValue);const old=events.get(record.event_id);if(!old?.sequence||record.sequence){record._durable=true;events.set(record.event_id,record);status();schedule()}}catch(_){}}});
  window.addEventListener('beforeunload',event=>{if(pending().some(e=>!e._durable)){event.preventDefault();event.returnValue='Some edits are not saved.'}});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flush()});
  setInterval(()=>flush(),15000);
})();
