/* The journal now saves unfinished sets, revisions, and completed sessions alike. */
(() => {
  window.IronSixCloudHistory={syncHistory:()=>window.IronSixCloud?.syncNow(false)};
  window.IronSixJournal?.hydrated.then(()=>{
    for(const u of data.users){IronSixJournal.migrateUser(u);IronSixJournal.restore(u)}
    window.IronSixCloud?.saveLocal();renderAll();
  });
  function loadRuntimeScript(src,datasetKey,loadedFlag){
    if(window[loadedFlag]||document.querySelector(`script[data-${datasetKey}]`))return;
    const script=document.createElement('script');
    script.src=src;script.setAttribute(`data-${datasetKey}`,'true');script.async=false;
    document.body.appendChild(script);
  }
  function loadRuntimeStyle(href,datasetKey){
    if(document.querySelector(`link[data-${datasetKey}]`))return;
    const link=document.createElement('link');link.rel='stylesheet';link.href=href;link.setAttribute(`data-${datasetKey}`,'true');document.head.appendChild(link);
  }
  loadRuntimeStyle('premium-ui.css?v=4','premium-ui');
  loadRuntimeScript('coach-recovery.js?v=3','coach-recovery','__ironSixCoachRecoveryLoaded');
  loadRuntimeScript('auth-hardening.js?v=2','auth-hardening','__ironSixAuthHardened');
  loadRuntimeScript('account-polish.js?v=1','account-polish','__ironSixAccountPolish');
  loadRuntimeScript('profile-delete.js?v=3','profile-delete','__ironSixProfileDeleteLoaded');
  loadRuntimeScript('load-progression-v2.js?v=10','load-progression-v2','__ironSixLoadProgressionV2Loaded');
  loadRuntimeScript('bodyweight-load-fix.js?v=6','bodyweight-load-fix','__ironSixBodyweightLoadFix');
  loadRuntimeScript('adaptive-insights.js?v=7','adaptive-insights','__ironSixAdaptiveInsightsLoaded');
  loadRuntimeScript('trainer-intelligence-v2.js?v=7','trainer-intelligence-v2','__ironSixTrainerIntelligenceV2Loaded');
  loadRuntimeScript('program-intelligence-v3.js?v=2','program-intelligence-v3','__ironSixProgramIntelligenceV3Loaded');
  loadRuntimeScript('progress-analytics-v2.js?v=5','progress-analytics-v2','__ironSixProgressAnalyticsV2Loaded');
  loadRuntimeScript('session-adaptation-v3.js?v=6','session-adaptation-v3','__ironSixSessionAdaptationV3Loaded');
  loadRuntimeScript('media-experience-v2.js?v=3','media-experience-v2','__ironSixMediaExperienceV2Loaded');
  loadRuntimeScript('music-originals.js?v=1','music-originals','__ironSixMusicOriginalsLoaded');
  loadRuntimeScript('music.js?v=2','music','__ironSixMusicLoaded');
  loadRuntimeScript('session-resume.js?v=2','session-resume','__ironSixSessionResumeLoaded');
  loadRuntimeScript('accent-theme.js?v=2','accent-theme','__ironSixAccentThemeLoaded');
  loadRuntimeScript('active-workout-clean.js?v=5','active-workout-clean','__ironSixActiveWorkoutCleanLoaded');
  loadRuntimeScript('set-coach-feedback.js?v=5','set-coach-feedback','__ironSixSetCoachFeedbackLoaded');
  loadRuntimeScript('iron-marks-engine.js?v=3','iron-marks-engine','IronSixMarksEngine');
  loadRuntimeScript('iron-marks.js?v=4','iron-marks','__ironSixMarksLoaded');
  loadRuntimeScript('workout-difficulty-ui.js?v=3','workout-difficulty-ui','__ironSixDifficultyUILoaded');
})();
