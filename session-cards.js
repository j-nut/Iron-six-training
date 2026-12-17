/* Today as a session flow: setup → one exercise at a time → review. */
(() => {
  if (window.__ironSixSessionCardsLoaded) return;
  window.__ironSixSessionCardsLoaded = true;

  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let began = false, focusName = null, showAll = false, sessionContext = null;
  const selectedSets = new Map();

  function syncSession(user) {
    const next = { userId: user.id, scope: window.ironSixAccountScope, today: user.today,
      key: user.program?.currentWorkoutKey, draftId: user.workoutDraft?.id };
    const sameDraft = next.draftId && sessionContext?.draftId === next.draftId;
    if (sessionContext && (sessionContext.userId !== next.userId || sessionContext.scope !== next.scope ||
        (!sameDraft && sessionContext.today !== next.today) || sessionContext.key !== next.key ||
        (sessionContext.draftId && sessionContext.draftId !== next.draftId))) {
      began = false; focusName = null; showAll = false;
      selectedSets.clear();
    }
    sessionContext = next;
  }

  const cards = () => [...document.querySelectorAll('#exerciseList [data-exercise-index]')];
  const listSection = () => $('exerciseList')?.closest('.section') || null;
  const isCircuit = user => user?.trainingMode === 'circuit';
  const setLogged = set => !!(set && (set.done || String(set.weight || '').trim() || String(set.reps || '').trim() || String(set.rir || '').trim()));
  const anyLogged = user => Object.entries(user?.today || {}).some(([key, set]) => /^\d+-\d+$/.test(key) && setLogged(set));

  function progress(user, workout) {
    let done = 0, planned = 0;
    const perExercise = workout.map((exercise, ei) => {
      let complete = 0;
      for (let i = 0; i < exercise.sets; i++) if (user.today?.[`${ei}-${i}`]?.done) complete++;
      done += complete; planned += exercise.sets;
      return { name: exercise.name, complete, sets: exercise.sets };
    });
    return { done, planned, perExercise };
  }

  function firstIncomplete(user, workout) {
    for (let ei = 0; ei < workout.length; ei++)
      for (let i = 0; i < workout[ei].sets; i++)
        if (!user.today?.[`${ei}-${i}`]?.done) return ei;
    return workout.length;
  }

  function activeIndex(user, workout) {
    if (focusName) {
      const index = workout.findIndex(exercise => exercise.name === focusName);
      if (index >= 0) return index;
      if (focusName === '__review') return workout.length;
      focusName = null;
    }
    return firstIncomplete(user, workout);
  }

  function goTo(index, workout) {
    focusName = index >= workout.length ? '__review' : workout[index]?.name || null;
    apply();
    const target = $('sessionCardNav') || $('exerciseList');
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function injectStyles() {
    if ($('sessionCardStyles')) return;
    const style = document.createElement('style');
    style.id = 'sessionCardStyles';
    style.textContent = `
      .sc-hidden{display:none!important}
      .sc-set-picker,.sc-next-set{display:none}
      .sc-set-focus .sc-set-picker{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
      .sc-set-focus .sc-set-picker button{flex:1 1 54px;min-height:44px;border:1px solid var(--line);background:var(--surface2);color:var(--text);border-radius:8px;padding:8px}
      .sc-set-focus .sc-set-picker button[aria-pressed="true"]{border-color:var(--accent);color:var(--accent)}
      #exerciseList.awc-focus .exercise.sc-set-focus:not(.sc-hidden) .set-row.sc-set-hidden{display:none!important}
      #exerciseList.awc-focus .sc-set-focus .sc-set-hidden + .set-feedback,#exerciseList.awc-focus .sc-set-focus .sc-set-hidden + .set-feedback-chip-row{display:none!important}
      .sc-set-focus .sc-next-set{display:block;min-height:44px;width:100%;margin-top:12px}

      /* Guided flow: the header names the session and gets out of the way, before and during the workout.
         Pre-workout is a launch screen, not a dashboard: keep the primary action in one viewport. */
      #today.session-compact>.hero{padding:16px 18px;margin-bottom:10px;border-radius:18px}
      #today.session-compact>.hero p,
      #today.session-compact>.hero .metrics,
      #today.session-compact>.hero #equipmentBadges{display:none!important}
      #today.session-compact>.hero .eyebrow{margin-bottom:5px;font-size:12px;line-height:1.2}
      #today.session-compact>.hero h1{margin:0;font-size:25px;line-height:1.08}
      #today.session-prestart #progressText{display:none}
      #today.session-prestart #sessionSetup{margin-bottom:10px}
      #today.session-prestart #sessionSetup .shell-toggle{min-height:54px;padding:11px 14px}
      #today.session-prestart #sessionStart{margin-bottom:12px}
      #today.session-prestart #sessionStart h3{display:none}
      #today.session-prestart #sessionStart p{margin:0 0 9px;font-size:12px}
      #today.session-prestart #sessionStart .btn{min-height:54px;font-size:16px}

      #sessionStart{border:1px solid rgba(46,229,128,.38);background:linear-gradient(180deg,rgba(46,229,128,.10),var(--surface));border-radius:16px;padding:13px 15px;margin:0 0 12px;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.14)}
      #sessionStart h3{margin:0 0 3px;font-size:16px}
      #sessionStart p{margin:0 0 11px;font-size:12.5px;color:var(--muted);line-height:1.4}
      #sessionStart .btn{width:100%;min-height:50px;font-size:15px;font-weight:850}
      #sessionCardNav{display:flex;align-items:center;gap:9px;margin:0 0 11px}
      #sessionCardNav .sc-step{flex:1;min-width:0;text-align:center}
      #sessionCardNav .sc-step strong{display:block;font-size:12.5px;font-weight:850}
      #sessionCardNav .sc-step span{display:block;font-size:11px;color:var(--muted);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .sc-arrow{flex:0 0 auto;min-width:46px;min-height:46px;border:1px solid var(--line);background:var(--surface2);color:var(--text);border-radius:13px;font-size:17px;font-weight:800;cursor:pointer}
      .sc-arrow:disabled{opacity:.35;cursor:default}
      #scNextBtn{min-width:88px;padding:0 16px;border-color:rgba(46,229,128,.45);background:rgba(46,229,128,.09);color:var(--accent);font-size:13px;letter-spacing:.01em;box-shadow:0 0 0 1px rgba(46,229,128,.05),0 4px 14px rgba(0,0,0,.16)}
      #scNextBtn:hover{background:rgba(46,229,128,.15);border-color:rgba(46,229,128,.72)}
      @keyframes scReadyPulse{0%,100%{box-shadow:0 0 0 0 rgba(46,229,128,.28),0 4px 16px rgba(0,0,0,.18)}50%{box-shadow:0 0 0 7px rgba(46,229,128,0),0 0 24px rgba(46,229,128,.28)}}
      #scNextBtn.ready{border-color:var(--accent);background:rgba(46,229,128,.18);color:var(--accent);animation:scReadyPulse 1.6s ease-in-out infinite}
      @media(prefers-reduced-motion:reduce){#scNextBtn.ready{animation:none;box-shadow:0 0 0 2px rgba(46,229,128,.18),0 0 18px rgba(46,229,128,.18)}}
      #sessionCardFoot{display:flex;gap:9px;margin:11px 0 0}
      #sessionCardFoot button{flex:1;min-height:46px}
      #sessionReview{border:1px solid var(--line);background:var(--surface);border-radius:16px;padding:16px;margin:12px 0 0}
      #sessionReview h3{margin:0 0 3px;font-size:16px}
      #sessionReview .sc-sub{margin:0 0 12px;font-size:12.5px;color:var(--muted)}
      .sc-row{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid var(--line);font-size:13px}
      .sc-row:last-of-type{border-bottom:0}
      .sc-row span{color:var(--muted);font-size:12px;white-space:nowrap}
      .sc-row span.full{color:var(--accent)}
      @media(max-width:390px){
        #today.session-compact>.hero{padding:14px 16px}
        #today.session-compact>.hero h1{font-size:23px}
        #scNextBtn{min-width:78px;padding:0 12px}
      }
    `;
    document.head.appendChild(style);
  }

  function placeStartBeforeWorkout() {
    const start = $('sessionStart'), section = listSection(), setup = $('sessionSetup');
    if (!start || !section) return;
    // UI shell can re-run after this module. Always reassert the launch hierarchy.
    if (setup && setup.parentNode === section.parentNode) {
      if (setup.nextElementSibling !== start) setup.after(start);
      if (start.nextElementSibling !== section) start.after(section);
    } else if (section.previousElementSibling !== start) {
      section.before(start);
    }
  }

  function chrome() {
    const section = listSection(), list = $('exerciseList');
    if (!section || !list) return null;
    if (!$('sessionStart')) {
      const start = document.createElement('div');
      start.id = 'sessionStart';
      start.innerHTML = '<h3 id="sessionStartTitle">Ready when you are</h3><p id="sessionStartText"></p><button class="btn primary" id="sessionBeginBtn" type="button">Begin workout</button>';
      section.before(start);
      start.querySelector('#sessionBeginBtn').addEventListener('click', () => {
        const user = activeUser(), workout = finalWorkout(user);
        began = true;
        goTo(firstIncomplete(user, workout), workout);
      });
    }
    placeStartBeforeWorkout();

    if (!$('sessionCardNav')) {
      const nav = document.createElement('div');
      nav.id = 'sessionCardNav';
      nav.setAttribute('role','group');
      nav.setAttribute('aria-label','Exercise navigation and workout progress');
      nav.innerHTML = '<button class="sc-arrow" id="scPrev" type="button" aria-label="Previous exercise">‹</button>'
        + '<div class="sc-step"><strong id="scStep"></strong><span id="scNext"></span></div>'
        + '<button class="sc-arrow" id="scNextBtn" type="button" aria-label="Next exercise">Next ›</button>';
      const track=document.createElement('div');
      track.className='sc-progress-track';
      track.setAttribute('role','progressbar');
      track.setAttribute('aria-label','Workout sets completed');
      track.innerHTML='<span class="sc-progress-fill"></span>';
      nav.appendChild(track);
      list.before(nav);
      nav.querySelector('#scPrev').addEventListener('click', () => { const w = finalWorkout(activeUser()); goTo(Math.max(0, activeIndex(activeUser(), w) - 1), w); });
      nav.querySelector('#scNextBtn').addEventListener('click', () => { const w = finalWorkout(activeUser()); goTo(Math.min(w.length, activeIndex(activeUser(), w) + 1), w); });
    }
    if (!$('sessionCardFoot')) {
      const foot = document.createElement('div');
      foot.id = 'sessionCardFoot';
      foot.innerHTML = '<button class="btn secondary" id="scOverview" type="button">All exercises</button>';
      list.after(foot);
      foot.querySelector('#scOverview').addEventListener('click', () => { showAll = !showAll; apply(); window.IronSixActiveWorkoutClean?.apply(); ($('sessionCardFoot')?.classList.contains('sc-hidden')||!showAll?$('sessionCardNav'):$('sessionCardFoot'))?.scrollIntoView({behavior:'smooth',block:'start'}); });
    }
    if (!$('sessionReview')) {
      const review = document.createElement('div');
      review.id = 'sessionReview';
      review.innerHTML = '<h3>Review your session</h3><p class="sc-sub" id="scReviewSub"></p><div id="scReviewRows"></div>'
        + '<div class="cta"><button class="btn secondary" id="scBackToExercises" type="button">Back to exercises</button>'
        + '<button class="btn primary" id="scFinish" type="button">Finish workout</button></div>';
      $('sessionCardFoot').after(review);
      review.querySelector('#scBackToExercises').addEventListener('click', () => { const w = finalWorkout(activeUser()); goTo(Math.max(0, w.length - 1), w); });
      review.querySelector('#scFinish').addEventListener('click', () => { if (typeof finishWorkout === 'function') finishWorkout(); });
    }
    return true;
  }

  function showEverything() {
    cards().forEach(card => card.classList.remove('sc-hidden'));
    for (const id of ['sessionStart', 'sessionCardNav', 'sessionReview']) $(id)?.classList.add('sc-hidden');
  }

  function focusWorkingSet(user, workout, index) {
    cards().forEach(card=>card.classList.remove('sc-set-focus'));
    const card=cards().find(card=>Number(card.dataset.exerciseIndex)===index);
    if(!card)return;
    const rows=[...card.querySelectorAll('.set-row')],container=card.querySelector('.sets');
    if(!rows.length||!container)return;
    let selected=selectedSets.get(index);
    if(selected==null||selected>=rows.length){selected=rows.findIndex((_,i)=>!user.today?.[`${index}-${i}`]?.done);if(selected<0)selected=rows.length-1;selectedSets.set(index,selected);}
    card.classList.add('sc-set-focus');
    rows.forEach((row,i)=>row.classList.toggle('sc-set-hidden',i!==selected));
    let picker=container.querySelector('.sc-set-picker');
    if(!picker){picker=document.createElement('div');picker.className='sc-set-picker';picker.setAttribute('role','group');picker.setAttribute('aria-label','Choose a working set');container.prepend(picker);}
    // Reuse the picker while logging; leave the actual weight/reps/RIR inputs mounted.
    if(picker.querySelectorAll('.sc-set-choice').length!==rows.length){picker.replaceChildren(...rows.map((_,i)=>{
      const button=document.createElement('button');button.type='button';button.className='sc-set-choice';
      button.onclick=()=>{selectedSets.set(index,i);apply();};return button;
    }));}
    [...picker.querySelectorAll('.sc-set-choice')].forEach((button,i)=>{const done=!!user.today?.[`${index}-${i}`]?.done;button.textContent=`Set ${i+1}${done?' ✓':''}`;button.setAttribute('aria-pressed',String(i===selected));button.setAttribute('aria-label',`Set ${i+1}${done?', logged':''}${i===selected?', selected':''}`);});
    let next=container.querySelector('.sc-next-set');
    if(!next){next=document.createElement('button');next.type='button';next.className='btn secondary sc-next-set';}
    if(next.parentNode!==picker)picker.append(next);
    next.textContent=selected<rows.length-1?'Next set':index<workout.length-1?'Next lift':'Review';
    next.setAttribute('aria-label',selected<rows.length-1?'Next set':index<workout.length-1?'Next exercise':'Review workout');
    next.onclick=()=>{if(selected<rows.length-1){selectedSets.set(index,selected+1);apply();}else goTo(index+1,workout);};
  }

  function apply() {
    if (typeof activeUser !== 'function' || typeof finalWorkout !== 'function') return;
    injectStyles();
    if (!chrome()) return;
    placeStartBeforeWorkout();

    const user = activeUser(), workout = finalWorkout(user), all = cards();
    syncSession(user);
    const cta = $('finishBtn')?.closest('.cta') || null;
    began ||= anyLogged(user);
    const started = began;
    const today = $('today'),list=$('exerciseList'),foot=$('sessionCardFoot');
    const expanded=showAll&&!isCircuit(user)&&all.length>0;
    list?.classList.toggle('sc-overview-mode',expanded);
    foot?.classList.toggle('sc-overview-toolbar',expanded);
    if(expanded){list.classList.remove('awc-focus');if(foot?.nextElementSibling!==list)list.before(foot);}
    else if(foot&&list?.nextElementSibling!==foot)list.after(foot);
    $('scOverview')?.setAttribute('aria-expanded',String(expanded));
    today?.classList.toggle('session-prestart', !started && !isCircuit(user));
    // Circuit mode keeps its full header; its timer panel is the guide there.
    today?.classList.toggle('session-compact', !isCircuit(user));

    if (isCircuit(user) || showAll || !all.length) {
      all.forEach(card=>{card.classList.remove('sc-set-focus');card.querySelectorAll('.sc-set-hidden').forEach(row=>row.classList.remove('sc-set-hidden'));});
      showEverything();
      $('sessionCardFoot')?.classList.toggle('sc-hidden', isCircuit(user) || !all.length);
      cta?.classList.remove('sc-hidden');
      const overview = $('scOverview');
      if (overview) overview.textContent = showAll ? 'Focus on one exercise' : 'All exercises';
      return;
    }

    if (!started) {
      all.forEach(card => card.classList.add('sc-hidden'));
      $('sessionStart')?.classList.remove('sc-hidden');
      for (const id of ['sessionCardNav', 'sessionReview', 'sessionCardFoot']) $(id)?.classList.add('sc-hidden');
      cta?.classList.add('sc-hidden');
      const { planned } = progress(user, workout);
      const text = $('sessionStartText');
      if (text) text.textContent = workout.length ? `First up · ${workout[0].name}` : 'Choose available equipment in your profile to get started.';
      $('sessionBeginBtn').disabled=!workout.length;
      return;
    }

    $('sessionStart')?.classList.add('sc-hidden');
    const index = activeIndex(user, workout);
    if (focusName === null && index < workout.length) focusName = workout[index].name;
    const reviewing = index >= workout.length;
    const { done, planned, perExercise } = progress(user, workout);
    const track=$('sessionCardNav')?.querySelector('.sc-progress-track');
    if(track){
      track.setAttribute('aria-valuenow',String(done));
      track.setAttribute('aria-valuemin','0');
      track.setAttribute('aria-valuemax',String(planned));
      track.querySelector('.sc-progress-fill').style.width=(planned?done/planned*100:0)+'%';
    }

    all.forEach(card => card.classList.toggle('sc-hidden', reviewing || Number(card.dataset.exerciseIndex) !== index));
    $('sessionCardFoot')?.classList.remove('sc-hidden');
    $('sessionCardNav')?.classList.toggle('sc-hidden', reviewing);
    $('sessionReview')?.classList.toggle('sc-hidden', !reviewing);
    cta?.classList.add('sc-hidden');
    const overview = $('scOverview');
    if (overview) overview.textContent = 'All exercises';

    if (reviewing) {
      const sub = $('scReviewSub');
      if (sub) sub.textContent = `${done} of ${planned} sets logged. Check anything you want before saving.`;
      const rows = $('scReviewRows');
      if (rows) rows.innerHTML = perExercise.map(row =>
        `<div class="sc-row"><b>${esc(row.name)}</b><span class="${row.complete >= row.sets ? 'full' : ''}">${row.complete} / ${row.sets} sets</span></div>`).join('');
      return;
    }

    const current = perExercise[index];
    focusWorkingSet(user,workout,index);
    const step = $('scStep'), nextLabel = $('scNext');
    if (step) step.innerHTML = `<span class="ix-step-title">Exercise ${index + 1} of ${workout.length}</span><span class="ix-step-count">${current.complete}/${current.sets} sets</span>`;
    if (nextLabel) nextLabel.textContent = index + 1 < workout.length ? `Up next: ${workout[index + 1].name}` : 'Up next: Review & finish';
    const prev = $('scPrev'), next = $('scNextBtn');
    if (prev) prev.disabled = index === 0;
    if (next) {
      const last = index + 1 >= workout.length;
      next.textContent = last ? 'Review ›' : 'Next lift ›';
      next.setAttribute('aria-label', last ? 'Review and finish workout' : `Next exercise: ${workout[index + 1]?.name || ''}`);
      next.classList.toggle('ready', current.complete >= current.sets);
    }
  }

  const baseRenderExercises = window.renderExercises;
  if (typeof baseRenderExercises === 'function') window.renderExercises = function () { baseRenderExercises(); apply(); };
  const baseRenderAll = window.renderAll;
  if (typeof baseRenderAll === 'function') window.renderAll = function () { baseRenderAll(); apply(); };
  // Set logging updates progress without rebuilding the focused input elements.
  const baseUpdateProgress = window.updateProgress;
  if (typeof baseUpdateProgress === 'function') window.updateProgress = function () {
    const result = baseUpdateProgress.apply(this, arguments);
    apply();
    return result;
  };
  apply();
  addEventListener('load', apply);

  window.IronSixSessionCards = {
    apply, goTo, activeIndex, firstIncomplete, progress,
    exerciseSwapped(user, index, previousName, replacementName) {
      syncSession(user);
      if (focusName === previousName) focusName = replacementName;
      selectedSets.delete(index);
    },
    state: () => ({ began, focusName, showAll }),
    reset: () => { began = false; focusName = null; showAll = false; selectedSets.clear(); apply(); }
  };
})();
