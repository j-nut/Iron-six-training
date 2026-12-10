const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const accounting=require('../load-accounting.js');
const movement=require('../pose-movement-detectors.js');
const set=(weight,reps,done=true)=>({weight:String(weight),reps:String(reps),rir:'2',done});
test('external volume uses the number of implements and sides independently',()=>{
  for(const [name,prescription,weight,reps,volume] of [
    ['Barbell Bench Press','3 × 8–12',100,10,1000],
    ['Dumbbell Bench Press','3 × 8–12',50,10,1000],
    ['Dumbbell Hammer Curl','3 × 8–12',20,10,400],
    ['Goblet Squat','3 × 8–12',50,10,500],
    ['Dumbbell Pullover','3 × 8–12',40,10,400],
    ['Dumbbell Hip Thrust','3 × 8–12',40,10,400],
    ['One-Arm Dumbbell Row','3 × 8–12 each side',40,10,800],
    ['Dumbbell Bulgarian Split Squat','3 × 10 each leg',30,10,1200],
    ['Half-Kneeling Landmine Press','3 × 8–12 each arm',30,10,600],
    ['Landmine T-Bar Row','3 × 8–12',90,10,900],
    ['Push-Up','3 × 8–12',0,10,0],
    ['Weighted Vest Plank','3 × 30–60 sec',20,30,0],
  ]){
    const e={name,prescription};
    assert.equal(accounting.volume(e,set(weight,reps)),volume,name);
    assert.equal(accounting.volume(e,set(weight,reps,false)),0,name+' skipped');
  }
  assert.equal(accounting.numeric('.5'),.5);
  assert.equal(accounting.numeric('22.5 lb each'),22.5);
  assert.equal(accounting.numeric('-5'),null);
  assert.equal(accounting.numeric('100 kg'),null);
});
test('a circuit work timer is not a timed hold or a fabricated rep count',()=>{
  assert.equal(accounting.timed({prescription:'40s controlled work · 3 rounds'}),false);
  assert.equal(accounting.volume({name:'Dumbbell Curl',prescription:'40s controlled work · 3 rounds'},set(25,12)),600);
  const hold={name:'Weighted Vest Plank',prescription:'40s controlled work · 3 rounds',_repPrescription:'3 × 30–60 sec'};
  assert.equal(accounting.timed(hold),true);
  assert.equal(accounting.volume(hold,set(25,40)),0);
});
test('all three analytics consumers agree on total volume without mutating historical inputs',()=>{
  const dom=new JSDOM('<h2 id="historyTitle"></h2><div id="historyList"></div>',{url:'https://iron-six.test',runScripts:'outside-only'});
  const w=dom.window,c=dom.getInternalVMContext(),now=Date.now();
  const user={id:'test',name:'Test',history:[{ts:now-1000,details:[
    {name:'Dumbbell Bench Press',sets:[set(50,10)]},
    {name:'One-Arm Dumbbell Row',sets:[set(40,10)]},
    {name:'Goblet Squat',sets:[set(50,10),set(100,10,false)]},
    {name:'Weighted Vest Plank',prescription:'3 × 20–40 sec',sets:[set(20,30)]}
  ]}]};
  const before=JSON.stringify(user);
  w.activeUser=()=>user;w.renderHistory=()=>{};w.setTimeout=()=>0;
  for(const file of ['load-accounting.js','history-explorer.js','adaptive-insights.js','trainer-intelligence-v2.js','progress-analytics-v2.js'])vm.runInContext(fs.readFileSync(file,'utf8'),c);
  try{
    assert.equal(w.IronSixHistory.summarize(user.history).volume,2300);
    assert.equal(w.IronSixInsights.analyze(user,now).volume7,2300);
    assert.equal(w.IronSixTrainerV2.trainingState(user,now).recent14.volume,2300);
    assert.equal(w.IronSixInsights.flattenHistory(user).find(r=>r.exercise==='Weighted Vest Plank').e1rm,0);
    assert.equal(w.IronSixHistory.highlights(user,now).reps,40);
    assert.equal(JSON.stringify(user),before);
  }finally{w.close()}
});
test('camera never advertises rep counting on a hold or combined movement',()=>{
  assert.equal(movement.ruleFor({name:'Bodyweight Curl Isometric'}),null);
  assert.equal(movement.ruleFor({name:'Dumbbell Curl + Band Pressdown'}),null);
  assert.ok(movement.ruleFor({name:'Dumbbell Hammer Curl'}));
});
test('load parser and backoff rounding preserve fractional inputs and never round a backoff upward',()=>{
  const c={window:{}};vm.createContext(c);
  for(const file of ['load-accounting.js','engine.js'])vm.runInContext(fs.readFileSync(file,'utf8'),c);
  assert.equal(c.parseLoad('.5'),.5);
  assert.equal(c.parseLoad('22.5 lb each'),22.5);
  assert.equal(c.parseLoad('-10'),null);
  assert.equal(c.roundLoad(93,{name:'Barbell Bench Press'},{capacities:{barbellMax:300}},'down'),90);
});
test('a same-length edit to historical max load invalidates the equipment inference cache',()=>{
  const c={window:{}};vm.createContext(c);vm.runInContext(fs.readFileSync('engine.js','utf8'),c);
  const u={history:[{ts:1,details:[{name:'Dumbbell Bench Press',sets:[set(40,10)]}]}],today:{},capacities:{dumbbellMax:30}};
  assert.equal(c.roundLoad(100,{name:'Dumbbell Bench Press'},u),40);
  u.history[0].details[0].sets[0].weight='60';
  assert.equal(c.roundLoad(100,{name:'Dumbbell Bench Press'},u),60);
});
test('a dumbbell benchmark does not masquerade as a barbell strength reference',()=>{
  const c={window:{}};vm.createContext(c);vm.runInContext(fs.readFileSync('engine.js','utf8'),c);
  const u={weight:180,trainingLevel:'intermediate',strengthRefs:{bench:{weight:50,reps:8,equipment:'dumbbell'}},benchBest:'100 lb × 8 reps',history:[],capacities:{barbellMax:300}};
  assert.notEqual(c.baselineLoadObject(u,{name:'Barbell Bench Press',requires:['barbell'],seedKey:'bench',prescription:'3 × 8–12'}).confidence,'Benchmark-based');
});
test('circuit clock cannot restart a running interval or advance beyond completion',()=>{
  const c={window:{}};vm.createContext(c);vm.runInContext(fs.readFileSync('session-planner.js','utf8'),c);
  const clock=c.circuitClock([{seconds:30}]);
  clock.start(1000);clock.start(2000);
  assert.equal(clock.state.deadline,31000);
  clock.tick(31000);clock.advance(32000);
  assert.equal(clock.state.index,1);
  assert.equal(clock.state.running,false);
});

test('barbell and landmine display plates only, log full nominal resistance exactly once',()=>{
  const user={capacities:{barbellWeight:45,barbellMax:300}};
  const bench={name:'Barbell Bench Press'},landmine={name:'Meadows Row',requires:['barbell','landmine']};
  assert.equal(accounting.displayWeight(bench,135,user),'90');
  assert.equal(accounting.loadText(bench,135,user),'90 lb plates (45 lb/side)');
  assert.equal(accounting.loggedWeight(bench,'90',user),'135');
  assert.equal(accounting.loggedWeight(bench,'0',user),'45');
  assert.equal(accounting.displayWeight(landmine,72.5,user),'50');
  assert.equal(accounting.loggedWeight(landmine,'50',user),'72.5');
  assert.equal(accounting.loggedWeight(landmine,'0',user),'22.5');
  assert.equal(accounting.loggedWeight(landmine,'',user),'');
  assert.equal(accounting.loggedWeight(bench,'-5',user),'-5');
  assert.equal(accounting.loggedWeight({name:'Dumbbell Bench Press'},'50',user),'50');
  assert.equal(accounting.volume(bench,set(135,10)),1350);
  assert.equal(accounting.volume(landmine,set(72.5,10)),1450);
  assert.equal(accounting.displayWeight(bench,135,{capacities:{barbellWeight:35}},{barContribution:45}),'90','changing bar setting does not change recorded plates');
  assert.equal(accounting.loggedWeight(bench,'90',{capacities:{barbellWeight:35}},{barContribution:45}),'135');
});
test('barbell and landmine recommendations use available plates and never go below the bare bar',()=>{
  const c={window:{}};vm.createContext(c);
  for(const file of ['load-accounting.js','engine.js','load-progression-v2.js'])vm.runInContext(fs.readFileSync(file,'utf8'),c);
  const u={capacities:{barbellWeight:45,barbellMax:135,barbellStep:5},today:{},history:[],weight:180};
  const bb={name:'High-Bar Back Squat',requires:['barbell'],prescription:'3 × 8–12',seedKey:'squat'},lm={name:'Meadows Row',requires:['barbell','landmine'],prescription:'3 × 8–12 each side',seedKey:'row'};
  assert.equal(c.roundLoad(10,bb,u),45);
  assert.equal(c.roundLoad(10,lm,u),22.5);
  assert.equal(c.roundLoad(93,bb,u,'down'),90);
  assert.equal(c.roundLoad(74,lm,u,'down'),72.5);
  assert.equal(c.roundLoad(500,bb,u),135);
  assert.equal(c.roundLoad(500,lm,u),112.5);
  assert.equal(c.loadIncrement(lm,u),2.5);
  u.capacities.barbellWeight=35;
  assert.equal(c.roundLoad(10,bb,u),35);
  assert.equal(c.roundLoad(10,lm,u),17.5);
  assert.match(c.baselineLoadObject(u,bb).text,/lb plates/);
  assert.match(c.baselineLoadObject(u,lm).text,/lb plates/);
});
