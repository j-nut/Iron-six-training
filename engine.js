function buildWorkout(u){const key=u.program?.currentWorkoutKey||'lower_strength';const variant=currentVariant(u,key);return optionsFor(key,variant,u).filter(Boolean).map(x=>({...x,variant}))}
function exerciseMuscles(exercise){const seed=String(exercise?.seedKey||'');if(seed==='squat'||seed==='split_squat')return ['quads','glutes'];if(seed==='hinge')return ['hamstrings','glutes'];if(seed==='hip_thrust')return ['glutes'];if(seed==='ham_curl')return ['hamstrings'];if(seed==='calves')return ['calves'];if(seed==='core')return ['core'];if(seed==='bench'||seed==='chest_press')return ['chest','triceps','shoulders'];if(seed==='fly')return ['chest'];if(seed==='overhead_press')return ['shoulders','triceps'];if(seed==='lateral_raise'||seed==='rear_delt')return ['shoulders'];if(seed==='pullup'||seed==='row')return ['back','biceps'];if(seed==='lat_iso')return ['back'];if(seed==='curl'||seed==='hammer_curl')return ['biceps'];if(seed==='triceps')return ['triceps'];if(seed==='arms')return ['biceps','triceps'];return []}
function tailorWorkout(base,minutes,u){
 const m=Math.max(10,Math.min(120,Number(minutes)||60));
 const ordered=base.map((e,i)=>({...e,_i:i})).sort((a,b)=>(a.priority||2)-(b.priority||2)||a._i-b._i);
 const targetSets=m<=15?6:m<=20?8:m<=30?11:m<=45?15:m<=60?20:28;
 let remaining=targetSets;const selected=[];
 for(const e of ordered){if(remaining<=0)break;const take=Math.min(e.sets,remaining);if(take>0){selected.push({...e,sets:take});remaining-=take}}
 if(u&&m<=30){const coverage=muscleCoverage(u),due=new Set(MUSCLE_GROUPS.filter(m=>coverage.last[m]===null||coverage.last[m]>=3)),candidate=ordered.find(exercise=>!selected.some(chosen=>chosen._i===exercise._i)&&exerciseMuscles(exercise).some(muscle=>due.has(muscle)&&!selected.some(chosen=>exerciseMuscles(chosen).includes(muscle))));if(candidate){const donor=[...selected].sort((a,b)=>(b.priority||2)-(a.priority||2)||b.sets-a.sets).find(exercise=>exercise.sets>1);if(donor){donor.sets-=1;selected.push({...candidate,sets:1})}}}
 return selected.sort((a,b)=>a._i-b._i).map(({_i,...e})=>e);
}
function getWorkout(u){return typeof budgetSessionWorkout==='function'?buildWorkout(u):tailorWorkout(buildWorkout(u),u.workoutMinutes||60,u)}
function durationSummary(minutes){const m=Number(minutes)||60;if(m<=15)return 'Only the highest-value movement patterns and a short finisher.';if(m<=20)return 'Priority compounds plus one targeted accessory.';if(m<=30)return 'Main strength work plus focused hypertrophy volume.';if(m<=45)return 'Balanced strength + hypertrophy with multiple movement patterns.';if(m<=60)return 'Full strength-and-size session with normal accessory volume.';return 'Extended session with full programmed volume and normal rest periods.'}
function equipmentLabel(u){if(window.IronSixDifficulty?.effectiveFor(u)==='bodyweight')return 'Bodyweight only';const n=EQUIPMENT.filter(([k])=>has(u,k)).length+(u.customEquipment||[]).length;return n===0?'Bodyweight only':`${n} equipment option${n===1?'':'s'}`}
function parseLoad(v){const text=String(v??'').trim();const n=Number.parseFloat(text);return Number.isFinite(n)&&/^(?:\d+(?:\.\d*)?|\.\d+)(?:\s*lbs?(?:\s+(?:each|per hand|total))?)?$/i.test(text)?n:null}
function setPrescriptionRanges(ex){const m=String(ex?.prescription||'').match(/^1\s+top\s+set\s*[×x]\s*(\d+)\s*[–-]\s*(\d+)\s*,?\s*then\s*(\d+)\s*[×x]\s*(\d+)\s*[–-]\s*(\d+)/i);return m?{top:[Number(m[1]),Number(m[2])],backoff:[Number(m[4]),Number(m[5])]}:null}
function repRange(ex){const text=String(ex.prescription||''),m=text.match(/(\d+)\s*[–-]\s*(\d+)/);if(m)return [Number(m[1]),Number(m[2])];const fixed=text.match(/[×x]\s*(\d+)(?!\d)(?!\s*(?:s(?:ec)?\b|seconds?\b))/i);return fixed?[Number(fixed[1]),Number(fixed[1])]:[8,12]}
function repTarget(ex){const [a,b]=repRange(ex);return Math.round((a+b)/2)}
// Equipment metadata is authoritative; names only support older imported exercises.
function exerciseLoadEquipment(ex){
 const name=String(ex?.name||''),requires=Array.isArray(ex?.requires)?ex.requires:null;
 if(requires?.includes('dumbbells'))return 'dumbbell';
 if(requires?.includes('landmine')||/\blandmine\b|meadows row/i.test(name))return 'landmine';
 if(requires?.includes('barbell'))return 'barbell';
 if(requires?.includes('bands'))return 'band';
 if(/\bdumbbell\b|\bgoblet squat\b/i.test(name))return 'dumbbell';
 if(/\bbarbell\b|\bpendlay\b|high-bar back squat|close-grip bench press/i.test(name))return 'barbell';
 if(/\bweighted|\bloaded|\bmachine|\bcable|\bkettlebell|\bband|\bmedicine ball/i.test(name)||(ex?.requiresCustom||[]).length)return 'other';
 if(requires&&requires.every(key=>['bench','rack','pullup','abwheel'].includes(key)))return 'bodyweight';
 if(/bodyweight|push[- ]?up|pull[- ]?up|chin[- ]?up|plank|single-leg hip hinge|cyclist squat/i.test(name))return 'bodyweight';
 return 'other';
}
// Smallest load change the user's equipment allows. Dumbbells and barbells default to 5 lb;
// a profile can opt into 2.5 lb (fractional dumbbells, 1.25 lb plates) so light lifts can progress.
function loadIncrement(ex,u){
 const equipment=exerciseLoadEquipment(ex);
 const raw=equipment==='dumbbell'?u?.capacities?.dumbbellStep:['barbell','landmine'].includes(equipment)?u?.capacities?.barbellStep:null;
 const step=Number(raw)===2.5?2.5:5;return equipment==='landmine'&&typeof window!=='undefined'&&window.IronSixLoadAccounting?step/2:step;
}
function availableDumbbellWeights(ex,u){
 if(exerciseLoadEquipment(ex)!=='dumbbell'||!Array.isArray(u?.capacities?.dumbbellWeights))return null;
 const weights=[...new Set(u.capacities.dumbbellWeights.filter(x=>typeof x==='number'&&Number.isFinite(x)&&x>=.5&&x<=250))].sort((a,b)=>a-b);
 return weights.length?weights:null;
}
function roundLoad(x,ex,u,direction='nearest'){
 if(!Number.isFinite(x)||x<=0)return null;
 const weights=availableDumbbellWeights(ex,u);
 if(weights){
  if(direction==='down')return weights.filter(w=>w<=x).at(-1)??weights[0];
  if(direction==='up')return weights.find(w=>w>=x)??weights.at(-1);
  return weights.reduce((best,w)=>Math.abs(w-x)<Math.abs(best-x)?w:best,weights[0]);
 }
 const equipment=exerciseLoadEquipment(ex),step=loadIncrement(ex,u);
 const accounting=typeof window!=='undefined'?window.IronSixLoadAccounting:null,empty=accounting?.emptyWeight(ex,u)||0;
 if(empty){
  const quantize=direction==='down'?Math.floor:direction==='up'?Math.ceil:Math.round;
  const maximum=Number(u?.capacities?.barbellMax);
  const plates=Math.max(0,quantize((x-empty)/step)*step);
  const ceiling=Number.isFinite(maximum)&&maximum>0?Math.max(0,Math.floor((maximum-accounting.barWeight(u))/step)*step):Infinity;
  return Number((empty+Math.min(plates,ceiling)).toFixed(4));
 }
 let r=Math.max(step,(direction==='down'?Math.floor(x/step):direction==='up'?Math.ceil(x/step):Math.round(x/step))*step);
 const configured=Number(equipment==='dumbbell'?u.capacities?.dumbbellMax:['barbell','landmine'].includes(equipment)?u.capacities?.barbellMax:null);
 // New profiles start with a 30 lb dumbbell cap nobody was asked about. While it is still that
 // untouched default, heavier dumbbells the user has actually logged prove it wrong. Any other
 // value was chosen deliberately (e.g. after selling heavy dumbbells) and is always respected.
 const cap=equipment==='dumbbell'&&configured===30?Math.max(configured,heaviestLogged(u,equipment)):configured;
 if(Number.isFinite(cap)&&cap>0)r=Math.min(r,cap);
 return r;
}
const heaviestLoggedCache=new WeakMap();
function heaviestLogged(u,equipment){
 if(!u||!['dumbbell','barbell','landmine'].includes(equipment))return 0;
 const signature=JSON.stringify([(u.history||[]).map(h=>[h.ts,(h.details||[]).map(d=>[d.name,(d.sets||[]).map(s=>[s.weight,s.done])])]),u.today||{},u.workoutDraft?.plan?.map(e=>e.name)]);
 let cached=heaviestLoggedCache.get(u);
 if(!cached||cached.signature!==signature){
  const max={};const note=(name,weight)=>{const kind=exerciseLoadEquipment({name}),w=parseLoad(weight);if(w>0&&w>(max[kind]||0))max[kind]=w};
  (u.history||[]).forEach(h=>(h.details||[]).forEach(d=>(d.sets||[]).forEach(s=>{if(s?.done!==false)note(d.name,s?.weight)})));
  const plan=u.workoutDraft?.plan||[];Object.entries(u.today||{}).forEach(([key,s])=>{const ex=plan[Number(key.split('-')[0])];if(ex&&s?.done)note(ex.name,s.weight)});
  cached={signature,max};heaviestLoggedCache.set(u,cached);
 }
 return equipment==='landmine'?Math.max(cached.max.landmine||0,cached.max.barbell||0):cached.max[equipment]||0;
}
function historySetsFor(u,matcher){
 const rows=[];(u.history||[]).forEach(h=>(h.details||[]).forEach(d=>{if(matcher(d))(d.sets||[]).forEach((x,index)=>{if(x.done===true||(x.done==null&&parseLoad(x.weight)>0&&Number(x.reps)>0))rows.push({...x,_setIndex:Number.isInteger(x.setIndex)?x.setIndex:index,_date:Number(h.ts)||0,_exercise:d.name,_base:d.base,_prescription:d.prescription||''})})}));
 return rows.sort((a,b)=>b._date-a._date);
}
// One estimate for planning and reporting. High-rep sets are capped to
// limit extrapolation. An unreported reserve contributes no extra reps.
function e1rmFromSet(set){
 const weight=parseLoad(set.weight), reps=Number(set.reps), reserve=Number(set.rir);
 if(set.done===false||!weight||!Number.isInteger(reps)||reps<1||reps>30)return null;
 if(typeof window!=='undefined'&&window.IronSixLoadAccounting?.timed({prescription:set._prescription},set))return null;
 const effective=Math.min(15,reps+(Number.isFinite(reserve)?Math.max(0,Math.min(5,reserve)):0));
 return weight*(1+effective/30);
}
function median(nums){const a=[...nums].sort((x,y)=>x-y);if(!a.length)return null;const m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2}
function benchReferenceE1RM(u){const nums=String(u.benchBest||'').match(/\d+(?:\.\d+)?/g)||[];if(nums.length<2)return null;const w=Number(nums[0]),reps=Number(nums[nums.length-1]);return w&&reps?w*(1+reps/30):null}
const SEED_FACTORS={squat:.52,hinge:.60,bench:.38,overhead_press:.22,row:.38,hip_thrust:.55,curl:.10,triceps:.10,split_squat:.14,lateral_raise:.035,ham_curl:.08,calves:.18,chest_press:.16};
function demographicSeed(u,ex){
 const key=ex.seedKey||'',equipment=exerciseLoadEquipment(ex);
 // Band tension is not a pound load, and a good morning is far weaker than a Romanian deadlift.
 const baseFactor=/good morning/i.test(ex.name||'')?.25:SEED_FACTORS[key];if(!baseFactor||equipment==='bodyweight'||equipment==='band')return null;
 const level={unknown:.78,beginner:.72,intermediate:1,advanced:1.22}[u.trainingLevel]||.78;
 const age=Number(u.age)||35;const ageAdj=age<45?1:age<55?.95:age<65?.90:.85;
 let load=u.weight*baseFactor*level*ageAdj;
 if(equipment==='dumbbell')load/=2;
 if(equipment==='landmine')load*=.70;
 const seeded=roundLoad(load,ex,u);
 // An empty Olympic bar is 45 lb, so no barbell exercise can start lighter than that.
 return equipment==='barbell'&&seeded?Math.max((typeof window!=='undefined'&&window.IronSixLoadAccounting?.emptyWeight(ex,u))||45,seeded):seeded;
}
// Volume cuts must actually remove work: Math.ceil turned 3 sets × 0.75 back into 3.
function reducedSets(sets,factor){const old=Math.max(1,Math.round(Number(sets)||1));if(!(factor<1))return old;let next=Math.round(old*factor);if(factor<=.75&&old>=2)next=Math.min(next,old-1);return Math.max(1,Math.min(old,next))}
function priorPerformance(u,ex){
 // A shared movement pattern does not make loads interchangeable (per-hand dumbbells,
 // barbell totals, cables and landmines all use different resistance conventions).
 const name=String(ex.name||'').trim().toLowerCase();
 const sets=historySetsFor(u,d=>String(d.name||'').trim().toLowerCase()===name);
 const relevant=setPrescriptionRanges(ex)?sets.filter(s=>s._setIndex===0):sets;
 const e1s=relevant.slice(0,18).map(e1rmFromSet).filter(Boolean);return {sets:relevant,e1s,source:'exact'};
}
function currentSessionCompleted(u,exIndex){const arr=[];for(const [k,s] of Object.entries(u.today||{})){const [exerciseIndex,setIndex]=k.split('-').map(Number);if(exerciseIndex===exIndex&&s.done)arr.push({...s,_setIndex:setIndex})}return arr.sort((a,b)=>a._setIndex-b._setIndex)}
function applyTrainerMemory(u,ex,base){const memory=u.trainerMemory||{},age=Date.now()-Number(memory.reviewedAt||0),verified=(memory.verifiedForWorkoutKey===(u.program?.currentWorkoutKey||'lower_strength')&&age<=1000*60*60*24*21?(memory.verifiedPlan||[]).find(x=>x.name===ex.name&&x.base===ex.base):null);if(verified&&base.load){const proposed=roundLoad(Number(verified.verifiedLoad),ex,u),within=proposed>0&&Math.abs(proposed-base.load)<=base.load*.051,load=within?proposed:base.load,target=Math.max(repRange(ex)[0],Math.min(repRange(ex)[1],Number(verified.verifiedReps)||base.target));return {...base,load,target,text:`${prescribedLoadText(ex,load,u)} × about ${target}`,confidence:'AI Trainer verified',detail:memory.summary||'Groq checked this number against your recent training history.'}}const saved=memory.adjustments?.[ex.base],adjustmentAge=Date.now()-Number(saved?.updatedAt||0),factor=Number(saved?.factor);if(!base.load||!Number.isFinite(factor)||factor<.97||factor>1.03||adjustmentAge>1000*60*60*24*21)return base;const proposed=roundLoad(base.load*factor,ex,u),load=proposed>0&&Math.abs(proposed-base.load)<=base.load*.031?proposed:base.load;return {...base,load,text:`${prescribedLoadText(ex,load,u)} × about ${base.target}`,confidence:saved.verified?'AI Trainer verified':'Trainer adjusted',detail:saved.reason||'Adjusted from your recent performance and recovery trend.'}}
function prescribedLoadText(ex,load,u){return (typeof window!=='undefined'&&window.IronSixLoadAccounting?.loadText(ex,load,u))||load+' lb'}
function baselineLoadObject(u,ex){const prior=priorPerformance(u,ex),target=repTarget(ex),targetRir=u.trainingLevel==='advanced'?1.5:2;let result;if(prior.e1s.length){const e1=median(prior.e1s.slice(0,6)),load=roundLoad(e1/(1+(target+targetRir)/30),ex,u);result={load,target,text:`${prescribedLoadText(ex,load,u)} × about ${target}`,confidence:'Performance-based',detail:`Based on ${prior.source==='exact'?'this exercise':'the same movement pattern'} from prior sessions.`}}else if(ex.name==='Barbell Bench Press'){const ref=u.strengthRefs?.bench,shadow=ref?.equipment==='dumbbell'&&String(u.benchBest||'').trim()===`${Number(ref.weight)*2} lb × ${ref.reps} reps`;const b=shadow?null:benchReferenceE1RM(u);if(b){const load=roundLoad(b/(1+(target+2)/30),ex,u);result={load,target,text:`${prescribedLoadText(ex,load,u)} × about ${target}`,confidence:'Benchmark-based',detail:'Seeded from the saved bench reference.'}}}if(!result){const seed=demographicSeed(u,ex);result=seed?{load:seed,target,text:`Start around ${prescribedLoadText(ex,seed,u)} × ${target}`,confidence:'Conservative starting estimate',detail:'Uses body weight, age and training level only as a first-session estimate; your logged performance replaces it as soon as data exists.'}:{load:null,target,text:`Target ${target} controlled reps`,confidence:'Rep-based',detail:'Choose resistance that leaves about 2 reps in reserve.'}}return applyTrainerMemory(u,ex,result)}
function workoutDifficultyLevel(u,ex){return ex?._difficulty||(typeof window!=='undefined'?window.IronSixDifficulty?.effectiveFor(u):null)||'balanced'}
function calibratedSuggestion(u,ex,exIndex,base){const light=workoutDifficultyLevel(u,ex)==='light',factor=Math.max(.94,Math.min(light?1:1.06,Number(u.sessionCalibration?.factor)||1));if(base.stop||base.holdLoad&&factor>1||currentSessionCompleted(u,exIndex).length||!base.load||Math.abs(factor-1)<.005)return base;const proposed=roundLoad(base.load*factor,ex,u),load=proposed>0&&Math.abs(proposed-base.load)<=base.load*.061?proposed:base.load,source=u.sessionCalibration?.source||'Live performance';return {...base,load,text:`${prescribedLoadText(ex,load,u)} × about ${base.target}`,confidence:source,detail:u.sessionCalibration?.summary||'The remaining workout was recalibrated from today’s completed sets.'}}
function suggestedLoadObject(u,ex,exIndex){
 const today=currentSessionCompleted(u,exIndex).map(e1rmFromSet).filter(Boolean);const prior=priorPerformance(u,ex);const e1s=[...today,...prior.e1s].filter(Boolean);
 const target=repTarget(ex),targetRir=u.trainingLevel==='advanced'?1.5:2;
 if(today.length){const recent=e1s.slice(0,6),e1=median(recent),load=roundLoad(e1/(1+(target+targetRir)/30),ex,u);return {load,target,text:`${prescribedLoadText(ex,load,u)} × about ${target}`,confidence:'Updated from today',detail:'Adjusted from the weight, reps and RIR you entered in this workout.'}}
 return calibratedSuggestion(u,ex,exIndex,baselineLoadObject(u,ex));
}
function recalculateSessionCalibration(u,workout){const ratios=[];(workout||[]).forEach((ex,ei)=>{const base=baselineLoadObject(u,ex);if(!base.load)return;const targetRir=(workoutDifficultyLevel(u,ex)==='light'?4:typeof goalTargetRir==='function'?goalTargetRir(u):u.trainingLevel==='advanced'?1.5:2)+Math.max(0,Number(ex._extraRir)||0),expected=base.load*(1+(base.target+targetRir)/30);currentSessionCompleted(u,ei).forEach(set=>{if(set.feedback==='pain')return;const actual=e1rmFromSet({...set,_prescription:ex._repPrescription||ex.prescription});if(actual&&expected)ratios.push(actual/expected)})});if(!ratios.length){u.sessionCalibration=null;return null}const ratio=median(ratios),light=workoutDifficultyLevel(u)==='light',factor=Math.max(.94,Math.min(light?1:1.06,1+(ratio-1)*.35)),pct=Math.round((factor-1)*100);u.sessionCalibration={factor,source:'Live session',summary:pct===0?'Today’s completed sets support the planned loads.':`Today’s completed sets adjusted remaining loads ${pct>0?'+':''}${pct}%.`,updatedAt:Date.now()};return u.sessionCalibration}
function nextSetRecommendation(u,ex,exIndex){const sets=currentSessionCompleted(u,exIndex);if(!sets.length)return null;const last=sets[sets.length-1],w=parseLoad(last.weight),reps=Number(last.reps),rirText=String(last.rir??'').trim(),rir=rirText===''?null:Number(rirText),[lo,hi]=repRange(ex);if(!w||!reps)return null;let factor=1,label='Keep the same load';if(reps>=hi&&rir!==null&&rir>=2){factor=1.035;label='You beat the target — add a little weight'}else if(reps<lo||rir===0){factor=.94;label='That set was too hard — reduce the load'}else if(reps>=lo&&reps<=hi&&rir!==null&&rir>=1&&rir<=3){factor=1;label='Right on target — repeat this load'}else if(rir!==null&&rir>=4){factor=1.025;label='Too much left in reserve — add a little weight'}else if(rir===null){label=reps>hi?'Reps were high; add RIR next time for a sharper adjustment':'Repeat this load; add RIR for a sharper adjustment'}const load=roundLoad(w*factor,ex,u),target=Math.max(lo,Math.min(hi,repTarget(ex)));return {load,reps:target,label,text:`${label}: try about ${prescribedLoadText(ex,load,u)} × ${target} next set.`}}
function nextSetAdjustment(u,ex,exIndex){return nextSetRecommendation(u,ex,exIndex)?.text||null}
function workoutReadinessAdjustment(u,workout){const energy=Number(u.readiness?.energy)||4,sore=Number(u.readiness?.soreness)||1;let adjusted=energy<=2?workout.map(e=>({...e,sets:reducedSets(e.sets,.75)})):workout;if(sore>=4)adjusted=adjusted.filter(e=>e.base!=='Hip hinge'&&e.seedKey!=='hinge');return adjusted}
function workoutOverrides(u,workout){const key=u.program?.currentWorkoutKey||'lower_strength',exposure=Number(u.program?.exposures?.[key])||0,override=u.coachOverrides;if(!override||override.workoutKey!==key||Number(override.exposure)!==exposure)return workout;return workout.map((exercise,index)=>{const replacement=override.byIndex?.[index]||override.byBase?.[exercise.base];if(!replacement||(replacement._targetName&&replacement._targetName!==exercise.name)||!exerciseAvailable(u,replacement))return exercise;const alternatives=[{...exercise},...(exercise._alternatives||[])].filter((x,i,a)=>x.name!==replacement.name&&a.findIndex(y=>y.name===x.name)===i);return {...exercise,...replacement,_alternatives:alternatives}})}
function finalWorkout(u){if(u.workoutDraft?.plan?.length)return u.workoutDraft.plan.map(ex=>({...ex}));let workout=getWorkout(u);if(window.IronSixDifficulty)workout=window.IronSixDifficulty.transformWorkout(u,workout);workout=workoutReadinessAdjustment(u,workout);let memory=u.trainerMemory||{},fresh=Date.now()-Number(memory.reviewedAt||0)<=1000*60*60*24*21;if(fresh&&memory.verifiedForWorkoutKey===(u.program?.currentWorkoutKey||'lower_strength'))workout=workout.map(ex=>{const checked=(memory.verifiedPlan||[]).find(x=>x.name===ex.name&&x.base===ex.base),sets=Number(checked?.verifiedSets);const effort=window.IronSixDifficulty?.effectiveFor(u)||'balanced',ceiling=effort!=='balanced'&&(effort==='light'||Number(u.readiness?.energy)<=2||Number(u.readiness?.soreness)>=4)?ex.sets:10;return Number.isFinite(sets)?{...ex,sets:Math.max(1,Math.min(ceiling,Math.round(sets)))}:ex});workout=workoutOverrides(u,workout);const result=typeof budgetSessionWorkout==='function'?budgetSessionWorkout(u,workout):workout;return Number(u.readiness?.soreness)>=4?result.filter(e=>e.base!=='Hip hinge'&&e.seedKey!=='hinge'):result}
const MUSCLE_GROUPS=['chest','back','shoulders','biceps','triceps','quads','hamstrings','glutes','calves','core'];
function normalizedMuscle(muscle){const value=String(muscle||'').toLowerCase();if(value==='arms')return ['biceps','triceps'];if(value.includes('delt'))return ['shoulders'];return MUSCLE_GROUPS.includes(value)?[value]:[]}
function workoutMuscles(key){return [...new Set((WORKOUT_META[key]?.muscles||[]).flatMap(normalizedMuscle))]}
function sessionMuscles(session){if(session?.details?.length)return [...new Set(session.details.filter(e=>(e.sets||[]).some(s=>s.done===true||(s.done==null&&(parseLoad(s.weight)||Number(s.reps)>0)))).flatMap(exerciseMuscles))];return [...new Set((session?.muscles?.length?session.muscles:workoutMuscles(session?.workoutKey)).flatMap(normalizedMuscle))]}
function muscleCoverage(u,windowSize=8){const recent=(u.history||[]).slice(0,windowSize),last={};MUSCLE_GROUPS.forEach(muscle=>last[muscle]=null);recent.forEach((session,index)=>sessionMuscles(session).forEach(muscle=>{if(last[muscle]===null)last[muscle]=index}));return {windowSize,last,missing:MUSCLE_GROUPS.filter(muscle=>last[muscle]===null),oldest:[...MUSCLE_GROUPS].sort((a,b)=>(last[b]??windowSize+1)-(last[a]??windowSize+1))}}
function muscleCoverageSummary(u){const coverage=muscleCoverage(u);if(!u.history?.length)return 'Coverage tracking starts after the first completed workout.';if(!coverage.missing.length)return 'All major muscle groups were trained within the last eight sessions.';return `Due soon: ${coverage.missing.slice(0,4).join(', ')}${coverage.missing.length>4?' and more':''}.`}
// Only explicit completion (or recovery of its finish event) advances the saved key.
function nextWorkoutKey(u){return routineForecast(u,2)[1]||routineSuccessor(u.program?.currentWorkoutKey)}
function workoutScheduleReason(u,key){return `${WORKOUT_META[key].name} follows when you finish this workout. Manual choices preserve displaced sessions; completed work can change the next focus. Rest days keep your place.`}
function adaptationStatus(u,key){if(PROGRAM_KEYS.includes(key)){const n=Number(u.program.exposures?.[key])||0;return `Benchmark block ${Math.floor(n/4)+1}: ${n%4} of 4 completed exposures. Accessories update after completion, never by date.`}const stats=exposureStats(u,key),unlocked=variantUnlocked(u,key);if(unlocked>=3)return `All three variations unlocked (${stats.successful} strong sessions).`;
 const need=unlocked===1?4:8;return `${Math.min(stats.successful,need)} of ${need} strong sessions toward ${variantName(unlocked===1?1:2)}.`}
