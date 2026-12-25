const TARGET = 'https://mafia-overlay.onrender.com';
async function ping() {
  const t0 = Date.now();
  try {
    const r = await fetch(TARGET + '/admin/login.html', { method: 'HEAD' });
    console.log(`[keepalive] ${new Date().toISOString()} -> HTTP ${r.status} (${Date.now() - t0} ms)`);
  } catch (e) {
    console.error(`[keepalive] ${new Date().toISOString()} -> FAIL: ${e.message}`);
  }
}
ping();
setInterval(ping, 4 * 60 * 1000);
