import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';

const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 6, rejectUnauthorized: false });
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 6 });

function isPidAlive(pid) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 0) return false;
  try {
    process.kill(num, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

/**
 * 扫描 ~/.gemini/antigravity/daemon/hub_*.json 与 ls_*.json 发现存活的 Language Server 实例。
 * 注意：绝不对外暴露或日志打印 csrfToken。
 */
export function discoverLiveDaemons(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const daemonDir = options.daemonDir || path.join(homeDir, '.gemini', 'antigravity', 'daemon');
  const results = [];
  try {
    if (!fs.existsSync(daemonDir)) return results;
    for (const name of fs.readdirSync(daemonDir)) {
      const isHub = /^hub_.*\.json$/i.test(name);
      const isLs = /^ls_.*\.json$/i.test(name);
      if (!isHub && !isLs) continue;
      const fullPath = path.join(daemonDir, name);
      try {
        const st = fs.statSync(fullPath);
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        const pid = Number(parsed?.pid);
        const csrfToken = typeof parsed?.csrfToken === 'string' ? parsed.csrfToken.trim() : '';
        if (!csrfToken || !isPidAlive(pid)) continue;
        const httpsPort = Number(parsed?.httpsPort);
        const httpPort = Number(parsed?.httpPort);
        const httpsOrigin = Number.isInteger(httpsPort) && httpsPort > 0 && httpsPort <= 65535
          ? `https://127.0.0.1:${httpsPort}`
          : null;
        const httpOrigin = Number.isInteger(httpPort) && httpPort > 0 && httpPort <= 65535
          ? `http://127.0.0.1:${httpPort}`
          : null;
        const origin = httpsOrigin || httpOrigin;
        if (!origin) continue;
        results.push({
          origin,
          httpsOrigin,
          httpOrigin,
          csrfToken,
          pid,
          kind: isHub ? 'hub' : 'ls',
          mtimeMs: Number(st.mtimeMs) || 0
        });
      } catch {
        // ignore single malformed file
      }
    }
  } catch {
    // ignore
  }
  results.sort((a, b) => (b.mtimeMs - a.mtimeMs) || ((b.kind === 'hub' ? 1 : 0) - (a.kind === 'hub' ? 1 : 0)));
  return results;
}

function normalizeOrigin(rawAddr) {
  const s = String(rawAddr || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s.replace(/\/+$/, '');
  return `http://${s.replace(/\/+$/, '')}`;
}

export function resolveCandidates(options = {}) {
  const out = [];
  const envAddr = normalizeOrigin(process.env.ANTIGRAVITY_LS_ADDRESS);
  const envCsrf = String(process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
  if (envAddr && envCsrf) {
    out.push({ origin: envAddr, csrfToken: envCsrf, source: 'env' });
  }
  const daemons = discoverLiveDaemons(options);
  for (const d of daemons) {
    if (d.httpsOrigin) out.push({ origin: d.httpsOrigin, csrfToken: d.csrfToken, source: 'daemon-https' });
    if (d.httpOrigin) out.push({ origin: d.httpOrigin, csrfToken: d.csrfToken, source: 'daemon-http' });
  }
  return out;
}

function postJsonRpc(origin, method, body, csrfToken, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const url = `${origin}/exa.language_server_pb.LanguageServerService/${method}`;
    const isHttps = url.startsWith('https:');
    const transport = isHttps ? https : http;
    const payload = JSON.stringify(body ?? {});
    const req = transport.request(
      url,
      {
        agent: isHttps ? httpsAgent : httpAgent,
        method: 'POST',
        timeout: timeoutMs,
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-codeium-csrf-token': csrfToken,
          'Content-Length': Buffer.byteLength(payload)
        }
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(text ? JSON.parse(text) : {});
            } catch (err) {
              reject(new Error(`Invalid JSON from LS (${method}): ${err.message}`));
            }
          } else {
            const err = new Error(`LS HTTP ${res.statusCode} on ${method}`);
            err.statusCode = res.statusCode;
            err.responseBody = text.slice(0, 300);
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error(`LS timeout after ${timeoutMs}ms on ${method}`));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

let cachedEndpoint = null;

export function resetEndpointCache() {
  cachedEndpoint = null;
}

/**
 * 调用本机 Antigravity LanguageServerService RPC。
 * 自动处理端口发现、HTTPS/HTTP 回退以及 401/403/断连后的端点重发现。
 */
export async function callLanguageServer(method, body = {}, options = {}) {
  if (typeof options._callRpc === 'function') {
    return options._callRpc(method, body);
  }
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 10000;

  if (cachedEndpoint) {
    try {
      return await postJsonRpc(cachedEndpoint.origin, method, body, cachedEndpoint.csrfToken, timeoutMs);
    } catch (err) {
      if (err?.statusCode === 429) throw err;
      cachedEndpoint = null;
    }
  }

  const candidates = resolveCandidates(options);
  if (!candidates.length) {
    const err = new Error('未检测到运行中的 Antigravity Language Server');
    err.code = 'LS_UNAVAILABLE';
    throw err;
  }

  let lastErr = null;
  for (const cand of candidates) {
    try {
      const res = await postJsonRpc(cand.origin, method, body, cand.csrfToken, timeoutMs);
      cachedEndpoint = cand;
      return res;
    } catch (err) {
      lastErr = err;
      if (err?.statusCode === 429) throw err;
    }
  }
  throw lastErr || new Error('Language Server 调用失败');
}
