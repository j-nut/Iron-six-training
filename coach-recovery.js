/* Recovery layer: conversation continuity, retry controls, and coach chat navigation. */
(() => {
  if (window.__ironSixCoachRecoveryLoaded) return;
  window.__ironSixCoachRecoveryLoaded = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
      const parsed = new URL(url, location.href);
      if (parsed.pathname === '/api/coach' && String(options.method || 'GET').toUpperCase() === 'POST' && typeof options.body === 'string') {
        const body = JSON.parse(options.body);
        const user = typeof activeUser === 'function' ? activeUser() : null;
        const history = Array.isArray(user?.coachMessages) ? user.coachMessages : [];
        body.conversation = history.slice(-14).map(message => ({
          role: message?.role === 'assistant' ? 'assistant' : 'user',
          text: String(message?.text || '').slice(0, 1600)
        })).filter(message => message.text);
        options = { ...options, body: JSON.stringify(body) };
      }
    } catch (_) {}
    return originalFetch(input, options);
  };

  function installNavigation() {
    const coach = document.getElementById('coach');
    const chat = document.getElementById('coachChat');
    if (!coach || !chat || document.getElementById('coachJumpControls')) return;
    const controls = document.createElement('div');
    controls.id = 'coachJumpControls';
    controls.setAttribute('aria-label', 'Coach chat navigation');
    controls.innerHTML = '<button type="button" id="coachJumpTop" aria-label="Go to top of coach chat">↑ Top</button><button type="button" id="coachJumpLatest" aria-label="Go to latest coach message">↓ Latest</button>';
    controls.hidden = true;
    chat.after(controls);
    const jump = top => {
      const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
      chat.scrollTo({top, behavior});
    };
    controls.querySelector('#coachJumpTop').onclick = () => jump(0);
    controls.querySelector('#coachJumpLatest').onclick = () => jump(chat.scrollHeight);
    function update() {
      controls.hidden = chat.scrollHeight <= chat.clientHeight + 1;
    }
    new MutationObserver(update).observe(chat, { childList:true, subtree:true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(update).observe(chat);
    chat.addEventListener('load', update, true);
    update();
    const style = document.createElement('style');
    style.textContent = `
      #coachJumpControls:not([hidden]){display:flex;justify-content:flex-end;gap:8px;margin:8px 0}
      #coachJumpControls button{border:1px solid var(--line);background:var(--surface2);color:var(--text);border-radius:4px 12px;font-weight:700;font-size:13px;padding:8px 14px;min-height:44px;cursor:pointer}
    `;
    document.head.appendChild(style);
  }

  function addRetryButtons() {
    const chat = document.getElementById('coachChat');
    if (!chat) return;
    const messages = [...chat.querySelectorAll('.coach-msg.assistant')];
    for (const box of messages) {
      if (box.querySelector('.coach-retry')) continue;
      const text = box.textContent || '';
      if (!/^Coach is unavailable:/i.test(text)) continue;
      const user = typeof activeUser === 'function' ? activeUser() : null;
      const history = Array.isArray(user?.coachMessages) ? user.coachMessages : [];
      const errorIndex = history.map(x => x?.text || '').lastIndexOf(text.replace(/Retry$/, '').trim());
      let prompt = '';
      for (let i = (errorIndex >= 0 ? errorIndex : history.length) - 1; i >= 0; i--) {
        if (history[i]?.role === 'user' && history[i]?.text) { prompt = history[i].text; break; }
      }
      if (!prompt) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn secondary coach-retry';
      button.textContent = 'Retry';
      button.style.marginTop = '10px';
      button.onclick = () => {
        const input = document.getElementById('coachInput');
        const form = document.getElementById('coachForm');
        if (!input || !form) return;
        input.value = prompt;
        form.requestSubmit();
      };
      box.appendChild(button);
    }
  }

  function install() {
    installNavigation();
    addRetryButtons();
    const chat = document.getElementById('coachChat');
    if (chat && !chat.__ironSixRecoveryObserver) {
      const observer = new MutationObserver(addRetryButtons);
      observer.observe(chat, { childList: true, subtree: true });
      chat.__ironSixRecoveryObserver = observer;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
  setTimeout(install, 0);
})();
