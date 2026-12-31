// Phones get a picture and a link. Wider screens get two live devices sharing one engine.
if (matchMedia('(min-width:760px)').matches) {
  window.shiftledger = import('./engine.js');
  try { const e = await window.shiftledger; e.install(window, e.request); await import('./preview.js'); document.body.classList.add('ready'); }
  catch (x) { console.error(x); document.getElementById('state').textContent = 'The live preview couldn’t start in this browser. Open the demo instead.'; }
}
