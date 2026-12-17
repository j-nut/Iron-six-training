const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');

function app(saved={}){
  const dom=new JSDOM(fs.readFileSync('index.html','utf8'),{url:'https://iron-six.test/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,context=dom.getInternalVMContext(),errors=[];
  w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.confirm=()=>true;
  w.fetch=async()=>({ok:false,json:async()=>({})});w.setInterval=()=>0;w.setTimeout=()=>0;
  for(const [key,value] of Object.entries(saved))w.localStorage.setItem(key,value);
  w.addEventListener('error',e=>errors.push(e.error));
  for(const file of [...w.document.scripts].map(s=>s.getAttribute('src').split('?')[0]).filter(x=>!['cloud-sync.js','cloud-history-sync.js'].includes(x))){
    vm.runInContext(fs.readFileSync(file,'utf8'),context,{filename:file});
  }
  const run=code=>vm.runInContext(code,context),storage=()=>Object.fromEntries(Object.keys(w.localStorage).map(k=>[k,w.localStorage.getItem(k)]));
  return {w,run,storage,errors,close:()=>dom.window.close()};
}
test('unfinished edits and deliberate blanks survive a reload and reset remains recoverable',async()=>{
  const a=app();await a.w.IronSixJournal.hydrated;
  const weight=a.w.document.querySelector('.weight');weight.value='42.5';weight.dispatchEvent(new a.w.Event('input'));
  const reps=a.w.document.querySelector('.reps');reps.value='';reps.dispatchEvent(new a.w.Event('input'));
  // Unsent revisions of one row are rewritten in place: one record holding the latest (blank) reps.
  assert.equal(a.w.IronSixJournal.all().filter(e=>e.kind==='set').length,1);
  assert.equal(a.w.IronSixJournal.all().at(-1).weight_text,'87.5');assert.equal(a.w.IronSixJournal.all().at(-1).reps_text,'');
  assert.equal(a.w.IronSixJournal.all().at(-1).completed,false);
  const snapshot=a.storage();a.close();
  const b=app(snapshot);await b.w.IronSixJournal.hydrated;
  b.run('IronSixJournal.restore(activeUser());renderAll()');
  assert.equal(b.w.document.querySelector('.weight').value,'42.5');
  assert.equal(b.w.document.querySelector('.reps').value,'');
  b.run('resetWorkout()');
  assert(b.w.IronSixJournal.replay(b.run('activeUser().id')).some(s=>s.status==='archived'&&s.today['0-0'].weight==='87.5'));
  assert.deepEqual(b.errors,[]);b.close();
});
test('offline queue, late acknowledgements, and account boundaries retain newer edits',async()=>{
  const a=app();const j=a.w.IronSixJournal;a.w.ironSixAccountScope='account-a';
  a.run("activeUser().today['0-0']={weight:'25',reps:'8',done:false};IronSixJournal.captureSet(activeUser(),finalWorkout(activeUser()),0,0,activeUser().today['0-0'])");
  j.setTransport(async()=>{throw Error('offline')});assert.equal(await j.flush(),false);assert.equal(j.pending().length,2);
  let sequence=0,added=false;
  j.setTransport(async event=>{
    if(event.kind==='set'&&!added){added=true;a.run("activeUser().today['0-0'].reps='12';IronSixJournal.captureSet(activeUser(),finalWorkout(activeUser()),0,0,activeUser().today['0-0'])")}
    return {sequence:++sequence,saved_at:new Date().toISOString()};
  });
  await j.flush();assert.equal(j.pending().length,0,'an edit made during the flush is drained by the same flush');assert.equal(j.all().filter(x=>x.kind==='set').at(-1).reps_text,'12');await j.flush();assert.equal(j.pending().length,0);
  a.w.ironSixAccountScope='account-b';assert.equal(j.all().length,0);
  a.w.ironSixAccountScope='account-a';assert.equal(j.all().filter(x=>x.kind==='set').length,2);
  a.close();
});
test('storage exhaustion is visible and destructive resets are refused',()=>{
  const a=app();a.w.Storage.prototype.setItem=()=>{throw Error('quota')};
  a.run("activeUser().today['0-0']={weight:'99',reps:'7'};IronSixJournal.captureSet(activeUser(),finalWorkout(activeUser()),0,0,activeUser().today['0-0'])");
  assert.match(a.w.IronSixJournal.status().message,/NOT SAVED/);
  assert.equal(a.run("IronSixJournal.archive(activeUser(),'test')"),false);
  assert.equal(a.run("activeUser().today['0-0'].weight"),'99');a.close();
});
test('legacy history import is idempotent and timer checkpoints preserve session identity',()=>{
  const a=app();
  a.run("activeUser().history=[{ts:100,workoutKey:'lower_strength',details:[{name:'Squat',sets:[{weight:'10',reps:'8',done:true}]}]}];IronSixJournal.migrateUser(activeUser());IronSixJournal.migrateUser(activeUser())");
  assert.equal(a.w.IronSixJournal.all().filter(x=>x.kind==='finish').length,1);
  a.run("IronSixJournal.ensure(activeUser());IronSixJournal.timerCheckpoint(activeUser(),{index:1,remaining:22000})");
  const s=a.w.IronSixJournal.replay(a.run('activeUser().id')).find(s=>s.status==='active');
  assert.equal(s.key,'push_a');assert(s.plan.length);assert.equal(s.timer.remaining,22000);a.close();
});
test('both modes fit 15 and 20 minute budgets for every workout and equipment profile',()=>{
  const a=app();
  a.run(`for(const trainingMode of ['traditional','circuit'])for(const minutes of [10,15,20,30,45,60])for(const key of ROTATION)for(const equipment of [DEFAULT_EQUIPMENT,{}]){
    const u=makeUser('Budget tester',180,equipment);u.trainingMode=trainingMode;u.workoutMinutes=minutes;u.program.currentWorkoutKey=key;
    const plan=finalWorkout(u);if(!plan.length)throw Error('Empty '+trainingMode+' '+key);
    if(sessionSeconds(u,plan)>minutes*60)throw Error('Over budget '+trainingMode+' '+minutes+' '+key);
    if(trainingMode==='circuit'){if(!plan.every(circuitSuitable))throw Error('Unsuitable circuit exercise');if(circuitTimeline(u,plan).reduce((n,x)=>n+x.seconds,0)!==sessionSeconds(u,plan))throw Error('Timer budget mismatch')}
  }`);
  a.close();
});
test('clock uses elapsed time, pauses safely and never fast-forwards through unseen intervals',()=>{
  const a=app(),clock=a.run("circuitClock([{seconds:30},{seconds:20}])");
  clock.start(1000);clock.tick(14500);assert.equal(clock.state.remaining,16500);
  clock.pause(16000);clock.tick(99000);assert.equal(clock.state.remaining,15000);
  clock.start(100000);clock.tick(999999);assert.equal(clock.state.index,1);assert.equal(clock.state.remaining,20000);
  const recovered=a.run("circuitClock([{seconds:30},{seconds:20}],{index:1,remaining:8000,running:true})");
  assert.equal(recovered.state.running,false);assert.equal(recovered.state.remaining,8000);a.close();
});
test('repeated short sessions keep actual major muscle coverage across the rolling program',()=>{
  const a=app();
  a.run(`for(const mode of ['traditional','circuit']){
    const u=makeUser('Coverage tester');u.trainingMode=mode;u.workoutMinutes=15;
    for(let i=0;i<24;i++){
      const plan=finalWorkout(u);
      u.history.unshift({workoutKey:u.program.currentWorkoutKey,muscles:[...new Set(plan.flatMap(exerciseMuscles))],details:plan.map(e=>({...e,sets:Array.from({length:e.sets},()=>({done:true,reps:'10',weight:'25'}))}))});
      u.program.currentWorkoutKey=nextWorkoutKey(u);
      if(i>=7&&muscleCoverage(u).missing.length)throw Error(mode+' missing '+muscleCoverage(u).missing+' at '+i);
    }
  }`);
  a.close();
});
test('circuit controls, swaps and profile switching use the current saved plan',async()=>{
  const a=app(),d=a.w.document;
  d.querySelector('[data-training-mode="circuit"]').click();assert.equal(d.getElementById('circuitPlayer').hidden,false);
  d.getElementById('circuitStart').click();await Promise.resolve();await Promise.resolve();
  assert(a.run('!!activeUser().workoutDraft'));
  d.getElementById('circuitStart').click();assert.match(d.getElementById('circuitStatus').textContent,/Paused|paused/);
  a.run("const testOptions=swapOptionsForExercise(activeUser(),finalWorkout(activeUser())[0]);if(testOptions.length)applyExerciseSwap(0,testOptions[0])");
  assert.deepEqual(a.errors,[]);
  a.run("const another=makeUser('Another');data.users.push(another);switchUser(another.id)");
  assert.equal(d.getElementById('circuitPlayer').hidden,true);a.close();
});
module.exports={app};

test('rotation is fixed across history and time, with two sessions between leg workouts',()=>{
  const a=app();
  const expected=['push_a','lower_a','pull_a','push_b','lower_b','pull_b'];
  assert.deepEqual(Array.from(a.run('ROTATION')),expected);
  for(let i=0;i<expected.length;i++){
    const key=expected[i];
    a.run(`activeUser().program.currentWorkoutKey=${JSON.stringify(key)};activeUser().history=[{ts:1,workoutKey:'back',muscles:['back'],details:[]}];Date.now=()=>4102444800000;renderAll()`);
    assert.equal(a.run('activeUser().program.currentWorkoutKey'),key);
    assert.equal(a.run('nextWorkoutKey(activeUser())'),expected[(i+1)%expected.length]);
  }
  a.close();
});
test('skipped days and reload preserve the exact unfinished workout and its set entries',async()=>{
  const a=app();await a.w.IronSixJournal.hydrated;
  a.run("chooseWorkout('upper_specialization');activeUser().today['0-0']={weight:'55',reps:'9',rir:'2',done:true};IronSixJournal.captureSet(activeUser(),finalWorkout(activeUser()),0,0,activeUser().today['0-0']);saveData()");
  const plan=JSON.stringify(a.run('finalWorkout(activeUser())')),snapshot=a.storage();a.close();
  const b=app(snapshot);await b.w.IronSixJournal.hydrated;
  b.run('Date.now=()=>4102444800000;IronSixJournal.restore(activeUser());renderAll()');
  assert.equal(b.run('activeUser().program.currentWorkoutKey'),'upper_specialization');
  assert.equal(JSON.stringify(b.run('finalWorkout(activeUser())')),plan);
  assert.equal(b.run("activeUser().today['0-0'].weight"),'55');
  assert.equal(b.run('activeUser().history.length'),0);b.close();
});
test('empty sessions cannot advance and unfinished sessions require explicit confirmation',async()=>{
  const a=app();await a.w.IronSixJournal.hydrated;
  const key=a.run('activeUser().program.currentWorkoutKey');let confirmations=0;
  a.w.confirm=()=>{confirmations++;return false};
  a.run("activeUser().today['999-0']={done:true};finishWorkout()");
  assert.equal(confirmations,0);assert.equal(a.run('activeUser().history.length'),0);
  a.run("activeUser().today={};finalWorkout(activeUser()).forEach((e,ei)=>{for(let i=0;i<e.sets;i++)activeUser().today[ei+'-'+i]={weight:'25',reps:'8',rir:'2',done:true}});activeUser().today['0-0'].done=false;finishWorkout()");
  assert.equal(confirmations,1);assert.equal(a.run('activeUser().program.currentWorkoutKey'),key);
  assert.equal(a.run('activeUser().history.length'),0);
  a.w.confirm=()=>true;a.run('finishWorkout()');
  assert.equal(a.run('activeUser().history.length'),1);
  assert.equal(a.run('activeUser().program.currentWorkoutKey'),'lower_a');
  a.run('finishWorkout()');assert.equal(a.run('activeUser().history.length'),1);a.close();
});
test('recovering an archive never advances; recovering a finish advances exactly once',async()=>{
  const a=app();await a.w.IronSixJournal.hydrated;
  a.run("chooseWorkout('upper_specialization');IronSixJournal.ensure(activeUser());const archivedDraft=JSON.parse(JSON.stringify(activeUser().workoutDraft));IronSixJournal.archive(activeUser(),'Reset');activeUser().workoutDraft=archivedDraft;IronSixJournal.restore(activeUser())");
  assert.equal(a.run('activeUser().program.currentWorkoutKey'),'upper_specialization');
  a.run("IronSixJournal.ensure(activeUser());const finishedDraft=JSON.parse(JSON.stringify(activeUser().workoutDraft));IronSixJournal.finish(activeUser(),{ts:Date.now(),workoutKey:'upper_specialization',details:[],sets:1});activeUser().workoutDraft=finishedDraft;activeUser().program.currentWorkoutKey='lower_hypertrophy';IronSixJournal.restore(activeUser());IronSixJournal.restore(activeUser())");
  assert.equal(a.run('activeUser().program.currentWorkoutKey'),'lower_b');
  assert.equal(a.run('activeUser().history.length'),1);a.close();
});
test('a completed session advances only after Finish and stays advanced on reload',async()=>{
  const a=app();await a.w.IronSixJournal.hydrated;
  a.run("chooseWorkout('lower_hypertrophy');finalWorkout(activeUser()).forEach((e,ei)=>{for(let i=0;i<e.sets;i++)activeUser().today[ei+'-'+i]={weight:'25',reps:'10',rir:'2',done:true}});saveData();renderAll()");
  assert.equal(a.run('activeUser().program.currentWorkoutKey'),'lower_hypertrophy');
  a.run('finishWorkout()');assert.equal(a.run('activeUser().program.currentWorkoutKey'),'pull_b');
  const saved=a.storage();a.close();const b=app(saved);await b.w.IronSixJournal.hydrated;
  b.run('IronSixJournal.restore(activeUser());renderAll()');
  assert.equal(b.run('activeUser().program.currentWorkoutKey'),'pull_b');
  assert.equal(b.run('activeUser().history.length'),1);b.close();
});
test('full upper specialization includes two direct chest movements across variants and equipment',()=>{
  const a=app();
  a.run(`for(const equipment of [DEFAULT_EQUIPMENT,{}, {dumbbells:true,bench:true}])for(let variant=0;variant<3;variant++){
    const u=makeUser('Chest coverage',180,equipment);u.program.currentWorkoutKey='upper_specialization';
    const plan=budgetSessionWorkout(u,build_upper_specialization(variant,u));
    const chest=plan.filter(e=>exerciseMuscles(e).includes('chest'));
    if(chest.length<2||chest.reduce((n,e)=>n+e.sets,0)<6)throw Error('Insufficient direct chest work');
    if(!plan.some(e=>exerciseMuscles(e).includes('back')))throw Error('Back coverage lost');
  }`);a.close();
});
test('cardio preferences and completed activity survive reload without changing strength',async()=>{
 const a=app();await a.w.IronSixJournal.hydrated;
 const key=a.run('activeUser().program.currentWorkoutKey'),d=a.w.document;
 const enabled=d.getElementById('cardioEnabled');enabled.checked=true;enabled.dispatchEvent(new a.w.Event('change'));
 d.getElementById('cardioLogMinutes').value='23';d.getElementById('cardioLogSave').click();
 assert.equal(a.run('activeUser().program.cardio.logs[0].minutes'),23);
 assert.equal(a.run('activeUser().program.currentWorkoutKey'),key);
 assert.equal(a.run('activeUser().history.length'),0);
 const saved=a.storage();a.close();const b=app(saved);await b.w.IronSixJournal.hydrated;
 assert.equal(b.w.document.getElementById('cardioEnabled').checked,true);
 assert.equal(b.run('IronSixCardio.recentLoad(activeUser()).minutes'),23);
 const toggle=b.w.document.getElementById('cardioEnabled');toggle.checked=false;toggle.dispatchEvent(new b.w.Event('change'));
 assert.equal(b.run('IronSixCardio.recentLoad(activeUser()).minutes'),23);
 assert.equal(b.run('activeUser().program.currentWorkoutKey'),key);assert.deepEqual(b.errors,[]);b.close();
});

test('manual workout completion preserves displaced days through journal recovery and reload',async()=>{
  const a=app();await a.w.IronSixJournal.hydrated;
  a.run("chooseWorkout('pull_a');");
  a.w.document.querySelector('.done').click();
  const sessionId=a.run('activeUser().workoutDraft.id');
  a.run('finishWorkout()');
  assert.equal(a.run('activeUser().program.currentWorkoutKey'),'push_a');
  assert.equal(a.run('activeUser().history[0].routineAfter[0]'),'push_a');
  // Simulate recovery from a stale snapshot pointing at the finished draft.
  a.run(`activeUser().workoutDraft={id:${JSON.stringify(sessionId)}};IronSixJournal.restore(activeUser());saveData()`);
  assert.equal(a.run('activeUser().program.currentWorkoutKey'),'push_a');
  const saved=a.storage();a.close();
  const b=app(saved);await b.w.IronSixJournal.hydrated;
  assert.equal(b.run('activeUser().program.currentWorkoutKey'),'push_a');
  assert.equal(b.run("activeUser().program.pendingWorkouts.includes('lower_a')"),true);
  b.close();
});

test('changing away from partial legs preserves its real work for scheduling after push',async()=>{
  const a=app();await a.w.IronSixJournal.hydrated;
  a.run("chooseWorkout('lower_a')");
  const rows=a.w.document.querySelectorAll('.exercise:first-child .done');rows[0].click();rows[1].click();
  a.run("chooseWorkout('push_a')");
  assert.equal(a.run('activeUser().program.interruptedWork.length'),1);
  a.w.document.querySelector('.done').click();a.run('finishWorkout()');
  assert.equal(a.run('activeUser().program.currentWorkoutKey'),'pull_a');
  assert.equal(a.run('activeUser().program.pendingWorkouts[1]'),'lower_a');
  assert.equal(a.run('activeUser().program.interruptedWork.length'),0);
  a.close();
});


test('unchanged journal status checks do not re-create the History table',()=>{
  const a=app(),d=a.w.document;
  try{
    a.run("showView('history');IronSixJournal.status()");
    const table=d.querySelector('#savedWorkoutTable table');
    assert(table,'History table should exist');
    a.run("IronSixJournal.status();IronSixJournal.status()");
    assert.strictEqual(d.querySelector('#savedWorkoutTable table'),table,
      'idle sync status checks must preserve the original History DOM');
    a.run("const u=activeUser();u.today['0-0']={weight:'40',reps:'10',done:true};IronSixJournal.captureSet(u,finalWorkout(u),0,0,u.today['0-0']);");
    assert.notStrictEqual(d.querySelector('#savedWorkoutTable table'),table,
      'a newly recorded set should refresh visible History');
    assert.match(d.getElementById('savedWorkoutTable').textContent,/40/);
  }finally{a.close()}
});

test('refused finish and archive cannot be uploaded or replayed after storage recovers',async()=>{
  const a=app();
  try{
    a.w.ironSixAccountScope='mock-owner';
    const j=a.w.IronSixJournal,uploaded=[];
    j.setTransport(async e=>{uploaded.push(e.kind);return {sequence:uploaded.length}});
    a.run("activeUser().today['0-0']={weight:'95',reps:'8',done:true};IronSixJournal.captureSet(activeUser(),finalWorkout(activeUser()),0,0,activeUser().today['0-0'])");
    await j.flush();
    const before=a.run('activeUser().workoutDraft.heads.session'),write=a.w.Storage.prototype.setItem;
    a.w.Storage.prototype.setItem=()=>{throw Error('quota')};
    a.run('finishWorkout()');
    assert.equal(a.run("IronSixJournal.archive(activeUser(),'reset')"),false);
    assert.equal(a.run('activeUser().workoutDraft.heads.session'),before);
    a.w.Storage.prototype.setItem=write;
    await j.flush();a.run('IronSixJournal.restore(activeUser())');
    assert.deepEqual(uploaded,['start','set']);assert.equal(a.run('activeUser().history.length'),0);
    assert.equal(a.run("activeUser().today['0-0'].weight"),'95');
    a.run('finishWorkout()');await j.flush();
    assert.deepEqual(uploaded,['start','set','finish']);
  }finally{a.close()}
});

test('a partial plank session retains its actual set number and seconds through finish and export',()=>{
  const a=app();
  try{
    a.run("finalWorkout=()=>[{name:'Plank',base:'Anterior core',sets:3,prescription:'3 × 30–60 sec',requires:[]}];activeUser().today={'0-1':{weight:'bodyweight',reps:'40',done:true}};finishWorkout();IronSixHistory.render()");
    const set=a.run('activeUser().history[0].details[0].sets[0]');
    assert.equal(set.setIndex,1);assert.equal(set.seconds,40);assert.equal(set.reps,'');
    const row=a.w.document.querySelector('.history-session table tbody tr');
    assert.equal(row.cells[0].textContent,'2');assert.equal(row.cells[4].textContent,'40');
    assert.match(a.run('IronSixHistory.csv(activeUser().history)'),/"Plank","2","bodyweight","","","40"/);
  }finally{a.close()}
});
