// Each frame is the real app at a device's true pixel size, scaled only to fit this window.
const figs = [...document.querySelectorAll('figure')].map((el) => ({ el, view: el.dataset.view, id: +el.dataset.doctor, w: +el.dataset.w, h: +el.dataset.h, frame: el.querySelector('iframe'), box: el.querySelector('.fit-box'), label: el.querySelector('span') }));
const app = document.body.dataset.app;
const room = () => innerHeight - 100;
function fit() {
  const stacked = innerWidth < 760, wide = figs.reduce((a, f) => a + f.w, 0), s = Math.min(1, room() / Math.max(...figs.map((f) => f.h)), (innerWidth - 150) / wide);
  for (const f of figs) {
    // The phone may be drawn larger than the tablet's scale so its text stays readable.
    const k = stacked ? Math.min(1, (innerWidth - 60) / f.w) : f.view === 'phone' ? Math.min(1, room() / f.h, (innerWidth - 150 - figs[1].w * s) / f.w) : s;
    Object.assign(f.frame.style, { width: f.w + 'px', height: f.h + 'px', transform: `scale(${k})` }); Object.assign(f.box.style, { width: f.w * k + 'px', height: f.h * k + 'px' });
    f.label.textContent = `${f.w} × ${f.h}${k < 0.995 ? `, shown at ${Math.round(k * 100)}%` : ''}`;
  }
}
for (const f of figs) f.el.querySelector('button').onclick = () => { [f.w, f.h] = [f.h, f.w]; fit(); };
addEventListener('resize', fit); fit();
await Promise.all(figs.map(async (f) => {
  const head = { 'x-app': '1', 'x-view': f.view, 'content-type': 'application/json' }, me = await (await fetch(app + 'api/me', { headers: head })).json();
  if (!me.me) await fetch(app + 'api/demo/as', { method: 'POST', headers: head, body: JSON.stringify({ id: f.id }) });
  f.frame.src = app + '?view=' + f.view;
}));
