const assert = require('node:assert/strict');
const fs = require('node:fs');
for(const page of ['index.html','live.html']){const html=fs.readFileSync(page,'utf8');assert(html.includes('dumbbell-weights-ui.js?v=2'));assert(html.indexOf('dumbbell-weights-ui.js')<html.indexOf('ui1.js'));assert(html.includes('id="dumbbellInventoryEditor"'));}

const required = [
  'exercise-guide.js?v=9','exercise-visuals.js?v=9','equipment-catalog.js?v=1','equipment-exercise-library.js?v=1','equipment-coverage.js?v=1','local-ai-fallback.js?v=9','coach.js?v=19','equipment-manager.js?v=3','social-auth.js?v=3','cloud-sync.js?v=20','cloud-history-sync.js?v=23','backup-restore.js?v=4','profile-delete.js?v=3','ui-shell.js?v=5','profile-menu.js?v=3','session-cards.js?v=5','onboarding.js?v=4','cardio-companion.js?v=1','app-update.js?v=2'
];
for (const page of ['index.html','live.html']) {
  const html=fs.readFileSync(page,'utf8');
  assert(html.includes('core.js?v=25'));assert(html.includes('assets/brand/logo-horizontal.png'),`${page} must carry the brand lockup`);assert(html.includes('assets/brand/icon-32.png'),`${page} must declare a favicon`);assert(html.includes('engine.js?v=26'));assert(html.includes('ui1.js?v=24'));assert(html.includes('ui3.js?v=26'));assert(html.includes('ui2.js?v=24'));
  assert(html.indexOf('history-explorer.js')>html.indexOf('ui2.js') && html.indexOf('history-explorer.js')<html.indexOf('ui3.js'));
  assert(html.indexOf('exercise-media-catalog.js?v=1')<html.indexOf('exercise-media.js?'));
  assert(html.indexOf('exercise-media.js?')<html.indexOf('ui2.js?v=24'));
  let previous=html.indexOf('ui3.js');assert.notEqual(previous,-1);
  for(const script of required){const position=html.indexOf(script);assert(position>previous,`${page} must load ${script} in order`);previous=position}
}
const ui=fs.readFileSync('ui3.js','utf8');assert(!ui.includes('loadIronSixScript'));assert(ui.includes('function chooseWorkout(key)'));assert(ui.includes('u.program.currentWorkoutKey=key'));assert(ui.includes('u.today={}'));assert(ui.includes('Finish all sets of one exercise before moving to the next'));
const visuals=fs.readFileSync('exercise-visuals.js','utf8'),guide=fs.readFileSync('exercise-guide.js','utf8'),coach=fs.readFileSync('coach.js','utf8');
// Tapping an exercise name delivers the movement card into the chat itself: one scroll, to the
// bottom, with no model request restating what the card already shows.
assert(visuals.includes('window.IronSixExerciseCard={build:renderPanel}'));
assert(!/__ironSixGuideFocus/.test(visuals)&&!/__ironSixGuideFocus/.test(coach),'no panel-focus scrolling remains');
assert(coach.includes('function showExerciseGuide'));
assert(fs.readFileSync('exercise-guide.js','utf8').includes("window.IronSixCoach?.showExerciseGuide"));assert(!visuals.includes("key==='hinge'||key==='row'||key==='rear_delt'||key==='lat_iso'"));assert(guide.indexOf("b==='arms'")<guide.indexOf("b==='curl'"));assert(coach.includes("chat.lastElementChild?.scrollIntoView({behavior:'smooth',block:'end'})"),'the chat scrolls to its newest message, nowhere else');
for(const page of ['index.html','live.html']){const html=fs.readFileSync(page,'utf8');assert(html.includes('profile-schema.js?v=4'),`${page} must load the profile schema`);assert(html.indexOf('profile-schema.js')<html.indexOf('ui1.js')&&html.indexOf('profile-schema.js')<html.indexOf('onboarding.js'),'the schema loads before the editor and the wizard')}
for(const page of ['index.html','live.html']){const html=fs.readFileSync(page,'utf8');assert(html.indexOf('session-planner.js')>html.indexOf('engine.js'));assert(html.indexOf('workout-store.js')<html.indexOf('ui2.js'));assert(html.indexOf('circuit-player.js')>html.indexOf('ui3.js'))}
const runtimes=['coach-recovery.js','auth-hardening.js','adaptive-insights.js','trainer-intelligence-v2.js','progress-analytics-v2.js','session-adaptation-v3.js','media-experience-v2.js','music-originals.js','music.js','session-resume.js','workout-difficulty-ui.js'];
const cloudHistory=fs.readFileSync('cloud-history-sync.js','utf8');for(const runtime of runtimes)assert(cloudHistory.includes(runtime),`runtime loader must request ${runtime}`);
assert(cloudHistory.indexOf('adaptive-insights.js')<cloudHistory.indexOf('progress-analytics-v2.js'));assert(cloudHistory.indexOf('progress-analytics-v2.js')<cloudHistory.indexOf('session-adaptation-v3.js'));assert(cloudHistory.indexOf('music-originals.js')<cloudHistory.indexOf('music.js'));
for(const builder of ['scripts/build-web.mjs','scripts/build-android-web.mjs']){const source=fs.readFileSync(builder,'utf8');for(const runtime of runtimes)assert(source.includes(runtime),`${builder} must package ${runtime}`)}
for(const backend of ['api/coach.js','supabase/functions/coach/index.ts']){const source=fs.readFileSync(backend,'utf8');assert(source.includes('trainingState'));assert(source.includes('setFeedback'));assert(source.includes('analytics'))}
for(const file of ['api/music.js','progress-analytics-v2.js','session-adaptation-v3.js','media-experience-v2.js'])assert(fs.existsSync(file),`${file} must ship`);
for(const file of ['backup-restore.js','profile-delete.js','profile-menu.js','session-cards.js','onboarding.js','profile-schema.js','equipment-catalog.js','equipment-exercise-library.js','equipment-coverage.js','equipment-manager.js','api/equipment-exercises.js'])assert(fs.existsSync(file),`${file} must ship`);
// The picker's promise and the generator's output come from the same two files; if the API stops
// importing them it can silently drift from what the UI told the user it would add.
const generator=fs.readFileSync('api/equipment-exercises.js','utf8');
assert(generator.includes("from '../equipment-catalog.js'"),'the generator must resolve equipment names through the shared catalogue');
assert(generator.includes("from '../equipment-exercise-library.js'"),'the generator must bound itself with the shared exercise library');
const manager=fs.readFileSync('equipment-manager.js','utf8');
assert(manager.includes('refreshEquipmentExercises'),'the picker must trigger exercise generation when equipment is added');
assert(manager.includes('Finish or reset the current workout before changing equipment'),'the picker must keep the mid-workout guard');
assert(fs.readFileSync('coach.js','utf8').includes('equipmentCoverage'),'the coach must receive measured equipment coverage');

for(const page of ['index.html','live.html']){const html=fs.readFileSync(page,'utf8');assert(html.indexOf('workout-difficulty.js?v=10')>html.indexOf('core.js?v=25'));assert(html.indexOf('workout-difficulty.js?v=10')<html.indexOf('engine.js?v=26'));assert(html.includes('session-planner.js?v=9'));assert(html.includes('workout-dispatch.js?v=8'));assert(html.includes('circuit-player.js?v=5'));}
assert(cloudHistory.indexOf('workout-difficulty-ui.js')>cloudHistory.indexOf('bodyweight-load-fix.js'),'difficulty load adjustment installs after runtime load wrappers');
