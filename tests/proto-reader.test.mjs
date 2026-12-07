import test from 'node:test';
import assert from 'node:assert/strict';
import { extractStepMetaFromGenMetadataBlob } from '../plugin/server/proto-reader.mjs';

function encodeVarint(val) {
  const bytes = [];
  let v = BigInt(val);
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v));
  return Buffer.from(bytes);
}

function pbFieldVarint(fieldNum, val) {
  return Buffer.concat([encodeVarint(fieldNum * 8), encodeVarint(val)]);
}

function pbFieldBytes(fieldNum, buf) {
  const data = typeof buf === 'string' ? Buffer.from(buf, 'utf8') : buf;
  return Buffer.concat([encodeVarint(fieldNum * 8 + 2), encodeVarint(data.length), data]);
}

test('extractStepMetaFromGenMetadataBlob parses usage, context, ttft, streaming and modelLabel', () => {
  const usageBuf = Buffer.concat([
    pbFieldVarint(2, 12000),
    pbFieldVarint(3, 850),
    pbFieldVarint(5, 45000),
    pbFieldBytes(7, 'resp_abc_123'),
    pbFieldVarint(9, 300),
    pbFieldVarint(10, 550)
  ]);

  const ctxGroupBuf = Buffer.concat([
    pbFieldBytes(1, 'System & Rules'),
    pbFieldVarint(4, 15000)
  ]);
  const ctxBreakdownBuf = pbFieldBytes(1, ctxGroupBuf);
  const ctxMetaBuf = Buffer.concat([
    pbFieldVarint(1, 57850),
    pbFieldVarint(4, 256000),
    pbFieldBytes(3, ctxBreakdownBuf)
  ]);
  const chatStartBuf = pbFieldBytes(10, ctxMetaBuf);

  const ttftDur = Buffer.concat([pbFieldVarint(1, 1), pbFieldVarint(2, 250_000_000)]);
  const streamDur = Buffer.concat([pbFieldVarint(1, 4), pbFieldVarint(2, 500_000_000)]);

  const chatModelBuf = Buffer.concat([
    pbFieldBytes(4, usageBuf),
    pbFieldBytes(9, chatStartBuf),
    pbFieldBytes(11, ttftDur),
    pbFieldBytes(12, streamDur),
    pbFieldBytes(19, 'model_placeholder_m532'),
    pbFieldBytes(21, 'Gemini 4 Neon (High)')
  ]);

  const blob = Buffer.concat([
    pbFieldBytes(1, chatModelBuf),
    pbFieldVarint(2, 7)
  ]);

  const parsed = extractStepMetaFromGenMetadataBlob(blob);
  assert.equal(parsed.length, 1);
  const item = parsed[0];
  assert.equal(item.stepIndex, 7);
  assert.equal(item.model, 'Gemini 4 Neon (High)');
  assert.equal(item.responseId, 'resp_abc_123');
  assert.equal(item.ttftSec, 1.25);
  assert.equal(item.streamingSec, 4.5);
  assert.deepEqual(item.usage, {
    inputTokens: 12000,
    outputTokens: 850,
    cacheReadTokens: 45000,
    thinkingTokens: 300,
    responseTokens: 550
  });
  assert.equal(item.context.usedTokens, 57850);
  assert.equal(item.context.maxTokens, 256000);
  assert.equal(item.context.groups[0].label, 'System & Rules');
  assert.equal(item.context.groups[0].tokens, 15000);
});

test('generator metadata preserves missing cache usage separately from explicit zero', () => {
  function parse(cacheFields) {
    const usage = Buffer.concat([pbFieldVarint(2, 12000), ...cacheFields]);
    const chatModel = pbFieldBytes(4, usage);
    return extractStepMetaFromGenMetadataBlob(
      Buffer.concat([pbFieldBytes(1, chatModel), pbFieldVarint(2, 1)])
    )[0].usage;
  }
  assert.equal(parse([]).cacheReadTokens, null);
  assert.equal(parse([]).outputTokens, null);
  assert.equal(parse([pbFieldVarint(5, 0)]).cacheReadTokens, 0);
});
