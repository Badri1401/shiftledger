// Runs before the first paint, so someone in dark mode never sees a white flash. A plain script, because modules load too late.
(() => {
  const KEY = 'shiftledger-theme', os = matchMedia('(prefers-color-scheme: dark)');
  let choice = 'system'; try { choice = localStorage.getItem(KEY) || 'system'; } catch {}
  const apply = () => {
    const dark = choice === 'dark' || (choice === 'system' && os.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0F1622' : '#F6F8FA');
    dispatchEvent(new Event('themechange'));
  };
  window.theme = { get choice() { return choice; }, get dark() { return document.documentElement.dataset.theme === 'dark'; }, set(v) { choice = v; try { localStorage.setItem(KEY, v); } catch {} apply(); } };
  os.addEventListener('change', apply);
  addEventListener('storage', (e) => { if (e.key === KEY) { choice = e.newValue || 'system'; apply(); } }); // another tab, or the frame next door
  apply();
})();
