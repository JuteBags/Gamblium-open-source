import assert from "node:assert/strict";
import { test } from "node:test";
import { STREAMS_KEPT, addStream, isStreamUrl, streamCandidates } from "./streams.js";

test("a stream playlist is told by its path, not its query", () => {
  assert.equal(isStreamUrl("https://cdn.example/v/master.m3u8?token=abc"), true);
  assert.equal(isStreamUrl("https://cdn.example/v/manifest.mpd"), true);
  assert.equal(isStreamUrl("https://cdn.example/seg-1.ts?list=x.m3u8"), false);
  assert.equal(isStreamUrl("blob:https://site.example/1234"), false);
  assert.equal(isStreamUrl("not a url"), false);
});

test("each playlist is kept once, newest last, and the list stays short", () => {
  let l = addStream([], "https://c.example/a.m3u8", 1);
  const same = addStream(l, "https://c.example/a.m3u8", 2);
  assert.equal(same, l, "a live playlist asked again changes nothing");
  for (let i = 0; i < 20; i++) l = addStream(l, `https://c.example/v${i}.m3u8`, 10 + i);
  assert.equal(l.length, STREAMS_KEPT);
  assert.equal(l.at(-1).url, "https://c.example/v19.m3u8");
  assert.deepEqual(addStream(l, "https://c.example/x.mp4", 99), l);
});

test("a DASH manifest or a master playlist is tried before per-quality playlists", () => {
  const l = [
    { url: "https://c.example/720/chunklist.m3u8", at: 1 },
    { url: "https://c.example/master.m3u8", at: 2 },
    { url: "https://c.example/1080/chunklist.m3u8", at: 3 },
    { url: "https://c.example/stream.mpd", at: 4 },
  ];
  assert.deepEqual(streamCandidates(l).map((s) => s.url), ["https://c.example/stream.mpd", "https://c.example/master.m3u8", "https://c.example/720/chunklist.m3u8"]);
  assert.deepEqual(streamCandidates([]), []);
});
