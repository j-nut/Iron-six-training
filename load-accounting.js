/* One convention for prescriptions, logging and analytics. Never rewrite historical entered loads:
   dumbbells are logged per implement; unilateral reps are per side; barbell loads are totals. */
(function(root){
  const nameOf=ex=>String(ex?.name||'');
  function unilateral(ex){
    return typeof ex?._unilateral==='boolean'?ex._unilateral:
      /each\s+(?:arm|leg|side)|per\s+(?:arm|leg|side)|(?:one|single)[ -](?:arm|leg)|split squat|lunge|step[- ]?up|meadows row|pallof press|landmine rotation|half-kneeling landmine press/i.test(nameOf(ex)+' '+String(ex?.prescription||''));
  }
  function timed(ex,set){
    const prescription=String(ex?._repPrescription||ex?.prescription||'');
    if(/controlled work|rounds/i.test(prescription))return Number(set?.seconds)>0||Number(set?.duration)>0;
    return Number(set?.seconds)>0||Number(set?.duration)>0||
      /^(?:\d+\s*[×x]\s*)?\d+(?:\s*[–-]\s*\d+)?\s*s(?:ec(?:ond)?s?)?\b/i.test(String(ex?._repPrescription||ex?.prescription||'').trim());
  }
  function implementsPerRep(ex){
    const explicit=Number(ex?.implementsPerRep);
    if(explicit===1||explicit===2)return explicit;
    const name=nameOf(ex),gear=ex?.requires||ex?.equipment||[];
    if(/\+|superset/i.test(name))return 1; // a single legacy field cannot resolve two different movements
    if(!gear.includes('dumbbells')&&!/\bdumbbells?\b|goblet squat|weighted standing calf raise/i.test(name))return 1;
    // These movements hold one dumbbell with both hands or use one at a time.
    if(/goblet|hip thrust|pullover|(?:one|single)[ -]arm|single dumbbell/i.test(name))return 1;
    return 2;
  }
  const numeric=value=>{const t=String(value??'').trim();const n=Number.parseFloat(t);return Number.isFinite(n)&&/^(?:\d+(?:\.\d*)?|\.\d+)(?:\s*lbs?(?:\s+(?:each|per hand|total))?)?$/i.test(t)?n:null};
  function volume(ex,set){
    if(!set||set.done===false||timed(ex,set))return 0;
    const w=numeric(set.weight),r=numeric(set.reps);
    return w>0&&r>0&&Number.isInteger(r)?w*r*implementsPerRep(ex)*(unilateral(ex)?2:1):0;
  }
  // Internally preserve total resistance for progression and historical records.
  // A landmine is a lever: half the bar mass is a nominal empty-bar contribution
  // at the loaded end, not an exact force measurement at every angle.
  function barKind(ex){
    const name=nameOf(ex),gear=ex?.requires||ex?.equipment||[];
    if(gear.includes('landmine')||/landmine|meadows row/i.test(name))return 'landmine';
    if(gear.includes('barbell')||/barbell|pendlay|high-bar back squat|close-grip bench press/i.test(name))return 'barbell';
    return null;
  }
  const barWeight=user=>{const n=Number(user?.capacities?.barbellWeight);return n>=10&&n<=100?n:45};
  function emptyWeight(ex,user){const kind=barKind(ex);return kind==='barbell'?barWeight(user):kind==='landmine'?barWeight(user)/2:0}
  const tidy=n=>Number(n.toFixed(4));
  function displayWeight(ex,weight,user,set){
    if(weight==null||String(weight).trim()==='')return '';
    const n=numeric(weight);
    if(!barKind(ex)||n===null)return String(weight);
    const recorded=numeric(set?.barContribution);
    return String(tidy(Math.max(0,n-(recorded??emptyWeight(ex,user)))));
  }
  function loggedWeight(ex,weight,user,set){
    if(weight==null||String(weight).trim()==='')return '';
    const n=numeric(weight);
    if(!barKind(ex)||n===null)return String(weight);
    return String(tidy(n+(numeric(set?.barContribution)??emptyWeight(ex,user))));
  }
  function loadText(ex,weight,user){
    if(weight==null)return '';
    const shown=displayWeight(ex,weight,user),kind=barKind(ex);
    if(kind==='barbell')return shown+' lb plates ('+tidy(Number(shown)/2)+' lb/side)';
    if(kind==='landmine')return shown+' lb plates';
    return shown+(implementsPerRep(ex)===2?' lb each':' lb');
  }
  function label(ex){
    const name=nameOf(ex),gear=ex?.requires||ex?.equipment||[];
    if(implementsPerRep(ex)===2)return 'lb each';
    if(barKind(ex)==='barbell')return 'Plate lb total';
    if(barKind(ex)==='landmine')return 'Plate lb';
    return 'lb';
  }
  const api={unilateral,timed,implementsPerRep,volume,label,numeric,barKind,barWeight,emptyWeight,displayWeight,loggedWeight,loadText};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(root)root.IronSixLoadAccounting=api;
})(typeof window!=='undefined'?window:null);
