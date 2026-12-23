import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaKeys, pickClicked, looksOther } from './mediapick.js';

// The post from the owner's recording: its own video, and a GIF in the post it quotes.
const items = [
  { duration: 10, thumbnail: 'https://pbs.twimg.com/amplify_video_thumb/2135608698689245184/img/JzXQu5Kbs9mred-k.jpg?name=orig' },
  { duration: 0, thumbnail: 'https://pbs.twimg.com/tweet_video_thumb/HaHsm3BbIAAof0m.jpg?name=orig' },
];
const top = mediaKeys('https://pbs.twimg.com/amplify_video_thumb/2135608698689245184/img/JzXQu5Kbs9mred-k.jpg');
const gif = mediaKeys('https://video.twimg.com/tweet_video/HaHsm3BbIAAof0m.mp4');

test('the clicked video is found by the site\'s name for it, in any order', () => {
  assert.equal(pickClicked(items, { keys: top }), 0);
  assert.equal(pickClicked(items, { keys: gif }), 1);
  assert.equal(pickClicked([...items].reverse(), { keys: top, duration: 10 }), 1);
});
test('names win over length; folders shared by both decide nothing', () => {
  const two = [{ duration: 10, ids: ['t51.2885-15', 'aaaaaaaaaa1'] }, { duration: 10, ids: ['t51.2885-15', 'bbbbbbbbbb2'] }];
  assert.equal(pickClicked(two, { keys: ['t51.2885-15', 'bbbbbbbbbb2'], duration: 10 }), 1);
  assert.equal(pickClicked(two, { keys: ['t51.2885-15'], duration: 10 }), null);
});
test('by length when only one fits, else it is asked', () => {
  assert.equal(pickClicked([{ duration: 8 }, { duration: 31.2 }], { keys: [], duration: 31 }), 1);
  assert.equal(pickClicked([{ duration: 8 }, { duration: 8.3 }], { keys: [], duration: 8 }), null);
  assert.equal(pickClicked(items, { keys: [] }), null);
});
test('a lone video of another length is said', () => {
  assert.equal(looksOther({ duration: 40 }, { keys: [], duration: 10 }), true);
  assert.equal(looksOther({ duration: 10.4 }, { keys: [], duration: 10 }), false);
  assert.equal(looksOther({ duration: 40, ids: ['abcdefghi12'] }, { keys: ['abcdefghi12'], duration: 10 }), false);
});
