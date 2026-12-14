import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = path.resolve(__dirname, '../plugin/server/index.mjs');

function sendRpcLines(child, messages) {
  return new Promise((resolve, reject) => {
    const responses = [];
    const notifications = [];
    let buffer = '';
    const expectedCount = messages.filter((m) => m.id !== undefined).length;
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`MCP server timeout; got ${responses.length}/${expectedCount}`));
    }, 8000);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const l of lines) {
        if (!l.trim()) continue;
        const parsed = JSON.parse(l);
        if (parsed.id === undefined || parsed.id === null) {
          notifications.push(parsed);
        } else {
          responses.push(parsed);
        }
      }
      if (responses.length >= expectedCount) {
        clearTimeout(timer);
        responses.notifications = notifications;
        resolve(responses);
      }
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    for (const m of messages) {
      child.stdin.write(`${JSON.stringify(m)}\n`);
    }
  });
}

test('MCP stdio server obeys MCP App protocol and settings persistence', async () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-usage-mcp-'));
  const child = spawn(process.execPath, [SERVER_PATH, `--data-dir=${tmpData}`], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, STACK_AGY_USAGE_DISABLE_CAPSULE: '1' }
  });

  try {
    const resList = await sendRpcLines(child, [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'resources/list' },
      { jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'ui://stack-agy-usage/app.html' } },
      { jsonrpc: '2.0', id: 4, method: 'tools/list' },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'open_session_monitor', arguments: {} } },
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'open_usage_dashboard', arguments: {} } },
      {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'app_save_settings', arguments: { settings: { language: 'zh-TW', currency: 'USD', includeCli: false } } }
      },
      { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'app_get_settings', arguments: {} } },
      { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'app_get_session_snapshot', arguments: {} } },
      { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'app_save_settings', arguments: { settings: { language: 'en' } } } },
      { jsonrpc: '2.0', id: 11, method: 'tools/list' }
    ]);

    const byId = Object.fromEntries(resList.map((r) => [r.id, r.result]));
    assert.ok(byId[1].capabilities.resources);
    assert.equal(byId[1].capabilities.tools.listChanged, true);
    assert.equal(byId[2].resources[0].mimeType, 'text/html;profile=mcp-app');
    assert.equal(byId[3].contents[0].mimeType, 'text/html;profile=mcp-app');
    assert.ok(byId[3].contents[0].text.length > 50);

    const tools = byId[4].tools;
    const sessionTool = tools.find((t) => t.name === 'open_session_monitor');
    const dashTool = tools.find((t) => t.name === 'open_usage_dashboard');
    assert.equal(sessionTool._meta['com.google.antigravity/ui'].entrypoints[0].type, 'aux_pane');
    assert.equal(dashTool._meta['com.google.antigravity/ui'].entrypoints[0].type, 'global');

    assert.equal(byId[5].structuredContent.initialView, 'session');
    assert.equal(byId[6].structuredContent.initialView, 'dashboard');
    assert.equal(byId[7].structuredContent.settings.language, 'zh-TW');
    assert.equal(byId[7].structuredContent.settings.currency, 'USD');
    assert.equal(byId[8].structuredContent.settings.language, 'zh-TW');
    assert.equal(byId[8].structuredContent.settings.includeCli, false);
    assert.ok(byId[9].structuredContent);

    assert.equal(byId[10].structuredContent.settings.language, 'en');
    const enTools = byId[11].tools;
    const enDash = enTools.find((t) => t.name === 'open_usage_dashboard');
    const enSess = enTools.find((t) => t.name === 'open_session_monitor');
    assert.equal(enDash._meta['com.google.antigravity/ui'].entrypoints[0].title, 'Usage');
    assert.equal(enSess._meta['com.google.antigravity/ui'].entrypoints[0].title, 'Session Context');
    assert.ok(resList.notifications.some((n) => n.method === 'notifications/tools/list_changed'));
  } finally {
    child.kill();
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

test('MCP stdio server starts properly when launched through a symlink path', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-usage-symlink-'));
  const linkPath = path.join(tmpDir, 'index-link.mjs');
  const tmpData = path.join(tmpDir, 'data');
  fs.symlinkSync(SERVER_PATH, linkPath);

  const child = spawn(process.execPath, [linkPath, `--data-dir=${tmpData}`], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, STACK_AGY_USAGE_DISABLE_CAPSULE: '1' }
  });

  try {
    const resList = await sendRpcLines(child, [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      { jsonrpc: '2.0', id: 2, method: 'resources/templates/list' },
      { jsonrpc: '2.0', id: 3, method: 'prompts/list' }
    ]);
    const byId = Object.fromEntries(resList.map((r) => [r.id, r.result]));
    assert.equal(byId[1].serverInfo.name, 'stack-agy-usage');
    assert.deepEqual(byId[2].resourceTemplates, []);
    assert.deepEqual(byId[3].prompts, []);
  } finally {
    child.kill();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
