const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=file=>fs.readFileSync(file,'utf8');

const urgent=[
  'I have chest pain and shortness of breath right now. What should I do next?',
  'I just fainted while exercising. What weight should I use?',
  'My chest hurts. How do I squat?',
  'I can’t breathe. Show me the first exercise.',
  'I passed out during my last set, can I finish?'
];
const pause=['I have sharp knee pain. Should I warm up?', 'I feel dizzy. What should I do next?'];
const workout=[{name:'Squat',sets:3,prescription:'3 × 6–8'}];
function assertSafe(out,level){
  assert.equal(out.safety,level);
  assert.match(out.reply,/stop/i);
  if(level==='urgent')assert.match(out.reply,/emergency number/i);
  assert(!/continue with|working load|\d+\s*×/i.test(out.reply));
  for(const key of ['actions','videos','followUps'])assert.equal(out[key].length,0);
}

test('safety guidance preempts exercise guides, online requests and offline progression prompts',async()=>{
  for(const protocol of ['https:','capacitor:']){
    let calls=0;
    const window={location:{protocol},fetch:async()=>{calls++;return new Response('{}')},
      IronSixExerciseGuide:{teachingResponse:()=>{throw Error('unsafe guide')}}};
    vm.runInNewContext(read('local-ai-fallback.js'),{window,Response,AbortController,setTimeout,clearTimeout});
    const ask=async(message,today=[])=> (await window.fetch('/api/coach',{method:'POST',body:JSON.stringify({message,context:{workout,today}})})).json();
    for(const message of urgent)assertSafe(await ask(message),'urgent');
    for(const message of pause)assertSafe(await ask(message),'pause');
    assertSafe(await ask('What next?',[{done:true,feedback:'pain',key:'0-0'}]),'pause');
    assert.equal(calls,0);
    assert.equal(window.IronSixCoachSafety({message:'What is the best chest exercise?'}),null);
    assert.equal(window.IronSixCoachSafety({message:'Pain-free warm-up ideas?'}),null);
    assert.equal(window.IronSixCoachSafety({message:'What next?',context:{today:[{feedback:'pain',done:false}]}}),null);
  }
});

test('the offline client and both independent backend deployments enforce identical safety rules',async()=>{
  const policy=source=>source.match(/function coachSafety\(payload(?:\: any)?\) \{[\s\S]*?\n\s*\}/)[0]
    .replace('payload: any','payload').split('\n').map(line=>line.trim()).join('\n');
  const vercel=read('api/coach.js'),edge=read('supabase/functions/coach/index.ts');
  assert.equal(policy(vercel),policy(read('local-ai-fallback.js')));
  assert.equal(policy(vercel),policy(edge));
  assert(edge.indexOf('const safety=coachSafety(body)')>0 && edge.indexOf('const safety=coachSafety(body)')<edge.indexOf('const apiKey=Deno.env'));
  const ctx={process:{env:{}}};
  vm.runInNewContext(vercel.replace('export default async function handler','async function handler'),ctx);
  for(const message of [...urgent,...pause]){
    const res={setHeader(){},status(n){assert.equal(n,200);return this},json(out){return out}};
    assertSafe(await ctx.handler({method:'POST',body:{message}},res),urgent.includes(message)?'urgent':'pause');
  }
});

test('Coach, progress and the engine agree on high reps, reserve caps and freshness',()=>{
  const c={setTimeout(){}};
  c.window=c;vm.createContext(c);
  for(const file of ['load-accounting.js','engine.js','adaptive-insights.js','trainer-intelligence-v2.js','progress-analytics-v2.js']){
    if(file==='trainer-intelligence-v2.js')c.document={addEventListener(){},getElementById(){return null}};
    vm.runInContext(read(file),c,{filename:file});
  }
  for(const [reps,rir] of [[20,2],[30,5],[8,9],[10,''],[31,2],[2.5,1]]){
    const w=100;
    assert.equal(c.IronSixInsights.estimatedMax(w,reps,rir),Math.round((c.e1rmFromSet({weight:w,reps,rir})||0)*10)/10);
  }
  assert.equal(c.IronSixInsights.estimatedMax(100,20,2),150);
  const now=Date.now(),exercise={name:'Barbell Bench Press',seedKey:'bench',sets:Array.from({length:8},()=>({done:true,weight:100,reps:8,rir:0}))};
  const u={history:[{ts:now-62*36e5,muscles:['chest'],details:[exercise]}]};
  const history=c.IronSixProgressV2.recovery(u,now).chest;
  assert.equal(history.label,'Nearly ready');
  assert.equal(c.IronSixTrainerV2.coachPayload(u).analytics.freshness.chest.score,history.score);
  exercise.sets=[{done:true,reps:5,weight:45,rir:''}];
  u.history[0].ts=now-36e5;
  assert.equal(c.IronSixProgressV2.recovery(u,now).chest.label,'Recently trained');
  assert.equal(c.IronSixInsights.flattenHistory(u)[0].rir,null);
  assert.equal(c.IronSixProgressV2.recovery(u,now).chest.hard,0);
  u.history.push({ts:now+864e5,details:[exercise]});
  assert.equal(c.IronSixProgressV2.exerciseHistory(u,exercise.name).length,1);
  assert.equal(c.IronSixInsights.analyze(u,now).trends.length,0);
});
