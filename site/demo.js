// Starts the app. Inside the landing page's frames it shares that page's engine, so the phone and tablet see each other.
let shared = null; try { shared = parent !== window && (await parent.shiftledger); } catch {}
const engine = shared || (await import('../engine.js'));
engine.install(window, engine.request);
await import('./app.js');
