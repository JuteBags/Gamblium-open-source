// Pictures of a page to a WebM video (offscreen document; ../agentnet.js sends them while an agent
// records). A worker has no video encoder, a page has. Frames are encoded as they come, so only the
// small encoded ones are kept.
import { webm } from '../webm.js';
import { bytesBase64 } from '../agentformats.js';

let job = null;

function start({ width, height }) {
  const j = { width, height, frames: [], error: null, lastKey: -Infinity, last: 0, busy: Promise.resolve() };
  j.encoder = new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      j.frames.push({ data, ms: Math.round(chunk.timestamp / 1000), key: chunk.type === 'key' });
    },
    error: (e) => { j.error = String(e.message || e); },
  });
  j.encoder.configure({ codec: 'vp8', width, height, bitrate: Math.min(6e6, Math.max(8e5, width * height * 2)) });
  j.canvas = new OffscreenCanvas(width, height);
  job = j;
}

async function add(j, { dataUrl, ms }) {
  const img = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const g = j.canvas.getContext('2d');
  // The whole picture in the frame, whatever the page's shape at this moment.
  const k = Math.min(j.width / img.width, j.height / img.height);
  const [w, h] = [Math.round(img.width * k), Math.round(img.height * k)];
  g.fillStyle = '#000';
  g.fillRect(0, 0, j.width, j.height);
  g.drawImage(img, Math.round((j.width - w) / 2), Math.round((j.height - h) / 2), w, h);
  img.close();
  const frame = new VideoFrame(j.canvas, { timestamp: Math.round(ms * 1000) });
  const keyFrame = ms - j.lastKey >= 4000;
  if (keyFrame) j.lastKey = ms;
  j.last = ms;
  j.encoder.encode(frame, { keyFrame });
  frame.close();
}

async function finish(j, ms) {
  await j.busy;
  await j.encoder.flush();
  j.encoder.close();
  if (j.error) throw new Error(j.error);
  const file = webm({ width: j.width, height: j.height, frames: j.frames, ms: Math.max(ms, j.last + 1) });
  return { ok: true, frames: j.frames.length, bytes: file.length, data: bytesBase64(file) };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'agent-video' || sender.id !== chrome.runtime.id || sender.tab) return;
  const fail = (e) => reply({ ok: false, error: String(e?.message || e) });
  try {
    if (msg.do === 'start') {
      if (job?.encoder.state === 'configured') job.encoder.close();
      start(msg);
      reply({ ok: true });
    } else if (!job) {
      fail('no video is being made');
    } else if (msg.do === 'frame') {
      const j = job;
      j.busy = j.busy.then(() => add(j, msg)).catch((e) => { j.error = String(e.message || e); });
      j.busy.then(() => reply({ ok: !j.error, error: j.error }));
      return true;
    } else if (msg.do === 'finish') {
      const j = job;
      job = null;
      finish(j, msg.ms).then(reply, fail);
      return true;
    }
  } catch (e) {
    fail(e);
  }
});
