/**
 * wifiName.cjs — the name of the Wi-Fi this computer is on (KaturoBot Automation's "When I'm at a
 * place" trigger: a computer has no GPS, so a place is known by its Wi-Fi, e.g. the school's).
 * Read from Windows' own `netsh wlan show interfaces`; the name stays on this computer.
 */
const { execFile } = require('child_process');

/** The connected Wi-Fi names in `netsh wlan show interfaces` output (SSID lines, not BSSID). */
function parseSsids(text) {
  const names = [];
  let connected = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    const state = /^State\s*:\s*(.+)$/i.exec(line);
    if (state) connected = /^connected$/i.test(state[1].trim());
    const ssid = /^SSID\s*:\s*(.*)$/i.exec(line);
    if (ssid && connected !== false) {
      const name = ssid[1].trim();
      if (name && !names.includes(name)) names.push(name.slice(0, 64));
    }
  }
  return names;
}

/** → { names: [string], ok: boolean } (ok false: Windows did not say; nothing is decided then). */
function getWifiNames() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ names: [], ok: false });
    execFile('netsh', ['wlan', 'show', 'interfaces'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      if (err) return resolve({ names: [], ok: false });
      resolve({ names: parseSsids(stdout), ok: true });
    });
  });
}

module.exports = { parseSsids, getWifiNames };
