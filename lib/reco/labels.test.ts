import test from 'node:test';
import assert from 'node:assert/strict';
import { labelTag, moodTag, vibeTag } from './labels';

test('genre cards get a vibe label and moods get a mood label', () => {
  assert.equal(vibeTag('hiphop'), 'vibe:hiphop');
  assert.equal(moodTag('relax'), 'mood:relax');
});

test('an id that names a genre card gets its vibe label wherever it is found', () => {
  for (const id of ['hiphop', 'pop', 'chill', 'electronic', 'rnb', 'party']) assert.equal(labelTag(id), `vibe:${id}`);
});

test('any other id is a mood', () => {
  for (const id of ['relax', 'energize', 'focus', 'workout', 'commute', 'sad', 'indo', 'acoustic', 'jpop', 'drive']) {
    assert.equal(labelTag(id), `mood:${id}`);
  }
});
