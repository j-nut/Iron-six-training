/* Restore from a backup file.
 *
 * The History tab has offered "Export backup" for a while, writing a JSON file of every profile
 * and journal entry. Nothing could read one back, so the file was a dead end: you could save
 * your training history and then had no way to put it into an account.
 *
 * Restore as new keeps lifters separate. Merge copies completed sessions from
 * one selected source profile into one selected destination. The journal is
 * rebuilt from each profile's own history by IronSixJournal.migrateUser, which is the same
 * routine that already backfills sessions logged before the journal existed.
 *
 * The file is untrusted input — it can be hand-edited or come from anywhere — so it is parsed
 * defensively and every profile is put through normalizeUser before it is allowed near the app.
 */
(() => {
  if (window.__ironSixBackupRestoreLoaded) return;
  window.__ironSixBackupRestoreLoaded = true;

  const MAX_PROFILES = 25;
  const MAX_BYTES = 25 * 1024 * 1024;

  const say = message => { if (typeof toast === 'function') toast(message); };

  // Small stable digest of the file, so importing the same backup twice does not silently
  // duplicate a year of training.
  function digest(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }

  // Accepts the app's own export shape and a raw profile blob copied out of device storage,
  // because both are things a person can plausibly be holding when they say "my backup".
  function readBackup(text) {
    let parsed;
    try { parsed = JSON.parse(text); } catch (_) { throw Error('That file is not valid JSON.'); }
    if (!parsed || typeof parsed !== 'object') throw Error('That file is not an Iron Six backup.');
    const source = Array.isArray(parsed.users) ? parsed
      : parsed.profiles && Array.isArray(parsed.profiles.users) ? parsed.profiles
      : null;
    if (!source) throw Error('That file is not an Iron Six backup.');
    const users = source.users.filter(u => u && typeof u === 'object' && String(u.name || '').trim());
    if (!users.length) throw Error('That backup contains no training profiles.');
    if (users.length > MAX_PROFILES) throw Error(`That backup contains ${users.length} profiles, which is more than Iron Six will import at once.`);
    for (const u of users) {
      if (u.history != null && (!Array.isArray(u.history) || u.history.some(h =>
        !h || typeof h !== 'object' || (h.details != null && (!Array.isArray(h.details) ||
          h.details.some(d => !d || typeof d !== 'object' || (d.sets != null &&
            (!Array.isArray(d.sets) || d.sets.some(s => !s || typeof s !== 'object'))))))))) {
        throw Error('A workout in this backup is unreadable. No profiles were imported.');
      }
    }
    return { users, exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null };
  }

  function summarise(users) {
    const sessions = users.reduce((total, u) => total + (Array.isArray(u.history) ? u.history.length : 0), 0);
    const names = users.map(u => String(u.name).trim()).slice(0, 4).join(', ');
    return `${users.length} profile${users.length === 1 ? '' : 's'} (${names}${users.length > 4 ? '…' : ''}) and ${sessions} saved session${sessions === 1 ? '' : 's'}`;
  }

  // Sessions are identified by the id the journal already uses, falling back to the timestamp
  // for history logged before session ids existed.
  // Lets first-run setup react to a restore without backup-restore knowing anything about it.
  function announce(detail) {
    try { window.dispatchEvent(new CustomEvent('ironsix:backup-restored', { detail })); } catch (_) { }
  }
  const sessionKey = session => String((session && (session.sessionId || session.ts)) || '');

  // Merge adds the sessions the target does not already have and leaves every date it does have
  // exactly as it is. Filling a gap is recoverable; overwriting a session someone has been
  // training against is not, so the profile in active use always wins a collision.
  function mergeInto(target, sources) {
    if (sources.length !== 1) throw Error('Select one backup profile to merge.');
    target.history = target.history || [];
    const existing = new Set(target.history.map(sessionKey).filter(Boolean));
    // Migration assigns IDs to legacy sessions. Keep recognizing their original timestamps.
    const timestamps = new Set(target.history.map(h => Number(h.ts)).filter(t => t > 0));
    let addedSessions = 0, keptOnCollision = 0;
    for (const source of sources) {
      for (const session of source.history || []) {
        const key = sessionKey(session);
        if (!key) continue;
        if (existing.has(key) || (!session.sessionId && timestamps.has(Number(session.ts)))) { keptOnCollision++; continue; }
        existing.add(key);
        if (Number(session.ts) > 0) timestamps.add(Number(session.ts));
        target.history.push(JSON.parse(JSON.stringify(session)));
        addedSessions++;
      }
    }
    // History is newest-first everywhere else in the app; keep it that way after a merge.
    target.history.sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
    return { addedSessions, keptOnCollision };
  }

  function mergeRestore(backup, options) {
    const scope = window.ironSixAccountScope || null;
    const wanted = (options && options.targetId) || (typeof activeUser === 'function' ? activeUser().id : null);
    const target = data.users.find(u => u.id === wanted);
    if (!target) throw Error('Choose which profile to merge the backup into.');
    const before = (target.history || []).length;
    const index = options?.sourceIndex ?? (backup.users.length === 1 ? 0 : null);
    if (!Number.isInteger(index) || !backup.users[index]) throw Error('Select one backup profile to merge.');
    const { addedSessions, keptOnCollision } = mergeInto(target, [backup.users[index]]);
    if (!addedSessions) {
      say('Nothing new to add \u2014 ' + target.name + ' already has every session in that backup.');
      return { added: 0, merged: true, addedSessions: 0, keptOnCollision, target: target.id };
    }
    target.localUpdatedAt = Date.now();
    if (scope) target.accountOwner = scope;
    window.IronSixJournal?.migrateUser(target);
    saveData();
    if (typeof renderAll === 'function') renderAll();
    say('Added ' + addedSessions + ' session' + (addedSessions === 1 ? '' : 's') + ' to ' + target.name
      + ' (' + before + ' \u2192 ' + target.history.length + ')'
      + (keptOnCollision ? ', kept ' + keptOnCollision + ' you already had' : '') + '.');
    announce({ mode: 'merge', targetId: target.id, userIds: [target.id] });
    return { added: 0, merged: true, addedSessions, keptOnCollision, target: target.id };
  }

  function restore(text, options) {
    const backup = readBackup(text);
    const stamp = digest(text);
    if (options && options.mode === 'merge') return mergeRestore(backup, options);
    const scope = window.ironSixAccountScope || null;
    const where = scope ? 'your signed-in account' : 'this device';
    if (!confirm(`Import ${summarise(backup.users)} into ${where}?\n\nThey are added as new profiles. Nothing already here is changed or removed.`)) return null;

    let added = 0, skipped = 0;
    const addedIds = [];
    for (const source of backup.users) {
      const marker = `${stamp}:${source.id || source.name}`;
      if (data.users.some(u => u.importedBackupId === marker)) { skipped++; continue; }
      const user = normalizeUser(JSON.parse(JSON.stringify(source)));
      user.id = (crypto.randomUUID ? crypto.randomUUID() : 'u_' + stamp + '_' + added);
      user.importedBackupId = marker;
      user.localUpdatedAt = Date.now();
      user.workoutDraft = null;
      user.today = {};
      if (scope) user.accountOwner = scope;
      // Cloud identity belongs to the profile it was issued for, never to a copy of it.
      for (const key of ['cloudId', '_cloudVersion', '_cloudFingerprint', '_remoteProfile', 'cloudNormalizedThrough']) delete user[key];
      data.users.push(user);
      addedIds.push(user.id);
      window.IronSixJournal?.migrateUser(user);
      // An unfinished session is recoverable in History, never active by default.
      if (source.workoutDraft?.plan?.length && Object.keys(source.today || {}).length) {
        window.IronSixJournal?.importDraft?.(user, source.workoutDraft, source.today);
      }
      added++;
    }
    if (!added) { say('Those profiles were already imported from this backup.'); return { added, skipped }; }
    // saveData is cloud-sync's wrapper, so this also queues the upload when signed in.
    saveData();
    if (typeof renderAll === 'function') renderAll();
    say(`Imported ${added} profile${added === 1 ? '' : 's'}${skipped ? `, skipped ${skipped} already imported` : ''}.${scope ? ' Syncing to your account…' : ''}`);
    announce({ mode: 'new', userIds: addedIds });
    return { added, skipped };
  }


  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  // Adding a profile and merging into one are different enough to be worth asking about rather
  // than guessing: the first keeps two histories side by side, the second makes one.
  function chooseMode(text) {
    const backup = readBackup(text);
    const multiple = backup.users.length > 1;
    const existing = data.users.map(u => ({ id: u.id, name: u.name, sessions: (u.history || []).length }));
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop show';
    modal.id = 'restoreChooser';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = '<div class="modal"><h3>Restore backup</h3>'
      + '<p>This file holds ' + esc(summarise(backup.users)) + '.</p>'
      + '<div class="setting"><label for="restoreSource">Import completed sessions from</label>'
      + '<select id="restoreSource">' + (multiple ? '<option value="">Choose one backup profile</option>' : '')
      + backup.users.map((u, i) => '<option value="' + i + '">' + esc(u.name) + ' · ' + (u.history || []).length + ' sessions</option>').join('') + '</select></div>'
      + '<div class="setting"><label for="restoreTarget">Merge into an existing profile</label>'
      + '<select id="restoreTarget">' + existing.map(u => '<option value="' + esc(u.id) + '">' + esc(u.name) + ' \u00b7 ' + u.sessions + ' session' + (u.sessions === 1 ? '' : 's') + '</option>').join('') + '</select>'
      + '<div class="helper" style="margin-top:7px">Choose the same lifter in both lists. Only missing sessions will be added.</div></div>'
      + '<div class="cta"><button class="btn primary" id="restoreMerge" type="button">Merge</button></div>'
      + '<div class="setting" style="margin-top:6px"><label>Or keep them separate</label>'
      + '<div class="helper">Import each lifter separately. Unfinished workouts with a saved plan are available in History.</div></div>'
      + '<div class="cta"><button class="btn secondary" id="restoreAsNew" type="button">Add all as separate profiles</button>'
      + '<button class="btn secondary" id="restoreCancel" type="button">Cancel</button></div></div>';
    document.body.appendChild(modal);
    const close = () => modal.remove();
    const run = options => {
      close();
      try { restore(text, options); }
      catch (error) { say(error.message || 'That backup could not be imported.'); }
    };
    modal.querySelector('#restoreCancel').addEventListener('click', close);
    modal.addEventListener('click', event => { if (event.target === modal) close(); });
    modal.querySelector('#restoreAsNew').addEventListener('click', () => run({ mode: 'new' }));
    const from = modal.querySelector('#restoreSource'), to = modal.querySelector('#restoreTarget');
    const merge = modal.querySelector('#restoreMerge');
    if (data.users.some(u => u.id === data.activeUserId)) to.value = data.activeUserId;
    merge.disabled = !from.value;
    from.addEventListener('change', () => { merge.disabled = !from.value; });
    merge.addEventListener('click', () => {
      if (!from.value) return;
      const sourceIndex = Number(from.value), target = existing.find(u => u.id === to.value);
      if (!target || !confirm('Add missing sessions from ' + backup.users[sourceIndex].name + ' to ' + target.name + '?')) return;
      run({ mode: 'merge', targetId: target.id, sourceIndex });
    });
    return modal;
  }

  function pickFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return;
      if (file.size > MAX_BYTES) { say('That file is too large to be an Iron Six backup.'); return; }
      const reader = new FileReader();
      reader.onerror = () => say('That file could not be read.');
      reader.onload = () => {
        try { chooseMode(String(reader.result || '')); }
        catch (error) { say(error.message || 'That backup could not be imported.'); }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  function install() {
    const exportButton = document.getElementById('exportWorkoutLog');
    if (exportButton && !document.getElementById('restoreWorkoutBackup')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn secondary';
      button.id = 'restoreWorkoutBackup';
      button.textContent = 'Restore backup';
      button.addEventListener('click', pickFile);
      exportButton.after(document.createTextNode(' '), button);
    }
    // Also reachable from the account panel, which is where someone looks after signing in and
    // finding their history missing.
    const actions = document.getElementById('accountActions');
    if (actions && !document.getElementById('accountRestoreBackup')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn secondary';
      button.id = 'accountRestoreBackup';
      button.textContent = 'Restore from backup file';
      button.addEventListener('click', pickFile);
      document.getElementById('accountImport')?.after(button) || actions.appendChild(button);
    }
  }

  const baseRenderAll = window.renderAll;
  if (typeof baseRenderAll === 'function') window.renderAll = function () { baseRenderAll(); install(); };
  install();
  addEventListener('load', install);
  setTimeout(install, 1500);

  window.IronSixBackupRestore = { readBackup, restore, mergeInto, sessionKey, chooseMode, pickFile, install };
})();
