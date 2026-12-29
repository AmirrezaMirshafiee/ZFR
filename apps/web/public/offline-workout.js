(() => {
  const key = 'zfr-workout-v1';
  const remove = document.querySelector('#remove');
  const sessions = document.querySelector('#sessions');
  const reset = () => {
    sessions.replaceChildren();
    document.querySelector('h1').textContent = 'یک توقف کوتاه';
    document.querySelector('#info').textContent = 'اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.';
    remove.hidden = true;
  };
  remove.onclick = () => {
    localStorage.removeItem(key);
    reset();
  };
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === key) reset();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) window.location.reload();
  });
  if (!(location.pathname === '/' || /^\/student(?:\/|$)/.test(location.pathname))) return;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!saved) return;
    if (!Number.isFinite(saved.until) || saved.until <= Date.now()) {
      localStorage.removeItem(key);
      return;
    }
    document.querySelector('h1').textContent = saved.title;
    document.querySelector('#info').textContent =
      'نسخه ذخیره‌شده روی این دستگاه · برای دریافت آخرین تغییرات به اینترنت وصل شوید.';
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const selected = Math.max(
      0,
      saved.days.findIndex((day) => day.date === today),
    );
    function append(parent, tag, text) {
      const el = document.createElement(tag);
      el.textContent = text;
      parent.append(el);
      return el;
    }
    saved.days.forEach((day, i) => {
      const card = append(sessions, 'details', '');
      card.open = i === selected;
      append(card, 'summary', day.title + (day.caption ? ' · ' + day.caption : ''));
      if (day.rest) append(card, 'p', 'روز استراحت');
      if (day.note) append(card, 'p', day.note);
      const list = append(card, 'ol', '');
      day.lines.forEach((line) => append(list, 'li', line));
    });
    remove.hidden = false;
    setTimeout(() => {
      if (localStorage.getItem(key) === JSON.stringify(saved)) localStorage.removeItem(key);
      reset();
    }, saved.until - Date.now());
  } catch {
    reset();
  }
})();
