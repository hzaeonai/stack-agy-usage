import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export function resolveDevToolsPortFiles(platform = process.platform, home = os.homedir(), env = process.env) {
  const list = [];
  const push = (p) => {
    if (p && !list.includes(p)) list.push(p);
  };
  if (platform === 'darwin') {
    push(path.join(home, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort'));
    push(path.join(home, 'Library', 'Application Support', 'Antigravity - Insiders', 'DevToolsActivePort'));
    push(path.join(home, 'Library', 'Application Support', 'Antigravity IDE', 'DevToolsActivePort'));
    push(path.join(home, 'Library', 'Application Support', 'Google', 'Antigravity', 'DevToolsActivePort'));
  } else if (platform === 'win32') {
    const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    push(path.join(appData, 'Antigravity', 'DevToolsActivePort'));
    push(path.join(appData, 'Antigravity - Insiders', 'DevToolsActivePort'));
    push(path.join(appData, 'Antigravity IDE', 'DevToolsActivePort'));
  } else {
    const xdg = env.XDG_CONFIG_HOME || path.join(home, '.config');
    push(path.join(xdg, 'Antigravity', 'DevToolsActivePort'));
    push(path.join(xdg, 'antigravity', 'DevToolsActivePort'));
    push(path.join(home, '.config', 'Antigravity', 'DevToolsActivePort'));
  }
  if (env.AGY_BROWSER_ACTIVE_PORT_FILE) push(env.AGY_BROWSER_ACTIVE_PORT_FILE);
  return list.filter((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  });
}

export function httpGetLoopbackJson(port, urlPath = '/json/list', timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(port),
        path: urlPath,
        method: 'GET',
        timeout: timeoutMs,
        headers: { Host: `127.0.0.1:${port}` }
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new Error(`HTTP ${res.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
    });
    req.on('error', reject);
    req.end();
  });
}

async function discoverMacListeningPorts() {
  if (process.platform !== 'darwin') return [];
  try {
    const { stdout } = await execFileAsync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-a', '-c', 'Antigravity'], { timeout: 2000 });
    const ports = [];
    const seen = new Set();
    for (const line of String(stdout || '').split(/\r?\n/)) {
      const m = /(?:127\.0\.0\.1|\[::1\]|localhost|\*):(\d+)\s+\(LISTEN\)/i.exec(line);
      if (!m) continue;
      const n = Number.parseInt(m[1], 10);
      if (Number.isInteger(n) && n >= 1024 && n <= 65535 && !seen.has(n)) {
        seen.add(n);
        ports.push(n);
      }
    }
    return ports;
  } catch {
    return [];
  }
}

export async function findAntigravityCdpTarget(cachedPort = null) {
  const candidatePorts = [];
  const addPort = (p) => {
    const n = Number(p);
    if (Number.isInteger(n) && n >= 1024 && n <= 65535 && !candidatePorts.includes(n)) {
      candidatePorts.push(n);
    }
  };

  if (cachedPort) addPort(cachedPort);

  for (const file of resolveDevToolsPortFiles()) {
    try {
      const firstLine = fs.readFileSync(file, 'utf8').split(/\r?\n/)[0]?.trim();
      addPort(firstLine);
    } catch { /* ignore */ }
  }

  if (candidatePorts.length === 0) {
    const macPorts = await discoverMacListeningPorts();
    for (const p of macPorts) addPort(p);
  }

  for (const port of candidatePorts) {
    try {
      const targets = await httpGetLoopbackJson(port, '/json/list', 1200);
      if (!Array.isArray(targets)) continue;
      const page = targets.find((t) =>
        t?.type === 'page' &&
        typeof t.webSocketDebuggerUrl === 'string' &&
        /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(String(t.url || ''))
      ) || targets.find((t) => t?.type === 'page' && typeof t.webSocketDebuggerUrl === 'string');
      if (page) {
        return { port, target: page };
      }
    } catch { /* try next */ }
  }
  return null;
}
