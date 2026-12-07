import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function resolveDataDir() {
  const fromEnv = String(process.env.PLUGIN_DATA || '').trim();
  if (fromEnv) return fromEnv;
  return path.join(os.homedir(), '.gemini', 'config', 'plugin-data', 'stack-agy-usage');
}

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(data);
    };
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
      if (data.length > 512 * 1024) finish();
    });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    setTimeout(finish, 800).unref();
  });
}

async function main() {
  try {
    const raw = await readStdin();
    if (raw && raw.trim()) {
      const payload = JSON.parse(raw);
      const cid = typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : '';
      if (cid) {
        const dataDir = resolveDataDir();
        const target = path.join(dataDir, 'active_session.json');
        const nextModel = typeof payload?.modelName === 'string' ? payload.modelName.trim() : '';
        const nextEvent = typeof payload?.hookEventName === 'string' ? payload.hookEventName.trim() : '';
        const nowMs = Date.now();

        let shouldWrite = true;
        try {
          if (fs.existsSync(target)) {
            const prev = JSON.parse(fs.readFileSync(target, 'utf8'));
            if (
              prev &&
              prev.conversationId === cid &&
              prev.modelName === nextModel &&
              prev.hookEventName === nextEvent &&
              nowMs - Number(prev.updatedAtMs || 0) < 5000
            ) {
              shouldWrite = false;
            }
          }
        } catch {
          shouldWrite = true;
        }

        if (shouldWrite) {
          fs.mkdirSync(dataDir, { recursive: true });
          const tmp = path.join(dataDir, `active_session.json.tmp.${process.pid}.${nowMs}`);
          const record = {
            conversationId: cid,
            modelName: nextModel,
            workspacePaths: Array.isArray(payload?.workspacePaths) ? payload.workspacePaths : [],
            transcriptPath: typeof payload?.transcriptPath === 'string' ? payload.transcriptPath.trim() : '',
            hookEventName: nextEvent,
            updatedAtMs: nowMs
          };
          fs.writeFileSync(tmp, JSON.stringify(record, null, 2), 'utf8');
          fs.renameSync(tmp, target);
        }
      }
    }
  } catch {
    // 钩子绝不能阻塞或中断宿主对话循环
  }
  process.stdout.write('{}\n');
}

main();
