/* Bodyweight movements should progress through reps, control and variation — not fake external-pound estimates. */
(() => {
  if (window.__ironSixBodyweightLoadFix) return;
  window.__ironSixBodyweightLoadFix = true;

  const originalBaseline = typeof baselineLoadObject === 'function' ? baselineLoadObject : null;
  const originalSuggested = typeof suggestedLoadObject === 'function' ? suggestedLoadObject : null;
  const originalNextSet = typeof nextSetRecommendation === 'function' ? nextSetRecommendation : null;
  const originalRenderExercises = typeof renderExercises === 'function' ? renderExercises : null;
  const originalRefreshRemaining = typeof refreshRemainingWorkout === 'function' ? refreshRemainingWorkout : null;

  const BODYWEIGHT_NAME = /(?:^|\b)(?:push[- ]?up|pull[- ]?up|chin[- ]?up|bodyweight|plank|ab wheel(?: rollout)?|rollout|walkout|inverted row|pike push[- ]?up|dip)(?:\b|$)/i;
  // Only the prescribed work amount defines the unit. A tempo cue such as
  // "8–15 reps • 3 sec down" does not turn repetitions into a timed hold.
  const isTimed = exercise => window.IronSixLoadAccounting?.timed(exercise) ?? /^(?:\d+\s*[×x]\s*)?\d+(?:\s*[–-]\s*\d+)?\s*s(?:ec(?:ond)?s?)?\b/i.test(String(exercise?.prescription||'').trim());

  function isBodyweightExercise(exercise) {
    const name = String(exercise?.name || '');
    if (!name) return false;
    // Explicitly weighted/loaded variants are allowed to keep an external-load field.
    if (/\b(weighted|loaded|dumbbell|barbell|landmine|machine|cable|band)\b/i.test(name)) return false;
    return BODYWEIGHT_NAME.test(name) || (typeof exerciseLoadEquipment === 'function' && exerciseLoadEquipment(exercise) === 'bodyweight');
  }

  function bodyweightRecommendation(exercise, completedSet = null, user = null) {
    const timed = isTimed(exercise);
    const unit = timed ? 'sec' : 'reps';
    const hold = timed && String(exercise._repPrescription||exercise.prescription||'').match(/(?:[×x]\s*)?(\d+)(?:\s*[–-]\s*(\d+))?\s*s(?:ec(?:ond)?s?)?\b/i);
    const range = hold ? [Number(hold[1]),Number(hold[2]||hold[1])] : typeof repRange === 'function' ? repRange({...exercise,prescription:exercise._repPrescription||exercise.prescription}) : [8, 12];
    const lo = Number(range?.[0]) || 8, hi = Number(range?.[1]) || 12;
    const midpoint = Math.round((lo + hi) / 2);
    if (!completedSet) {
      return {
        load: null,
        target: midpoint,
        text: `Bodyweight × about ${midpoint} ${unit}`,
        unit,
        confidence: 'Bodyweight',
        detail: timed ? 'Hold with control for the target time. Stop the hold if your form breaks down.' : 'No external load is prescribed. Progress with clean reps, control, range of motion, and harder variations when appropriate.'
      };
    }
    const reps = Number(completedSet.reps) || 0;
    const rirText = String(completedSet.rir ?? '').trim();
    const rir = rirText === '' ? null : Number(rirText);
    let target = Math.max(lo, Math.min(hi, reps || midpoint));
    const feedback = String(completedSet.feedback || '').toLowerCase();
    const level = exercise?._difficulty || window.IronSixDifficulty?.effectiveFor?.(user) || user?.workoutDifficulty;
    const reserve = level === 'light' ? 4 : typeof goalTargetRir === 'function' ? goalTargetRir(user) : 2;
    if (feedback === 'pain') return {load:null,reps:Math.min(reps||target,target),target:Math.min(reps||target,target),unit,
      label:'Pain/discomfort noted — stop and reassess this movement',
      text:'Pain/discomfort noted — stop and reassess this movement before another set.',confidence:'Bodyweight progression',
      detail:'Do not progress through pain. Choose a pain-free substitute when appropriate.'};
    if (timed) {
      return {load:null,reps:target,target,unit,label:'Repeat a controlled hold',
        text:`Repeat a controlled hold: aim for about ${target} sec.`,confidence:'Timed bodyweight hold',
        detail:'Keep a steady position and stop if your form breaks down. Duration is recorded in seconds.'};
    }
    let label = 'Repeat clean bodyweight reps';
    if (reps < lo || feedback === 'hard' || (rir !== null && rir < reserve)) {
      target = Math.max(1, reps - Math.max(1, Math.ceil(reserve - (rir ?? reserve))));
      label = target < lo ? 'Use an easier variation or rest longer; keep the next set comfortable' : 'Reduce reps to leave more in reserve';
    } else if (reps >= hi && rir !== null && rir >= reserve) {
      target = hi;
      label = 'You own this rep range — use a harder variation next time';
    } else if (rir !== null && rir - reserve >= 1.5 && reps < hi) {
      target = Math.min(hi, reps + Math.max(1, Math.round(rir - reserve)));
      label = 'Add reps before making the variation harder';
    }
    return {
      load: null,
      reps: target,
      target,
      unit,
      label,
      text: `${label}: aim for about ${target} reps.`,
      confidence: 'Bodyweight progression',
      detail: 'Progress bodyweight work with reps and movement difficulty rather than an invented pound value.'
    };
  }

  if (originalBaseline) {
    baselineLoadObject = function (user, exercise) {
      if (isBodyweightExercise(exercise)) return bodyweightRecommendation(exercise, null, user);
      return originalBaseline(user, exercise);
    };
  }

  if (originalSuggested) {
    suggestedLoadObject = function (user, exercise, exerciseIndex) {
      if (isBodyweightExercise(exercise)) {
        const completed = typeof currentSessionCompleted === 'function' ? currentSessionCompleted(user, exerciseIndex) : [];
        return bodyweightRecommendation(exercise, completed[completed.length - 1] || null, user);
      }
      return originalSuggested(user, exercise, exerciseIndex);
    };
  }

  if (originalNextSet) {
    nextSetRecommendation = function (user, exercise, exerciseIndex) {
      if (isBodyweightExercise(exercise)) {
        const completed = typeof currentSessionCompleted === 'function' ? currentSessionCompleted(user, exerciseIndex) : [];
        if (!completed.length) return null;
        return bodyweightRecommendation(exercise, completed[completed.length - 1], user);
      }
      return originalNextSet(user, exercise, exerciseIndex);
    };
  }

  function bodyweightSetRows(user, workout) {
    (workout || []).forEach((exercise, exerciseIndex) => {
      if (!isBodyweightExercise(exercise)) return;
      const card = document.querySelector(`[data-exercise-index="${exerciseIndex}"]`);
      if (!card) return;
      const timed = isTimed(exercise);
      card.classList.add('bodyweight-exercise');
      card.classList.toggle('timed-exercise',timed);
      const labels = card.querySelector('.field-labels');
      const weightLabel = labels?.children?.[1];
      if (weightLabel) weightLabel.textContent = 'Load';
      if (labels?.children?.[2]) labels.children[2].textContent = timed ? 'Seconds' : window.IronSixLoadAccounting?.unilateral(exercise) ? 'Reps/side' : 'Reps';
      card.querySelectorAll('.set-row').forEach((row, setIndex) => {
        const reps = row.querySelector('.reps');
        if (reps) {
          reps.setAttribute('aria-label',`${exercise.name} set ${setIndex + 1} ${timed ? 'seconds' : 'reps'}`);
          reps.placeholder = timed ? 'sec' : 'reps';
        }
        const input = row.querySelector('input.weight');
        if (!input) return;
        // Preserve an explicitly recorded load rather than silently replacing historical data.
        const saved=user?.today?.[`${exerciseIndex}-${setIndex}`];
        input.value = saved?.weight && !/^(?:bw|bodyweight)$/i.test(saved.weight) ? saved.weight : 'bodyweight';
        input.setAttribute('value', input.value);
        const marker = row.querySelector('.bodyweight-load') || document.createElement('div');
        marker.className = 'field bodyweight-load';
        marker.textContent = /^(?:bw|bodyweight)$/i.test(input.value) ? 'Bodyweight' : input.value + ' lb';
        marker.setAttribute('aria-label', `${exercise.name} set ${setIndex + 1} load: bodyweight`);
        input.style.display = 'none';
        if (!marker.parentElement) input.insertAdjacentElement('afterend', marker);
      });
    });
  }

  if (originalRenderExercises) {
    renderExercises = function () {
      const result = originalRenderExercises.apply(this, arguments);
      try {
        const user = typeof activeUser === 'function' ? activeUser() : null;
        const workout = user && typeof finalWorkout === 'function' ? finalWorkout(user) : [];
        bodyweightSetRows(user, workout);
      } catch (_) {}
      return result;
    };
  }

  if (originalRefreshRemaining) {
    refreshRemainingWorkout = function (user, workout) {
      const result = originalRefreshRemaining.apply(this, arguments);
      try { bodyweightSetRows(user, workout); } catch (_) {}
      return result;
    };
  }

  if (typeof document !== 'undefined') {
    const style = document.createElement('style');
    style.textContent = '.bodyweight-load{display:flex;align-items:center;min-height:38px;color:var(--text);font-weight:750;background:var(--surface2);border:1px solid var(--line);border-radius:8px;padding:0 10px;font-size:12px}';
    document.head.append(style);
    setTimeout(() => { try { if (typeof renderAll === 'function') renderAll(); } catch (_) {} }, 0);
  }

  window.IronSixBodyweightLoad = { isBodyweightExercise, bodyweightRecommendation };
})();
