import assert from "node:assert/strict";
import test from "node:test";
import { buildCdpRequestJson, parseCdpReply, splitNulFrames } from "../src/cdp/core/framing.ts";

test("splitNulFrames handles partial chunks and multiple frames per chunk", () => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const s1 = splitNulFrames(new Uint8Array(0), enc.encode('{"id":1'));
  assert.equal(s1.frames.length, 0);
  assert.equal(dec.decode(s1.remainder), '{"id":1');

  const s2 = splitNulFrames(s1.remainder, enc.encode('}\0{"id":2}\0{"id":'));
  assert.equal(s2.frames.length, 2);
  assert.equal(dec.decode(s2.frames[0]), '{"id":1}');
  assert.equal(dec.decode(s2.frames[1]), '{"id":2}');
  assert.equal(dec.decode(s2.remainder), '{"id":');
});

test("buildCdpRequestJson and parseCdpReply preserve sessionId and errors", () => {
  const raw = buildCdpRequestJson(7, "Target.getTargets", {}, "sess-1");
  assert.deepEqual(JSON.parse(raw), {
    id: 7,
    method: "Target.getTargets",
    params: {},
    sessionId: "sess-1",
  });

  const ok = parseCdpReply('{"id":7,"result":{"ok":true}}');
  assert.deepEqual(ok, { id: 7, result: { ok: true } });

  const err = parseCdpReply('{"id":8,"error":{"code":-32000}}');
  assert.deepEqual(err, { id: 8, error: { code: -32000 } });

  assert.equal(parseCdpReply("not json"), null);
});
