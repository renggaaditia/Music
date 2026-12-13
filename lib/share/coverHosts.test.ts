import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedCoverUrl } from './coverHosts';

test('cover route accepts only https covers on the YouTube image hosts', () => {
  assert.ok(allowedCoverUrl('https://lh3.googleusercontent.com/abc=w544-h544'));
  assert.ok(allowedCoverUrl('https://i.ytimg.com/vi/x/hqdefault.jpg'));
  assert.equal(allowedCoverUrl('http://i.ytimg.com/vi/x/hqdefault.jpg'), null);
  assert.equal(allowedCoverUrl('https://evil.example.com/a.jpg'), null);
  assert.equal(allowedCoverUrl('https://i.ytimg.com.evil.com/a.jpg'), null);
  assert.equal(allowedCoverUrl('https://user:pw@i.ytimg.com/a.jpg'), null);
  assert.equal(allowedCoverUrl('https://i.ytimg.com:8443/a.jpg'), null);
  assert.equal(allowedCoverUrl('https://169.254.169.254/latest'), null);
  assert.equal(allowedCoverUrl('not a url'), null);
  assert.equal(allowedCoverUrl(null), null);
});
