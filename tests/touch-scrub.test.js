const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');

function app(){
  const dom=new JSDOM(fs.readFileSync('index.html','utf8'),{
    url:'https://iron-six.test/',runScripts:'outside-only',pretendToBeVisual:true
  });
  const w=dom.window,ctx=dom.getInternalVMContext(),errors=[];
  w.confirm=()=>true;w.scrollTo=()=>{};
  w.setInterval=()=>0;w.setTimeout=()=>0;w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.fetch=async()=>({ok:false,json:async()=>({})});
  w.addEventListener('error',event=>errors.push(event.error));
  for(const file of [...w.document.scripts].map(s=>s.getAttribute('src').split('?')[0])
    .filter(x=>!['cloud-sync.js','cloud-history-sync.js'].includes(x))){
    vm.runInContext(fs.readFileSync(file,'utf8'),ctx,{filename:file});
  }
  vm.runInContext(fs.readFileSync('active-workout-clean.js','utf8'),ctx,{filename:'active-workout-clean.js'});
  vm.runInContext('renderAll();IronSixActiveWorkoutClean.apply()',ctx);
  w.document.getElementById('sessionBeginBtn').click();
  vm.runInContext('IronSixActiveWorkoutClean.apply()',ctx);
  return {w,run:code=>vm.runInContext(code,ctx),errors,close:()=>w.close()};
}

function pointer(win,el,type,y){
  const e=new win.Event(type,{bubbles:true,cancelable:true});
  for(const [k,v] of Object.entries({pointerType:'touch',isPrimary:true,pointerId:4,clientY:y,clientX:20}))
    Object.defineProperty(e,k,{value:v});
  el.dispatchEvent(e);
  return e;
}

function field(doc,kind){
  const card=doc.querySelector('#exerciseList .exercise:not(.sc-hidden)');
  const input=card.querySelector('input.'+kind);
  const overlay=input.closest('.awc-adjust-field')?.querySelector('.awc-touch-target');
  assert(overlay,'a separate, non-editable touch surface must cover '+kind);
  assert.equal(overlay.getAttribute('aria-hidden'),'true');
  assert.equal(overlay.tagName,'SPAN','touching a real input can prematurely open Android keyboard');
  return {input,overlay,card};
}

for(const ending of ['outside release','capture lost','touch fallback','blur','pagehide','hidden','render']) {
  test(`scrub popup is removed and changed value saved once after ${ending}`,()=>{
    const a=app();
    try{
      const w=a.w,d=w.document,{input,overlay}=field(d,'weight');
      let arm,events=0;
      w.setTimeout=(fn,ms)=>{if(ms===380)arm=fn;return 101};
      input.addEventListener('input',()=>events++);
      const baseline=Number(input.value||0);
      pointer(w,overlay,'pointerdown',300);arm();pointer(w,overlay,'pointermove',260);
      assert(d.querySelector('.awc-scrub-value'));
      if(ending==='outside release'){
        const unrelated=new w.Event('pointerup',{bubbles:true});
        Object.defineProperty(unrelated,'pointerId',{value:99});d.body.dispatchEvent(unrelated);
        assert(d.querySelector('.awc-scrub-value'),'another pointer must not end the gesture');
        pointer(w,d.body,'pointerup',260);
      }else if(ending==='capture lost')pointer(w,overlay,'lostpointercapture',260);
      else if(ending==='touch fallback')w.dispatchEvent(new w.Event('touchend'));
      else if(ending==='hidden'){
        Object.defineProperty(d,'hidden',{value:true,configurable:true});
        d.dispatchEvent(new w.Event('visibilitychange'));
      }else if(ending==='render')a.run('renderExercises()');
      else w.dispatchEvent(new w.Event(ending));
      assert.equal(d.querySelector('.awc-scrub-value'),null);
      assert(!input.classList.contains('awc-scrubbing'));
      assert.notEqual(d.activeElement,input);
      assert.equal(events,1);
      assert.equal(Number(a.run("activeUser().today['0-0'].weight")),baseline+5+45);
      pointer(w,overlay,'pointerup',260);
      assert.equal(events,1,'late pointer release cannot save twice');
      assert.deepEqual(a.errors,[]);
    }finally{a.close()}
  });
}

test('lost capture during release is reentrant-safe and a new drag works immediately',()=>{
  const a=app();
  try{
    const w=a.w,d=w.document,{input,overlay}=field(d,'reps');
    let arm,events=0;w.setTimeout=(fn,ms)=>{if(ms===380)arm=fn;return 101};
    overlay.releasePointerCapture=()=>pointer(w,overlay,'lostpointercapture',260);
    input.addEventListener('input',()=>events++);
    const start=Number(input.value||1);
    for(let i=0;i<2;i++){
      pointer(w,overlay,'pointerdown',300);arm();pointer(w,overlay,'pointermove',260);
      pointer(w,overlay,'pointerup',260);
      assert.equal(d.querySelector('.awc-scrub-value'),null);
    }
    assert.equal(Number(input.value),start+4);
    assert.equal(events,2);
    assert.deepEqual(a.errors,[]);
  }finally{a.close()}
});

test('scrub helper applies natural increments and clamps safe ranges',()=>{
  const a=app();
  try{
    const fn=a.w.IronSixActiveWorkoutClean.scrubValue;
    assert.equal(fn('30',2,'weight'),35);
    assert.equal(fn('32.5',-3,'weight'),25);
    assert.equal(fn('13',2,'reps'),15);
    assert.equal(fn('2',-99,'reps'),1);
    assert.equal(fn('0',-10,'weight'),0);
    assert.equal(fn('200',40,'reps'),200);
    assert.equal(fn('2000',4,'weight'),2000);
  }finally{a.close()}
});

test('long press touches a non-editable element and never focuses the keyboard input',()=>{
  const a=app();
  try{
    const w=a.w,d=w.document,{input,overlay}=field(d,'weight');
    let arm=null,events=0;
    w.setTimeout=(fn,ms)=>{if(ms===380)arm=fn;return 101};
    input.addEventListener('input',()=>events++);
    const baseline=Number(input.value||0);
    const initiallySaved=a.run("activeUser().today['0-0']?.weight ?? null");
    const down=pointer(w,overlay,'pointerdown',300);
    assert(down.defaultPrevented,'native browser focus is blocked on touch down');
    assert.notEqual(d.activeElement,input,'IME must remain closed while holding');
    assert(arm,'hold must wait before activation');
    arm();
    assert.notEqual(d.activeElement,input,'IME must remain closed once scrub activates');
    assert(d.querySelector('.awc-scrub-value'),'floating live readout');
    pointer(w,overlay,'pointermove',260);
    assert.equal(Number(input.value),baseline+5);
    assert.equal(events,0,'no save on each move');
    assert.equal(a.run("activeUser().today['0-0']?.weight ?? null"),initiallySaved);
    pointer(w,overlay,'pointerup',260);
    assert.notEqual(d.activeElement,input,'releasing a scrub must not summon the IME');
    assert.equal(d.querySelector('.awc-scrub-value'),null);
    assert.equal(events,1,'one standard input event commits the change');
    assert.equal(Number(a.run("activeUser().today['0-0'].weight")),baseline+5+45);
    assert.strictEqual(input.isConnected,true);
    assert.deepEqual(a.errors,[]);
  }finally{a.close()}
});

test('quick tap focuses only upon release; reps scrub saves once',()=>{
  const a=app();
  try{
    const w=a.w,d=w.document,{input,overlay}=field(d,'reps');
    let arm=null;
    w.setTimeout=(fn,ms)=>{if(ms===380)arm=fn;return 202};
    pointer(w,overlay,'pointerdown',210);
    assert.notEqual(d.activeElement,input,'keyboard cannot open on touch down');
    pointer(w,overlay,'pointerup',210);
    assert.strictEqual(d.activeElement,input,'tap release activates ordinary typing');
    assert(d.body.classList.contains('ix-editing-set'),'bottom dock retracts while keyboard editing');
    input.blur();
    const start=Number(input.value||1);
    pointer(w,overlay,'pointerdown',210);
    arm();
    pointer(w,overlay,'pointermove',170);
    assert.equal(Number(input.value),start+2);
    pointer(w,overlay,'pointerup',170);
    assert.notEqual(d.activeElement,input,'hold must not refocus or launch keyboard');
    assert.equal(Number(a.run("activeUser().today['0-0'].reps")),start+2);
    assert.match(input.getAttribute('aria-description'),/Tap to type/);
    assert(d.querySelector('.awc-scrub-tip'));
  }finally{a.close()}
});

test('a cancelled or moved-before-hold gesture neither focuses input nor changes weight',()=>{
  const a=app();
  try{
    const w=a.w,d=w.document,{input,overlay}=field(d,'weight');
    let arm=null;w.setTimeout=(fn,ms)=>{if(ms===380)arm=fn;return 303};
    const value=input.value;
    pointer(w,overlay,'pointerdown',200);
    pointer(w,overlay,'pointermove',145);
    arm();
    pointer(w,overlay,'pointerup',145);
    assert.equal(input.value,value);
    assert.notEqual(d.activeElement,input);
    pointer(w,overlay,'pointerdown',200);
    pointer(w,overlay,'pointercancel',200);
    assert.notEqual(d.activeElement,input);
    assert.equal(d.querySelector('.awc-scrub-value'),null);
  }finally{a.close()}
});

test('editing mode retracts and restores the floating dock, unlike a hold',()=>{
  const a=app();
  try{
    const w=a.w,d=w.document,{input,overlay}=field(d,'reps');
    w.setTimeout=(fn,ms)=>{if(ms===0)fn();return 404};
    pointer(w,overlay,'pointerdown',220);
    assert(!d.body.classList.contains('ix-editing-set'));
    pointer(w,overlay,'pointerup',220);
    assert(d.body.classList.contains('ix-editing-set'));
    input.blur();
    assert(!d.body.classList.contains('ix-editing-set'));
    const css=fs.readFileSync('workout-polish.css','utf8');
    assert(css.includes('body.ix-editing-set .bottom-nav'));
    assert(css.includes('pointer-events:none!important'));
  }finally{a.close()}
});

test('tap selects the previous number; typing replaces it and keeps the focused element mounted',()=>{
  const a=app();
  try{
    const w=a.w,d=w.document,{input,overlay}=field(d,'weight');
    pointer(w,overlay,'pointerdown',210);pointer(w,overlay,'pointerup',210);
    assert.equal(d.activeElement,input);
    assert.equal(input.selectionStart,0);
    assert.equal(input.selectionEnd,input.value.length);
    input.setRangeText('12.5',input.selectionStart,input.selectionEnd,'end');
    input.dispatchEvent(new w.Event('input',{bubbles:true}));
    assert.equal(input.value,'12.5');
    assert.equal(d.activeElement,input);
    assert.equal(Number(a.run("activeUser().today['0-0'].weight")),57.5);
    assert.equal(input.selectionStart,4);
  }finally{a.close()}
});

test('asynchronous recommendation refresh leaves an untouched focused field alone',()=>{
  const a=app();
  try{
    const d=a.w.document,{input}=field(d,'reps');
    input.focus();input.value='123';input.setSelectionRange(1,1);
    a.run('refreshRemainingWorkout(activeUser(),finalWorkout(activeUser()))');
    assert.equal(input.value,'123');
    assert.equal(input.selectionStart,1);
    assert.equal(d.activeElement,input);
  }finally{a.close()}
});

test('removing a focused input during render restores the bottom navigation',()=>{
  const a=app();
  try{
    const d=a.w.document,{input}=field(d,'reps');
    input.focus();
    assert(d.body.classList.contains('ix-editing-set'));
    a.run('renderExercises();IronSixActiveWorkoutClean.apply()');
    assert(!input.isConnected);
    assert(!d.body.classList.contains('ix-editing-set'));
  }finally{a.close()}
});
