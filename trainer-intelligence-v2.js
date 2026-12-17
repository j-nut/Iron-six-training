(() => {
  if (window.__ironSixTrainerIntelligenceV2Loaded) return;
  window.__ironSixTrainerIntelligenceV2Loaded = true;
  const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  function sessionLoad(session){
    let volume=0,hard=0,sets=0;
    for(const ex of session?.details||[])for(const s of ex.sets||[]){
      const completed=window.IronSixProgressV2?.completedSet?.(s)??(s?.done!==false&&(s?.done===true||(s?.done==null&&(n(s?.reps)>0||n(s?.seconds)>0||n(s?.duration)>0))));
      if(!completed)continue;
      const w=n(s.weight),r=n(s.reps),rir=s.rir==null||String(s.rir).trim()===''?null:Number(s.rir);
      sets++;volume+=window.IronSixLoadAccounting?.volume(ex,s)??w*r;if(rir!=null&&Number.isFinite(rir)&&rir>=0&&rir<=1)hard++;
    }
    return {sets,volume,hard};
  }
  function bestE1(session){
    const out=new Map();
    for(const ex of session?.details||[])for(const set of ex.sets||[]){
      if(set?.done===false||window.IronSixLoadAccounting?.timed(ex,set))continue;
      const weight=window.IronSixLoadAccounting?.numeric(set.weight)??n(set.weight),reps=n(set.reps);
      if(!(weight>0)||!Number.isInteger(reps)||reps<1||reps>30)continue;
      const reserve=clamp(n(set.rir),0,5);
      const estimate=typeof e1rmFromSet==='function'?e1rmFromSet({...set,_prescription:ex._repPrescription||ex.prescription}):
        weight*(1+Math.min(reps+reserve,15)/30);
      const key=String(ex.name||'').trim().toLowerCase();
      if(key&&estimate>(out.get(key)||0))out.set(key,estimate);
    }
    return out;
  }
  // Lifts whose last two sessions both fell at least 3% short of their best in the prior four weeks.
  function decliningLifts(history,now){
    const byLift=new Map();
    for(const h of history.filter(h=>now-n(h.ts)<=42*864e5).slice().sort((a,b)=>n(a.ts)-n(b.ts)))for(const [lift,e] of bestE1(h)){if(!byLift.has(lift))byLift.set(lift,[]);byLift.get(lift).push(e)}
    return [...byLift].filter(([,list])=>{if(list.length<4)return false;const earlier=Math.max(...list.slice(0,-2));return list.slice(-2).every(e=>e<earlier*.97)}).map(([lift])=>lift);
  }
  // Weeks in a row (ending this week) with 2+ sessions and no lighter week to recover in.
  function consecutiveHardWeeks(history,now){
    const weeks=Array.from({length:8},(_,i)=>history.filter(h=>{const age=(now-n(h.ts))/864e5;return age>=i*7&&age<(i+1)*7}));
    const sets=weeks.map(list=>list.reduce((a,h)=>a+sessionLoad(h).sets,0)),avg=sets.reduce((a,b)=>a+b,0)/Math.max(1,sets.filter(Boolean).length);
    let count=0;for(let i=0;i<weeks.length;i++){if(weeks[i].length>=2&&sets[i]>=avg*.6)count++;else break}
    return count;
  }
  function trainingState(user,now=Date.now()){
    const history=(user?.history||[]).filter(h=>n(h.ts)>0&&n(h.ts)<=now&&sessionLoad(h).sets>0).sort((a,b)=>n(b.ts)-n(a.ts));
    const recent=history.filter(h=>now-n(h.ts)<=14*864e5),prior=history.filter(h=>now-n(h.ts)>14*864e5&&now-n(h.ts)<=28*864e5);
    const summarize=list=>list.reduce((a,h)=>{const l=sessionLoad(h);a.sessions++;a.sets+=l.sets;a.volume+=l.volume;a.hard+=l.hard;const e=n(h.readiness?.energy);if(e){a.energy+=e;a.energyN++}return a},{sessions:0,sets:0,volume:0,hard:0,energy:0,energyN:0});
    const r=summarize(recent),p=summarize(prior),feedback=(user?.trainingFeedback||[]).filter(x=>n(x.ts)>0&&n(x.ts)<=now&&now-n(x.ts)<=14*864e5),hardFeedback=feedback.filter(x=>x.feedback==='hard'||x.feedback==='pain').length,easyFeedback=feedback.filter(x=>x.feedback==='easy').length;
    const avgEnergy=r.energyN?r.energy/r.energyN:null,volumeChange=p.volume?((r.volume-p.volume)/p.volume)*100:null;
    // Load is judged against this lifter's own previous four weeks, not fixed set counts that
    // every regular trainee exceeds (which made the energy slider the only real signal).
    const baselineList=history.filter(h=>now-n(h.ts)>14*864e5&&now-n(h.ts)<=42*864e5),b=summarize(baselineList);
    // Average only over the weeks that actually contain training, so a lifter with three weeks of
    // history isn't compared against a four-week window that is a quarter empty.
    const baselineWeeks=new Set(baselineList.map(h=>Math.floor((now-n(h.ts))/(7*864e5)))).size,baselineSets=b.sessions>=3&&baselineWeeks?b.sets/baselineWeeks*2:null;
    const loadRatio=baselineSets?r.sets/baselineSets:null,hardShare=r.sets?r.hard/r.sets:0;
    const declining=decliningLifts(history,now),straightWeeks=consecutiveHardWeeks(history,now);
    let fatigue=0; if(avgEnergy!=null)fatigue+=(5-avgEnergy)*12;
    if(loadRatio!=null&&loadRatio>=1.3)fatigue+=12;if(loadRatio!=null&&loadRatio>=1.5)fatigue+=10;
    if(r.sets>=12&&hardShare>=.4)fatigue+=10;if(hardFeedback>=3)fatigue+=12;if(hardFeedback>=6)fatigue+=8;if(volumeChange!=null&&volumeChange>35)fatigue+=10;
    if(declining.length>=2)fatigue+=15;if(straightWeeks>=6)fatigue+=15;
    fatigue=clamp(Math.round(fatigue),0,100);
    let phase='Build',recommendation='Continue progressive training and let performance drive small load changes.';
    if(recent.length<3){phase='Learning';recommendation='Keep logging your weight, reps and how hard each set felt. A few sessions in, your coach can start setting targets from your real numbers.'}
    else if(fatigue>=65){phase='Deload suggested';recommendation='Reduce working sets about 25–35% for the next several sessions, keep technique crisp, and avoid forcing failure.'}
    else if(fatigue>=45){phase='Manage fatigue';recommendation='Keep priority lifts, trim accessory volume about 10–20%, and avoid unnecessary failure work until readiness improves.'}
    else if(easyFeedback>=4&&hardFeedback===0){phase='Progress';recommendation='Performance feedback supports gradual progression; increase only where rep quality and RIR remain on target.'}
    const difficulty=window.IronSixDifficulty?.effectiveFor(user)||user?.workoutDifficulty||'balanced';
    if(difficulty==='light'&&fatigue<45){phase=recent.length<3?'Learning':'Build';recommendation='Keep this Light session comfortable with about 4 reps in reserve. Easy feedback is expected; it does not require a load increase. Change Today’s difficulty when you want a more demanding session.'}
    return {phase,fatigue,recommendation,recent14:{sessions:r.sessions,sets:r.sets,volume:Math.round(r.volume),hardSets:r.hard,avgEnergy:avgEnergy==null?null:Math.round(avgEnergy*10)/10},prior14:{sessions:p.sessions,sets:p.sets,volume:Math.round(p.volume)},volumeChange:volumeChange==null?null:Math.round(volumeChange),feedback14:{easy:easyFeedback,hard:feedback.filter(x=>x.feedback==='hard').length,pain:feedback.filter(x=>x.feedback==='pain').length,right:feedback.filter(x=>x.feedback==='right').length}};
  }
  function coachPayload(user){
    const analytics=window.IronSixInsights?.analyze?.(user)||null;
    return {trainingState:trainingState(user),workoutDifficulty:window.IronSixDifficulty?.effectiveFor(user)||user?.workoutDifficulty||'balanced',setFeedback:(user?.trainingFeedback||[]).slice(0,30),analytics:analytics?{sessions7:analytics.sessions7,sets7:analytics.sets7,volume7:analytics.volume7,trends:analytics.trends?.slice(0,6),freshness:analytics.freshness}:null};
  }
  const nativeFetch=window.fetch?.bind(window);
  if(nativeFetch&&!window.__ironSixTrainerFetchWrapped){
    window.__ironSixTrainerFetchWrapped=true;
    window.fetch=async(input,init={})=>{
      try{
        const url=typeof input==='string'?input:input?.url||'';
        if(/\/api\/coach(?:\?|$)/.test(url)&&String(init.method||'GET').toUpperCase()==='POST'&&typeof init.body==='string'&&typeof activeUser==='function'){
          const body=JSON.parse(init.body);body.context=body.context||{};Object.assign(body.context,coachPayload(activeUser()));init={...init,body:JSON.stringify(body)};
        }
      }catch(_){}
      return nativeFetch(input,init);
    };
  }
  function renderPlan(){
    if(typeof document==='undefined'||typeof activeUser!=='function')return;const plan=document.getElementById('plan');if(!plan)return;
    let box=document.getElementById('trainingBlockStatus');if(!box){box=document.createElement('div');box.id='trainingBlockStatus';box.className='section';const first=plan.querySelector('.section');if(first)plan.insertBefore(box,first);else plan.appendChild(box)}
    const state=trainingState(activeUser()),pct=state.volumeChange==null?'Not enough history':`${state.volumeChange>=0?'+':''}${state.volumeChange}% vs prior 14 days`;
    box.innerHTML=`<div class="section-head"><div><h2>Estimated training fatigue</h2><small>A guide from logged work and feedback; consider soreness and performance too</small></div></div><div class="note"><strong>${state.phase}</strong><br><br>${state.recommendation}<br><br><strong>Estimated fatigue:</strong> ${state.fatigue}/100<br><strong>Recent work:</strong> ${state.recent14.sets} logged sets across ${state.recent14.sessions} sessions<br><strong>Trend:</strong> ${pct}</div>`;
  }
  const oldRender=window.IronSixInsights?.render;
  if(oldRender)window.IronSixInsights.render=function(){const out=oldRender.apply(this,arguments);renderPlan();return out};
  document.addEventListener('click',e=>{if(e.target.closest?.('[data-view="plan"]'))setTimeout(renderPlan,0)});
  document.getElementById('finishBtn')?.addEventListener('click',()=>setTimeout(renderPlan,0));
  window.IronSixTrainerV2={trainingState,coachPayload,renderPlan};
  renderPlan();
})();
