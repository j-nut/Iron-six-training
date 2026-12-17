/* Read-only history explorer. Keep recorded strings intact; never rewrite journal data. */
(() => {
  if (window.IronSixHistory) return;
  const DAY = 864e5;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number = value => value == null || String(value).trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value);
  const weight = value => window.IronSixLoadAccounting ? window.IronSixLoadAccounting.numeric(value) : number(value);
  const bodyweight = s => /^(?:bw|bodyweight)$/i.test(String(s?.weight||'').trim());
  const completed = s => s && s.done !== false && (s.done === true || Number(s.reps) > 0 || Number(s.seconds) > 0 || Number(s.duration) > 0);
  const sets = e => (Array.isArray(e?.sets) ? e.sets : []).filter(completed);
  const details = h => (Array.isArray(h?.details) ? h.details : []).filter(e => sets(e).length);
  const timed = e => window.IronSixLoadAccounting?.timed(e) ?? /^(?:\d+\s*[×x]\s*)?\d+(?:\s*[–-]\s*\d+)?\s*s(?:ec(?:ond)?s?)?\b/i.test(String(e?.prescription||'').trim());
  const repSets = e => timed(e) ? [] : sets(e).filter(s=>!(number(s.seconds ?? s.duration)>0));
  const stamp = h => Number.isFinite(Number(h?.ts)) && Number(h.ts) > 0 && Number(h.ts) <= 8.64e15 ? Number(h.ts) : 0;
  const date = h => stamp(h) ? new Date(stamp(h)).toLocaleString(undefined, {year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : String(h.date || 'Date unavailable');
  const volume = e => repSets(e).reduce((total, s) => {
    const w = weight(s.weight), r = number(s.reps);
    return total + (window.IronSixLoadAccounting?.volume(e,s) ?? (w > 0 && r > 0 ? w * r : 0));
  }, 0);
  const count = h => Array.isArray(h.details) && h.details.length ? details(h).reduce((sum,e)=>sum+sets(e).length,0) : Math.max(0, number(h.sets) || 0);
  function sessions(user) {
    return (Array.isArray(user?.history) ? user.history : []).filter(Boolean).slice().sort((a,b)=>stamp(b)-stamp(a));
  }
  function filter(user, options = {}, now = Date.now()) {
    const q = String(options.query || '').trim().toLowerCase();
    return sessions(user).filter(h => {
      if (options.days && (!stamp(h) || stamp(h)>now || stamp(h)<now-Number(options.days)*DAY)) return false;
      if (options.mode && (h.trainingMode || 'traditional') !== options.mode) return false;
      if (options.exercise && !details(h).some(e => e.name === options.exercise)) return false;
      return !q || [h.name, h.date, ...(h.muscles || []), ...details(h).map(e => e.name)].join(' ').toLowerCase().includes(q);
    });
  }
  function summarize(list) {
    return {sessions:list.length,sets:list.reduce((n,h)=>n+count(h),0),volume:Math.round(list.reduce((n,h)=>n+details(h).reduce((v,e)=>v+volume(e),0),0))};
  }
  function highlights(user, now = Date.now()) {
    // Unknown dates remain in lifetime totals, but never earn a recent record or streak.
    const all=sessions(user).filter(h=>!stamp(h)||stamp(h)<=now),dated=all.filter(stamp);
    const records=[],baseline=new Map();
    for(const h of dated.slice().sort((a,b)=>stamp(a)-stamp(b))) {
      const grouped=new Map();
      for(const e of details(h)) {
        const key=String(e.name||'').trim().toLowerCase();
        if(!key)continue;
        // Only explicit bodyweight entries establish a bodyweight baseline. An
        // unknown load, a timed hold and a loaded variant are different records.
        const group=grouped.get(key)||{name:e.name,sets:[],body:[],holds:[]};
        for(const s of displaySets(e)){
          if(bodyweight(s)&&number(s.seconds)>0)group.holds.push(s);
          else if(number(s.reps)>0&&Number.isInteger(number(s.reps))){
            if(bodyweight(s))group.body.push(s);
            else if(weight(s.weight)!=null&&weight(s.weight)>=0)group.sets.push(s);
          }
        }
        grouped.set(key,group);
      }
      for(const [key,e] of grouped) {
        const prior=baseline.get(key),heaviest=bestSet(e.sets);
        const next=prior||{weight:null,reps:new Map(),body:0,hold:0};
        const body=bestSet(e.body),hold=bestSet(e.holds);
        // One record per exercise per workout. Compare to earlier workouts, never another
        // set in the same workout. More reps only count at a previously logged load.
        const loadPR=heaviest&&prior?.weight!=null&&weight(heaviest.weight)>prior.weight;
        const repSet=prior&&bestSet(e.sets.filter(s=>prior.reps.has(weight(s.weight))&&number(s.reps)>prior.reps.get(weight(s.weight))));
        if(loadPR||repSet)records.push({name:e.name,ts:stamp(h),type:loadPR?'Heaviest load':'More reps at this weight',set:loadPR?heaviest:repSet});
        else if(body&&next.body&&number(body.reps)>next.body)records.push({name:e.name,ts:stamp(h),type:'Most bodyweight reps',set:body});
        else if(hold&&next.hold&&number(hold.seconds)>next.hold)records.push({name:e.name,ts:stamp(h),type:'Longest bodyweight hold',set:hold});
        if(body)next.body=Math.max(next.body,number(body.reps));
        if(hold)next.hold=Math.max(next.hold,number(hold.seconds));
        for(const s of e.sets){const w=weight(s.weight);next.weight=Math.max(next.weight,w);next.reps.set(w,Math.max(next.reps.get(w)||0,number(s.reps)));}
        baseline.set(key,next);
      }
    }
    const firstDay=new Date(now);firstDay.setHours(0,0,0,0);firstDay.setDate(firstDay.getDate()-6);
    const weekStart=ts=>{const d=new Date(ts);d.setHours(0,0,0,0);d.setDate(d.getDate()-(d.getDay()+6)%7);return d.getTime()};
    const weekKeys=new Set(dated.map(h=>weekStart(stamp(h))));
    let cursor=new Date(weekStart(now)),streak=0;
    if(!weekKeys.has(cursor.getTime()))cursor.setDate(cursor.getDate()-7);
    while(weekKeys.has(cursor.getTime())){streak++;cursor.setDate(cursor.getDate()-7);}
    const timed=all.filter(h=>number(h.elapsedMinutes)>0),last30=records.filter(r=>r.ts>=now-30*DAY).reverse();
    return {...summarize(all),reps:all.reduce((sum,h)=>sum+details(h).reduce((n,e)=>n+repSets(e).reduce((r,s)=>r+Math.max(0,number(s.reps)||0)*(window.IronSixLoadAccounting?.unilateral(e)?2:1),0),0),0),
      sessions7:dated.filter(h=>stamp(h)>=firstDay.getTime()).length,weeklyStreak:streak,
      elapsedMinutes:Math.round(timed.reduce((sum,h)=>sum+number(h.elapsedMinutes),0)),timedSessions:timed.length,
      records:last30,datedSessions:dated.length};
  }
  function activityWeek(user){
    const now=Date.now(),days=[],totals=new Map();
    const dayKey=t=>new Date(t).toDateString();
    for(const session of sessions(user)){
      const time=stamp(session);
      if(time>0&&time<=now)totals.set(dayKey(time),(totals.get(dayKey(time))||0)+1);
    }
    for(let i=6;i>=0;i--){
      const d=new Date(now);d.setDate(d.getDate()-i);
      const count=totals.get(dayKey(d))||0;
      days.push(`<li class="${count?'trained':''}" aria-label="${esc(d.toLocaleDateString())}, ${count} workouts"><span>${esc(d.toLocaleDateString(undefined,{weekday:'short'}))}</span><b>${count?'✓':d.getDate()}</b></li>`);
    }
    return '<ol class="ix-week" aria-label="Last seven calendar days">'+days.join('')+'</ol>';
  }
  function renderHighlights(user) {
    const host=document.getElementById('historyList'),hero=document.querySelector('#history > .hero');
    let node=document.getElementById('historyHighlights');
    if(!node){node=document.createElement('section');node.id='historyHighlights';node.setAttribute('aria-label','Your training accomplishments');if(hero)hero.append(node);else host.before(node);}
    const h=highlights(user),fmt=n=>n.toLocaleString();
    if(!h.sessions){node.innerHTML='<p class="history-welcome">Your first workout starts the story. Finish a session to see your progress here.</p>';return;}
    const moreOpen=node.querySelector('.history-lifetime')?.open;
    node.innerHTML=activityWeek(user)+'<div class="history-highlight-grid">'+[
      [fmt(h.sessions),'Workouts completed'],[fmt(h.sets),'Sets completed'],[fmt(h.records.length),'Records · last 30 days'],[fmt(h.sessions7),'Workouts · last 7 days']
    ].map(([value,label])=>'<div><strong>'+value+'</strong><span>'+label+'</span></div>').join('')+'</div>'+
      '<p class="history-consistency">'+(h.weeklyStreak?h.weeklyStreak+' '+(h.weeklyStreak===1?'week':'weeks')+' of showing up. At least one workout each week.':'Every session counts. Pick up where you left off.')+'</p>'+
      (h.records.length?'<div class="history-record"><span>Latest record</span><strong>'+esc(h.records[0].name)+'</strong><p>'+esc(setLabel(h.records[0].set))+' · '+esc(h.records[0].type)+'</p></div>':'')+
      '<details class="history-lifetime" '+(moreOpen?'open':'')+'><summary>More of your progress</summary><p>'+fmt(h.reps)+' reps completed · '+fmt(h.volume)+' logged lb-reps</p><p>'+(h.timedSessions?fmt(h.elapsedMinutes)+' min of logged session time across '+h.timedSessions+' of '+h.sessions+' workouts.':'No session time recorded yet.')+'</p>'+
      (h.records.length>1?'<ul>'+h.records.slice(1,6).map(r=>'<li>'+esc(r.name)+': '+esc(setLabel(r.set))+' · '+esc(r.type)+'</li>').join('')+'</ul>':'')+
      '<p class="history-compare">Records track heavier loads, more reps at the same load and longer bodyweight holds. Your first entry sets the baseline. Time uses saved elapsed minutes, which include a warm-up allowance; planned minutes are excluded. Volume counts both dumbbells and both prescribed sides when applicable, using the weight of each implement as entered. Bodyweight is not estimated. Weekly streaks allow rest days and stay active through the following week.</p></details>';
  }
  // Older hold records put seconds in the shared reps input. Normalize a
  // display copy only, keeping stored history and active editors unchanged.
  function displaySets(e) {
    return sets(e).map(s => {
      const setIndex = Number.isInteger(s.setIndex) ? s.setIndex : e.sets.indexOf(s);
      const each=window.IronSixLoadAccounting?.implementsPerRep(e)===2;
      const hold = timed(e) || number(s.seconds ?? s.duration) > 0;
      return hold ? {...s,setIndex,reps:'',seconds:s.seconds ?? s.duration ?? s.reps ?? ''} : {...s,setIndex,each};
    });
  }
  function exerciseSessions(user, name) {
    return sessions(user).flatMap(h => {
      const exercises = details(h).filter(e => e.name === name);
      return exercises.length ? [{session:h,sets:exercises.flatMap(displaySets),volume:exercises.reduce((n,e)=>n+volume(e),0)}] : [];
    });
  }
  function bestSet(items) {
    // Return one actual set, never the heaviest load and highest reps from different sets.
    return items.filter(s => weight(s.weight) != null && number(s.reps) > 0)
      .slice().sort((a,b)=>weight(b.weight)-weight(a.weight)||number(b.reps)-number(a.reps))[0]
      || items.filter(s=>bodyweight(s)&&number(s.reps)>0).sort((a,b)=>number(b.reps)-number(a.reps))[0]
      || items.filter(s=>number(s.seconds)>0).sort((a,b)=>number(b.seconds)-number(a.seconds))[0] || null;
  }
  function setLabel(s) {
    if (!s) return 'No comparable load and reps';
    if (number(s.seconds)>0) return String(s.seconds)+' sec hold';
    return (bodyweight(s)?'Bodyweight':weight(s.weight) == null ? 'Load not entered' : s.barContribution!=null ? Math.max(0,weight(s.weight)-Number(s.barContribution))+' lb plates' : String(weight(s.weight)) + (s.each?' lb each':' lb')) + ' × ' + String(s.reps) + ' reps';
  }
  function csv(list) {
    // Prevent spreadsheet formulas in imported names or raw recorded values.
    const cell = v => '"' + String(v ?? '').replace(/^[ \t\r\n]*[=+@-]/, m => "'" + m).replace(/"/g,'""') + '"';
    const out = [['Date','Workout','Mode','Exercise','Set','Weight (lb as logged)','Reps','RIR','Seconds']];
    for (const h of list) for (const e of details(h)) displaySets(e).forEach(s => out.push([
      stamp(h) ? new Date(stamp(h)).toISOString() : h.date, h.name,h.trainingMode || 'traditional',e.name,s.setIndex+1,s.weight,s.reps,s.rir,s.seconds ?? s.duration ?? ''
    ]));
    return out.map(row=>row.map(cell).join(',')).join('\r\n');
  }
  let owner = '', options = {query:'',days:'',mode:'',exercise:''}, limit = 20;
  function style() {
    if (document.getElementById('historyExplorerStyle')) return;
    const node=document.createElement('style');node.id='historyExplorerStyle';
    node.textContent='.history-tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0}.history-tools label{display:grid;gap:5px;font-size:12px;color:var(--muted)}.history-tools input,.history-tools select{width:100%;min-width:0;background:var(--surface2);color:var(--text);border:1px solid var(--line);border-radius:9px;padding:10px}.history-session{border:1px solid var(--line);border-radius:12px;margin:10px 0;padding:12px}.history-session summary{cursor:pointer;line-height:1.7;overflow-wrap:anywhere}.history-session summary span{display:block;color:var(--muted);font-size:12px}.history-table{overflow:auto;margin:10px 0}.history-table table{border-collapse:collapse;width:100%;font-size:13px}.history-table th,.history-table td{text-align:left;padding:9px;border-bottom:1px solid var(--line);white-space:nowrap}.history-actions{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.history-stats{font-size:13px;line-height:1.7;margin:10px 0}.history-exercise{padding-top:12px}.history-exercise h3{font-size:15px;margin:5px 0}.history-compare{color:var(--muted);font-size:12px;line-height:1.6}.history-trend{border:1px solid var(--line);border-radius:12px;padding:12px;margin:12px 0}@media(max-width:400px){.history-tools{grid-template-columns:1fr}}';
    document.head.append(node);
  }
  function render() {
    if (typeof activeUser !== 'function') return;
    const user=activeUser(),host=document.getElementById('historyList');
    if (!user || !host) return;
    style();
    const identity=(window.ironSixAccountScope || 'guest')+':'+user.id;
    if (owner !== identity) { owner=identity;options={query:'',days:'',mode:'',exercise:''};limit=20; }
    renderHighlights(user);
    document.getElementById('historyTitle').textContent=user.name+'’s progress.';
    let tools=document.getElementById('historyExplorerTools');
    if (!tools) { tools=document.createElement('div');tools.id='historyExplorerTools';host.before(tools); }
    const names=[...new Set(sessions(user).flatMap(h=>details(h).map(e=>e.name)).filter(Boolean))].sort();
    const focused=document.activeElement,focusedId=focused?.id;
    const selection=focusedId==='historySearch'?[focused.selectionStart,focused.selectionEnd]:null;
    const filtersOpen=tools.querySelector('details')?.open||Boolean(options.query||options.days||options.exercise||options.mode);
    tools.innerHTML='<details class="history-filters" '+(filtersOpen?'open':'')+'><summary>Find a workout or check a lift</summary><div class="history-tools"><label>Search workouts or exercises<input id="historySearch" type="search" placeholder="e.g. bench press" value="'+esc(options.query)+'"></label>'+
      '<label>Time range<select id="historyRange">'+[['','All time'],['30','Last 30 days'],['90','Last 90 days'],['365','Last year']].map(([v,t])=>'<option value="'+v+'" '+(options.days===v?'selected':'')+'>'+t+'</option>').join('')+'</select></label>'+
      '<label>Exercise progress<select id="historyExercise"><option value="">All exercises</option>'+names.map(name=>'<option '+(name===options.exercise?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>'+
      '<label>Workout mode<select id="historyMode">'+[['','All modes'],['traditional','Traditional'],['circuit','Circuit']].map(([v,t])=>'<option value="'+v+'" '+(options.mode===v?'selected':'')+'>'+t+'</option>').join('')+'</select></label></div>'+
      '<div class="history-actions"><button type="button" class="btn secondary" id="historyClear">Clear filters</button><button type="button" class="btn secondary" id="historyExport">Export sets (CSV)</button></div></details><div id="historyResultsSummary" class="history-stats" role="status" aria-live="polite"></div><div id="historyExerciseTrend"></div>';
    const list=filter(user,options),total=summarize(list);
    document.getElementById('historyResultsSummary').textContent=total.sessions+' sessions · '+total.sets+' completed sets · '+total.volume.toLocaleString()+' logged lb-reps';
    const update=(key,value)=>{options[key]=value;limit=20;render()};
    document.getElementById('historySearch').oninput=e=>update('query',e.target.value);
    document.getElementById('historyRange').onchange=e=>update('days',e.target.value);
    document.getElementById('historyExercise').onchange=e=>update('exercise',e.target.value);
    document.getElementById('historyMode').onchange=e=>update('mode',e.target.value);
    document.getElementById('historyClear').onclick=()=>{options={query:'',days:'',mode:'',exercise:''};limit=20;render()};
    document.getElementById('historyExport').disabled=!list.some(h=>details(h).length);
    document.getElementById('historyExport').onclick=()=>{
      let url;
      try { url=URL.createObjectURL(new Blob(['\ufeff'+csv(list)],{type:'text/csv;charset=utf-8;'}));const a=document.createElement('a');a.href=url;a.download='iron-six-history.csv';document.body.append(a);a.click();a.remove(); }
      catch (_) { if(typeof toast==='function')toast('Could not export history on this device.'); }
      finally { if(url)setTimeout(()=>URL.revokeObjectURL(url),1000); }
    };
    if (options.exercise) {
      const timeline=exerciseSessions({history:list},options.exercise),recent=timeline[0],prior=timeline[1];
      const best=bestSet(timeline.flatMap(t=>t.sets)),metric=number(best?.seconds)>0?'Longest hold':bodyweight(best)?'Most bodyweight reps':'Heaviest set';
      document.getElementById('historyExerciseTrend').innerHTML='<div class="history-trend"><strong>'+esc(options.exercise)+'</strong><p class="history-compare">'+metric+' in this range: '+esc(setLabel(best))+
        (prior?'<br>Latest: '+esc(setLabel(bestSet(recent.sets)))+'<br>Previous: '+esc(setLabel(bestSet(prior.sets))):'<br>Log this exercise in another session to compare progress.')+
        '</p><div class="history-table"><table><caption>Exercise sessions in this range (latest 12)</caption><thead><tr><th>Date</th><th>'+metric+'</th><th>Completed sets</th><th>Logged lb-reps</th></tr></thead><tbody>'+
        timeline.slice(0,12).map(t=>'<tr><td>'+esc(date(t.session))+'</td><td>'+esc(setLabel(bestSet(t.sets)))+'</td><td>'+t.sets.length+'</td><td>'+Math.round(t.volume).toLocaleString()+'</td></tr>').join('')+'</tbody></table></div></div>';
    }
    const opened=new Set([...host.querySelectorAll('details[open]')].map(n=>n.dataset.historyKey));
    const key=h=>String(h.sessionId || h.ts || '')+':'+String(h.name||'');
    host.innerHTML=list.slice(0,limit).map(h=>{
      const keyValue=key(h),actual=number(h.elapsedMinutes),planned=number(h.duration);
      const time=actual>0?actual+' min recorded':planned>0?planned+' min planned':'';const energy=h.energy||window.IronSixEnergy?.estimateSession(user?.weight,h),energyText=energy?window.IronSixEnergy?.label(energy)||'':'';
      return '<details class="history-session" data-history-key="'+esc(keyValue)+'" '+(opened.has(keyValue)?'open':'')+'><summary><strong>'+esc(h.name||'Workout')+'</strong><span>'+esc(date(h))+' · '+count(h)+(number(h.plannedSets)>0?' / '+Number(h.plannedSets):'')+' sets'+(time?' · '+time:'')+(energyText?' · '+energyText+' est.':'')+' · '+esc(h.trainingMode||'traditional')+'</span></summary>'+
        (details(h).map(e=>{
          const earlier=exerciseSessions(user,e.name).find(t=>stamp(t.session)>0&&stamp(t.session)<stamp(h));
          return '<div class="history-exercise"><h3>'+esc(e.name)+'</h3><button type="button" class="btn secondary" data-history-exercise="'+esc(e.name)+'">View exercise progress</button>'+
            '<p class="history-compare">'+(earlier?'Previous session · '+esc(date(earlier.session))+': '+esc(earlier.sets.map(setLabel).join(' · ')):'First recorded session for this exercise, or no earlier dated record.')+'</p>'+
            '<div class="history-table"><table><caption>'+esc(e.name)+' — completed sets</caption><thead><tr><th>Set</th><th>Load (lb)</th><th>Reps</th><th>RIR</th><th>Hold (sec)</th></tr></thead><tbody>'+
            displaySets(e).map(s=>'<tr><td>'+(s.setIndex+1)+'</td><td>'+esc(s.weight==null||s.weight===''?'—':s.barContribution!=null?Math.max(0,Number(s.weight)-Number(s.barContribution))+' plates':s.weight)+'</td><td>'+esc(s.reps==null||s.reps===''?'—':s.reps)+'</td><td>'+esc(s.rir==null||s.rir===''?'—':s.rir)+'</td><td>'+esc(s.seconds??s.duration??'—')+'</td></tr>').join('')+'</tbody></table></div></div>';
        }).join('')||'<p class="note">This older session has a summary only. No individual sets were recorded.</p>')+'</details>';
    }).join('') || '<div class="note">'+(sessions(user).length?'No sessions match these filters. Clear filters to see your full history.':'Complete your first workout to see your sets and progress here.')+'</div>';
    host.querySelectorAll('[data-history-exercise]').forEach(button=>button.onclick=()=>{update('exercise',button.dataset.historyExercise);document.getElementById('historyExercise').focus()});
    if(list.length>limit){const more=document.createElement('button');more.type='button';more.className='btn secondary';more.textContent='Show 20 more sessions';more.onclick=()=>{limit+=20;render()};host.append(more)}
    const note=document.createElement('p');note.className='note';note.textContent='Volume includes both implements and prescribed sides; barbell volume includes the bar, and landmine volume uses nominal resistance. New barbell entries display plates; older entries retain their original values. Bodyweight, timed holds and unentered loads are excluded. RIR = reps left in reserve; — = not entered. kcal est. = a rough range from body weight, session time and how hard your sets were; strength training cannot be measured precisely, so treat it as a guide, not a target.';host.append(note);
    if (tools.contains(document.getElementById(focusedId))) {
      const replacement=document.getElementById(focusedId);replacement?.focus();
      if(selection)replacement?.setSelectionRange(...selection);
    }
  }
  window.IronSixHistory={sessions,filter,summarize,highlights,exerciseSessions,bestSet,setLabel,csv,completed,render};
  const original=window.renderHistory;
  window.renderHistory=function(){if(!document.getElementById('historyList'))return original?.apply(this,arguments);render()};
  render();
})();
