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

function completionApp(saved={}){
  const a=app(saved);
  a.run(fs.readFileSync('set-coach-feedback.js','utf8'));
  a.run("finalWorkout=()=>[{name:'Barbell Overhead Press',base:'Vertical press',requires:['barbell'],seedKey:'overhead_press',sets:2,prescription:'2 × 5–8'}];renderExercises()");
  return a;
}

test('trainer replaces next-set advice with completion after the last set, including without feedback',()=>{
  const a=completionApp();
  try{
    const d=a.w.document,rows=d.querySelectorAll('.set-row');
    rows[0].querySelector('.done').click();
    a.run("activeUser().today['0-0'].feedback='easy';refreshRemainingWorkout(activeUser(),finalWorkout(activeUser()))");
    assert.match(d.querySelector('.set-coach-cue').textContent,/next/i);
    rows[1].querySelector('.done').click();
    assert(d.querySelector('.set-coach-cue').classList.contains('complete'));
    assert.match(d.querySelector('.set-coach-cue').textContent,/Exercise complete/);
    assert.doesNotMatch(d.querySelector('.set-coach-cue').textContent,/next|lb|repeat/i);
    rows[1].querySelector('.done').click();
    assert(!d.querySelector('.set-coach-cue').classList.contains('complete'));
    assert.match(d.querySelector('.set-coach-cue').textContent,/next/i);
  }finally{a.close()}
});

test('completion survives reload and clears when the workout is reset',()=>{
  let a=completionApp();
  try{
    for(const row of a.w.document.querySelectorAll('.set-row'))row.querySelector('.done').click();
    const saved=a.storage();a.close();a=completionApp(saved);
    assert.match(a.w.document.querySelector('.set-coach-cue').textContent,/Exercise complete/);
    a.run('activeUser().today={};renderExercises()');
    const cue=a.w.document.querySelector('.set-coach-cue');
    assert.equal(cue.textContent,'Trainer');
    assert(!cue.classList.contains('show'));
    assert.deepEqual(a.errors,[]);
  }finally{a.close()}
});

test('a completed last row cannot hide unfinished earlier sets; completion retains pain feedback',()=>{
  const a=completionApp();
  try{
    const d=a.w.document,rows=d.querySelectorAll('.set-row');
    rows[1].querySelector('.done').click();
    a.run("activeUser().today['0-1'].feedback='pain';refreshRemainingWorkout(activeUser(),finalWorkout(activeUser()))");
    assert(d.querySelector('.set-coach-cue').classList.contains('pain'));
    assert.doesNotMatch(d.querySelector('.set-coach-cue').textContent,/Exercise complete/);
    assert.equal(rows[0].querySelector('.done').disabled,true,'pain must stop outstanding sets');
    assert.equal(rows[0].querySelector('.weight').value,'');
    // A fully logged session may also be restored with pain on its last set.
    a.run("activeUser().today['0-0']={done:true,weight:'50',reps:'6'};refreshRemainingWorkout(activeUser(),finalWorkout(activeUser()))");
    assert.match(d.querySelector('.set-coach-cue').textContent,/Exercise complete.*pain noted/);
    assert.doesNotMatch(d.querySelector('.set-coach-cue').textContent,/next|lb/i);
  }finally{a.close()}
});

test('completed set edits immediately update untouched rows and preserve feedback across render',()=>{
  const a=app(),d=a.w.document;
  a.run("nextSetRecommendation=(u,ex,ei)=>currentSessionCompleted(u,ei).length?{load:Number(u.today[ei+'-0'].weight)+5,reps:12,text:'Updated'}:null");
  const rows=d.querySelectorAll('[data-exercise-index="0"] .set-row');
  const first=rows[0],second=rows[1];
  first.querySelector('.weight').value='50';first.querySelector('.reps').value='10';first.querySelector('.done').click();
  a.run("activeUser().today['0-0'].feedback='hard'");
  first.querySelector('.weight').value='60';first.querySelector('.weight').dispatchEvent(new a.w.Event('input'));
  assert.equal(a.run("activeUser().today['0-0'].feedback"),'hard');
  assert.equal(second.querySelector('.weight').value,'65');
  a.run('renderExercises()');
  assert.equal(d.querySelectorAll('[data-exercise-index="0"] .weight')[1].value,'65');
  assert.equal(d.querySelectorAll('[data-exercise-index="0"] .weight')[0].value,'60');a.close();
});

test('Too hard with numeric RIR refreshes future targets immediately and survives reload',()=>{
  let a=app();
  const load=()=>{
    for(const file of ['load-progression-v2.js','adaptive-insights.js','set-coach-feedback.js'])a.run(fs.readFileSync(file,'utf8'));
    a.run("finalWorkout=()=>[{name:'Barbell Overhead Press',base:'Vertical press',requires:['barbell'],seedKey:'overhead_press',sets:4,prescription:'4 × 5–8'}];renderExercises()");
  };
  try{
    load();
    const d=a.w.document,rows=d.querySelectorAll('.set-row');
    // A manually edited future set must remain a draft, while untouched rows adapt.
    rows[2].querySelector('.weight').value='80';
    rows[2].querySelector('.weight').dispatchEvent(new a.w.Event('input',{bubbles:true}));
    rows[0].querySelector('.weight').value='95';
    rows[0].querySelector('.reps').value='7';
    rows[0].querySelector('.rir').value='1';
    rows[0].querySelector('.done').click();
    a.w.IronSixInsights.syncFeedback();
    d.querySelector('[data-set-feedback="hard"]').click();
    a.w.IronSixSetCoachFeedback.update();
    assert.equal(rows[0].querySelector('.weight').value,'95','completed performance is unchanged');
    assert.equal(rows[1].querySelector('.weight').value,'90');
    assert.equal(rows[1].querySelector('.reps').value,'7');
    assert.equal(rows[2].querySelector('.weight').value,'80','manual future draft is preserved');
    assert.equal(rows[3].querySelector('.weight').value,'90');
    assert.match(d.querySelector('.set-coach-cue').textContent,/Back off slightly.*90 lb/);
    const saved=a.storage();a.close();a=app(saved);load();
    const restored=a.w.document.querySelectorAll('.set-row');
    assert.equal(restored[0].querySelector('.weight').value,'95');
    assert.equal(restored[0].querySelector('.rir').value,'1');
    assert.equal(a.run("activeUser().today['0-0'].feedback"),'hard');
    assert.equal(restored[1].querySelector('.weight').value,'90');
    assert.equal(restored[2].querySelector('.weight').value,'80');
    assert.deepEqual(a.errors,[]);
  }finally{a.close()}
});
test('backoff load uses actual top set once and evaluates later backoffs in their own rep range',()=>{
  const a=app();
  a.run("var ex={name:'Barbell Bench Press',base:'Horizontal press',sets:3,prescription:'1 top set × 4–6, then 2 × 8–10'};activeUser().today={'0-0':{weight:'100',reps:'5',rir:'2',done:true}};roundLoad=x=>Math.round(x)");
  assert.equal(a.run('plannedSetTarget(activeUser(),ex,{load:110},1,0).load'),90);
  a.run("activeUser().today['0-1']={weight:'90',reps:'9',rir:'2',done:true}");
  assert.equal(a.run('plannedSetTarget(activeUser(),ex,{load:85},2,0).load'),90);
  assert.equal(a.run('plannedSetTarget(activeUser(),ex,{load:85},2,0).reps'),9);a.close();
});

test('backoff recommendations reach untouched rows and survive reload without replacing manual targets',()=>{
  let a=app();
  const setup=()=>{
    a.run(fs.readFileSync('load-progression-v2.js','utf8'));
    a.run(fs.readFileSync('set-coach-feedback.js','utf8'));
    a.run("finalWorkout=()=>[{name:'Barbell Bench Press',base:'Horizontal press',seedKey:'bench',sets:4,prescription:'1 top set × 4–6, then 3 × 8–12'}];activeUser().trainingLevel='intermediate';activeUser().goal='muscle';activeUser().workoutDifficulty='balanced';renderExercises()");
  };
  try{
    setup();
    a.run("activeUser().today={'0-0':{weight:'100',reps:'5',rir:'2',done:true},'0-1':{weight:'90',reps:'10',rir:'4',feedback:'right',done:true},'0-3':{weight:'85',reps:'9',rir:'',done:false}};saveData();renderExercises()");
    const check=()=>{
      const rows=a.w.document.querySelectorAll('.set-row');
      assert.equal(rows[2].querySelector('.weight').value,'45');
      assert.equal(rows[2].querySelector('.reps').value,'12');
      assert.equal(rows[3].querySelector('.weight').value,'40');
      assert.equal(rows[3].querySelector('.reps').value,'9');
      assert.match(a.w.document.querySelector('.suggestion strong').textContent,/45 lb plates \(22.5 lb\/side\) × about 12/);
      assert.match(a.w.document.querySelector('.set-coach-cue').textContent,/45 lb plates \(22.5 lb\/side\) × about 12/,'Trainer and next backoff row must agree');
    };
    check();const saved=a.storage();a.close();a=app(saved);setup();check();
    assert.deepEqual(a.errors,[]);
  }finally{a.close()}
});
test('cloud responses cannot recalibrate a replacement session or override newer edits',async()=>{
  for(const change of ["resetWorkout()", "chooseWorkout('lower_strength')", "activeUser().today['0-0'].reps='3';calibrationRequest++", "window.ironSixAccountScope='other-account'"]){
    const a=app();
    a.run("activeUser().today['0-0']={weight:'50',reps:'10',done:true};IronSixJournal.captureSet(activeUser(),finalWorkout(activeUser()),0,0,activeUser().today['0-0'])");
    let resolve;a.w.fetch=()=>new Promise(r=>resolve=r);
    const pending=a.run('refineWorkoutWithCloud(activeUser(),finalWorkout(activeUser()))');
    a.run(change);const before=a.run('JSON.stringify(activeUser().sessionCalibration)');
    resolve({ok:true,json:async()=>({factor:1.06,summary:'old response'})});await pending;
    assert.equal(a.run('JSON.stringify(activeUser().sessionCalibration)'),before,change);a.close();
  }
});

test('visible prescription matches reduced working-set count',()=>{const a=app();assert.equal(a.run("visiblePrescription({prescription:'4 × 8–12',sets:2})"),'2 × 8–12');a.close()});

test('invalid set inputs remain saved drafts and cannot count as completed work',()=>{
 const a=app();try{const row=a.w.document.querySelector('.set-row'),w=row.querySelector('.weight'),r=row.querySelector('.reps'),done=row.querySelector('.done');
 for(const [weight,reps] of [['-50','10'],['abc','10'],['Infinity','10'],['50',''],['50','0'],['50','-3'],['50','2.5']]){w.value=weight;w.dispatchEvent(new a.w.Event('input'));r.value=reps;r.dispatchEvent(new a.w.Event('input'));done.click();assert.equal(a.run("activeUser().today['0-0'].done"),false,`${weight}/${reps}`);assert.equal(a.run("activeUser().today['0-0'].reps"),reps);}
 w.value='0';w.dispatchEvent(new a.w.Event('input'));r.value='12';r.dispatchEvent(new a.w.Event('input'));done.click();assert.equal(a.run("activeUser().today['0-0'].done"),true);assert.equal(done.getAttribute('aria-pressed'),'true');
 r.value='';r.dispatchEvent(new a.w.Event('input'));assert.equal(a.run("activeUser().today['0-0'].done"),false);assert.equal(done.getAttribute('aria-pressed'),'false');assert.equal(a.run("IronSixJournal.all().filter(e=>e.kind==='set').at(-1).completed"),false);
 }finally{a.close()}
});
test('Done can be undone without losing the entered set or its feedback',()=>{
 const a=app();try{const row=a.w.document.querySelector('.set-row');row.querySelector('.done').click();a.run("activeUser().today['0-0'].feedback='right'");const weight=row.querySelector('.weight').value;row.querySelector('.done').click();assert.equal(a.run("activeUser().today['0-0'].done"),false);assert.equal(a.run("activeUser().today['0-0'].weight"),String(Number(weight)+45));assert.equal(a.run("activeUser().today['0-0'].feedback"),'right');}finally{a.close()}
});

test('timed bodyweight rows label seconds and preserve completed hold duration after refresh',()=>{
 const a=app();try{
  a.run(fs.readFileSync('bodyweight-load-fix.js','utf8'));
  a.run("finalWorkout=()=>[{name:'Plank',base:'Anterior core',sets:3,prescription:'3 × 30–60 sec',requires:[]}];activeUser().today={};renderExercises()");
  const card=a.w.document.querySelector('[data-exercise-index="0"]');
  assert(card.classList.contains('bodyweight-exercise'));
  assert(card.classList.contains('timed-exercise'));
  assert.equal(card.querySelector('.field-labels').children[2].textContent,'Seconds');
  assert.match(card.querySelector('.reps').getAttribute('aria-label'),/seconds/);
  assert.match(card.querySelector('.suggestion strong').textContent,/45 sec/);
  const row=card.querySelector('.set-row');row.querySelector('.reps').value='40';row.querySelector('.reps').dispatchEvent(new a.w.Event('input'));row.querySelector('.done').click();
  assert.match(card.querySelector('.suggestion strong').textContent,/Bodyweight × about 40 sec/);
  assert(!card.querySelector('.suggestion').textContent.includes('null lb'));
  assert.equal(a.run("activeUser().today['0-0'].reps"),'40');
  a.run('renderExercises()');
  assert.equal(a.w.document.querySelector('.reps').value,'40');
  assert.equal(a.run("activeUser().today['0-0'].done"),true);
 }finally{a.close()}
});
test('tempo push-ups remain repetitions with effort-based progression',()=>{
 const a=app();try{
  a.run(fs.readFileSync('bodyweight-load-fix.js','utf8'));
  a.run("finalWorkout=()=>[{name:'Tempo Push-Up',base:'Horizontal press',sets:3,prescription:'3 × 8–15 • 3 sec down',requires:[]}];activeUser().today={};renderExercises()");
  const card=a.w.document.querySelector('[data-exercise-index="0"]');
  assert(!card.classList.contains('timed-exercise'));
  assert.match(card.querySelector('.reps').getAttribute('aria-label'),/reps/);
  const recommendation=a.run("IronSixBodyweightLoad.bodyweightRecommendation(finalWorkout(activeUser())[0],{reps:10,rir:0},activeUser())");
  assert.equal(recommendation.unit,'reps');assert(recommendation.target<10);
  card.querySelector('.done').click();
  assert.equal(card.querySelectorAll('.weight')[1].value,'bodyweight','refresh preserves the next bodyweight record');
 }finally{a.close()}
});
