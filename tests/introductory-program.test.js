const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');

function engine(){
  const c={Date,Math,localStorage:{getItem:()=>null,setItem(){}},setTimeout(){}};
  c.window=c;vm.createContext(c);
  const load=file=>vm.runInContext(fs.readFileSync(file+'.js','utf8'),c,{filename:file});
  for(const file of ['core','workout-difficulty','workout-lower','workout-shoulders','workout-chest','workout-back',
    'workout-lower-hypertrophy','workout-upper','workout-dispatch','load-accounting','engine','session-planner',
    'exercise-registry','load-progression-v2','bodyweight-load-fix'])load(file);
  c.document={getElementById:()=>null,addEventListener(){}};
  load('program-intelligence-v3');load('session-adaptation-v3');c.IronSixDifficulty.installLoadAdjustment();
  return c;
}
function profile(c,daysPerWeek=2,goal='muscle',minutes=60){
  const u=c.makeUser('Demo',165);
  Object.assign(u,{workoutMinutes:minutes,trainingLevel:'beginner',trainingMode:'traditional'});
  c.applyProgramSettings(u,{daysPerWeek,goal});return u;
}
function advance(c,u,plan,i){
  const key=u.program.currentWorkoutKey;
  const details=plan.map(e=>({name:e.name,base:e.base,seedKey:e.seedKey,prescription:e.prescription,
    sets:Array.from({length:e.sets},()=>({done:true,rir:2,reps:c.repTarget(e)}))}));
  const sets=details.reduce((sum,e)=>sum+e.sets.length,0);
  const h={sessionId:'s'+i,ts:Date.now()-(16-i)*864e5,workoutKey:key,sets,plannedSets:sets,details};
  h.routineAfter=c.routineAfter(u,h);u.history.unshift(h);
  u.program.exposures[key]=(u.program.exposures[key]||0)+1;c.completeRoutine(u,h);
}
test('10-minute full-body rotations cover lower, press and pull, including both pull planes',()=>{
  const c=engine();
  for(const days of [2,3])for(const goal of ['strength','muscle','general'])for(const level of ['beginner','advanced']){
    const u=profile(c,days,goal,10),seen=new Set();
    u.trainingLevel=level;
    for(let i=0;i<days*4;i++){
      const plan=c.finalWorkout(u);assert(c.sessionSeconds(u,plan)<=600);
      for(const e of plan)seen.add(e.seedKey);
      advance(c,u,plan,i);
    }
    for(const key of ['squat','hinge','row','pullup','bench'])assert(seen.has(key),[days,goal,level,key,...seen].join(' '));
  }
});
test('beginner calendars allow practice without filling the clock with extra variants',()=>{
  const c=engine();
  for(const mode of ['traditional','circuit'])for(const minutes of [60,120]){
    const u=profile(c,6,'muscle',minutes);u.trainingMode=mode;
    let count=0;
    for(let i=0;i<6;i++){
      const plan=c.finalWorkout(u);
      assert(plan.length&&plan.every(e=>e.sets<=2&&!e._extra));
      assert(plan.every(e=>!/Good Morning|Ab Wheel|Bulgarian|Chin-Up/.test(e.name)));
      count+=plan.reduce((sum,e)=>sum+e.sets,0);
      assert(c.sessionSeconds(u,plan)<=minutes*60);
      advance(c,u,plan,i);
    }
    assert(count>0&&count<=36);
  }
});
test('recent completion without difficulty permits more practice, while hard or missed work delays it',()=>{
  const c=engine(),u=profile(c);
  for(let i=0;i<6;i++)advance(c,u,c.finalWorkout(u),i);
  assert.equal(c.introductoryBudget(u).main,3);
  u.history[1].details[0].sets[0].feedback='hard';assert.equal(c.introductoryBudget(u).main,2);
  u.history[1].details[0].sets[0].feedback='right';u.history[1].plannedSets=50;
  assert.equal(c.introductoryBudget(u).main,2);
});
test('under-18 strength settings retain controlled ranges and supervision even at advanced level',()=>{
  const c=engine(),u=profile(c,3,'strength',120);u.age=16;u.trainingLevel='advanced';
  for(let i=0;i<3;i++){
    const plan=c.finalWorkout(u);assert(plan.reduce((n,e)=>n+e.sets,0)<=8);
    for(const e of plan){
      assert(e.sets<=2&&e._extraRir>=2);assert.match(e._adaptReason,/supervision/);
      if(c.equipmentClass(e)==='free')assert(c.repRange(e)[0]>=8,e.name+' '+e.prescription);
    }
    advance(c,u,plan,i);
  }
});
test('bodyweight openings use the most recent completed comparable evidence, including difficulty and pain',()=>{
  const c=engine(),u=profile(c);
  const ex={name:'Chin-Up',requires:['pullup'],prescription:'2 × 5–10'};
  const session=(days,reps,feedback,done=true)=>({ts:Date.now()-days*864e5,details:[{...ex,sets:[{done,reps,feedback}]}]});
  u.history=[session(14,9,'easy'),session(-1,8,'easy'),session(1,10,'easy',false),session(7,1,'hard')];
  assert.equal(c.baselineLoadObject(u,ex).target,1);
  assert.match(c.suggestedLoadObject(u,ex,0).detail,/easier variation/);
  u.today={'0-0':{done:true,reps:2,feedback:'pain'},'0-1':{done:true,reps:5,rir:2}};
  for(const rec of [c.nextSetRecommendation(u,ex,0),c.suggestedLoadObject(u,ex,0)]){
    assert(rec.stop);assert.equal(rec.reps,null);assert.equal(rec.target,null);
  }
  u.today={'0-0':{done:true,reps:8,rir:2}};
  assert.equal(c.nextSetRecommendation(u,{...ex,_extraRir:2},0).reps,6);
});
test('a short or difficult hold never rounds upward to the template minimum',()=>{
  const c=engine(),u=profile(c);
  const ex={name:'Plank',requires:[],prescription:'2 × 30–60 sec'};
  u.today={'0-0':{done:true,reps:12,feedback:'hard'}};
  const rec=c.nextSetRecommendation(u,ex,0);assert.equal(rec.unit,'sec');assert(rec.reps>0&&rec.reps<12);
  u.today={};u.history=[{ts:Date.now()-864e5,details:[{...ex,sets:[{done:true,seconds:12}]}]}];
  assert(c.suggestedLoadObject(u,ex,0).target<=12);
  assert.equal(c.suggestedLoadObject(u,{...ex,prescription:'3 × 8–15'},0).target,8);
});

test('next-set recommendations respect inventory, effort and pain across 92,610 dumbbell scenarios',()=>{
  const c=engine(),curl={name:'Dumbbell Curl',base:'Elbow flexion',seedKey:'curl',requires:['dumbbells'],sets:3,prescription:'3 × 8–12'};
  const inventories=[[5,10,15,20,25,30],[10,30],[5,7.5,10,12.5,15],[15]];
  let checked=0;
  for(const trainingLevel of ['beginner','intermediate','advanced'])
  for(const goal of ['strength','muscle','general'])
  for(const workoutDifficulty of ['light','balanced','heavy'])
  for(const dumbbellWeights of inventories){
    const u=Object.assign(profile(c,3,goal),{trainingLevel,workoutDifficulty,
      capacities:{dumbbellWeights,dumbbellMax:dumbbellWeights.at(-1)}});
    for(const weight of dumbbellWeights)
    for(const reps of [3,7,8,10,12,14,16])
    for(const rir of ['',0,1,2,3,4,5])
    for(const feedback of ['pain','hard','right','easy','']){
      u.today={'0-0':{weight:String(weight),reps:String(reps),rir:String(rir),feedback,done:true}};
      const rec=c.nextSetRecommendation(u,curl,0);
      checked++;
      if(feedback==='pain'){
        assert(rec.stop && rec.load==null && rec.reps==null);
        continue;
      }
      assert(dumbbellWeights.includes(rec.load));
      assert(rec.load<=weight*1.15);
      if(rir==='')assert(rec.load<=weight);
      if(feedback==='hard')assert(rec.load<weight || (rec.load===weight && rec.reps<=reps));
    }
  }
  assert.equal(checked,92610);
});
