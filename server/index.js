import { app } from './app.js';
import { tick } from './duties.js';
import { deliver } from './notify.js';
import { db } from './db.js';
import { backup } from './backup.js';

const beat = () => { try { tick(); } catch (e) { console.error('tick failed', e); } deliver().catch((e) => console.error('delivery failed', e)); };
const copy = () => process.env.DEMO === '1' || backup().then((f) => f && console.log('Backup saved:', f), (e) => console.error('BACKUP FAILED', e));
beat(); copy();
const timers = [setInterval(beat, 10e3), setInterval(copy, 3600e3)];
const port = Number(process.env.PORT) || 3000, host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
const server = app.listen(port, host, (err) => { if (err) { console.error(err.message); process.exit(1); } console.log(`ShiftLedger is running at http://localhost:${port}${process.env.DEMO === '1' ? '  (demo data, resets on restart)' : ''}`); });
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { timers.forEach(clearInterval); server.close(); server.closeAllConnections(); db.close(); process.exit(0); });
