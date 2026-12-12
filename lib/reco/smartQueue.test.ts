import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RECO_CONFIG } from './config';
import { buildProfile } from './profile';
import { pickRecommendations, type SmartQueueInput } from './smartQueue';
import type { Rng } from './shuffle';
import { buildMeta } from './trackCache';
import type { ActivityEvent, TrackMeta } from './types';
import type { PlayEvent, Track } from '@/lib/metrolist/types';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse('2026-12-13T00:00:00Z');

function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function track(id: string, artist: string, title = `Song ${id}`, type: Track['type'] = 'SONG'): Track {
  return { videoId: id, title, artist, artists: [{ artistId: null, name: artist }], duration: 200, thumbnail: '', type };
}

const artistKey = (artist: string) => `name:${artist.toLowerCase()}`;
const ids = (list: readonly { track: Track }[]) => list.map((p) => p.track.videoId);

function input(over: Partial<SmartQueueInput> = {}): SmartQueueInput {
  return {
    now: NOW,
    current: null,
    queue: [],
    radios: [],
    pool: [],
    metaOf: (t) => buildMeta(t, NOW),
    profile: buildProfile([]),
    history: [],
    lately: [],
    hideVideos: false,
    rng: seeded(1),
    ...over,
  };
}

function played(t: Track, minutesAgo: number): PlayEvent {
  const at = NOW - minutesAgo * MINUTE;
  return { track: t, playCount: 1, lastPlayedAt: at, firstPlayedAt: at };
}

/** 8 finished plays each of an old song by each of these artists, three days ago. */
function lovedProfile(artists: string[]) {
  const events: ActivityEvent[] = [];
  artists.forEach((artist, i) => {
    for (let k = 0; k < 8; k++) {
      events.push({ t: NOW - 3 * 24 * HOUR + (i * 8 + k) * 1000, type: 'complete', v: `old_${i}`, a: [artistKey(artist)] });
    }
  });
  return buildProfile(events);
}

const radioOf = (seed: Track, n: number, prefix = 'r', artists = n): Track[] =>
  Array.from({ length: n }, (_, i) => track(`${prefix}${i}`, `${prefix} artist ${i % artists}`));

/* ---- what may be added ------------------------------------------------------ */

test('adds ten songs from the radio, each once', () => {
  const now = track('now', 'Playing Artist');
  const list = radioOf(now, 30);
  const out = pickRecommendations(input({ current: now, queue: [now], radios: [{ seed: now, tracks: list }] }));
  assert.equal(out.picks.length, 10);
  assert.equal(new Set(ids(out.picks)).size, 10);
  const known = new Set(ids(list.map((t) => ({ track: t }))));
  for (const id of ids(out.picks)) assert.ok(known.has(id), id);
  assert.deepEqual(out.counts, { candidates: 30, screened: 30, picked: 10 });
  assert.ok(out.picks.every((p) => p.origin === 'radio'));
});

test('leaves out what is in the queue and other versions of it', () => {
  const now = track('now', 'Band A', 'Moonlight');
  const queued = track('q1', 'Band B', 'Harbour Lights');
  const same = track('x1', 'Band A', 'Moonlight - Live');
  const sped = track('x2', 'Fast Edits', 'Moonlight (Sped Up)');
  const again = track('q1', 'Band B', 'Harbour Lights');
  const version = track('x3', 'Band B', 'Harbour Lights (Remix)');
  const fine = radioOf(now, 12);
  const out = pickRecommendations(
    input({ current: now, queue: [now, queued], radios: [{ seed: now, tracks: [same, sped, again, version, ...fine] }] })
  );
  const picked = new Set(ids(out.picks));
  for (const id of ['x1', 'x2', 'q1', 'x3']) assert.ok(!picked.has(id), id);
  assert.equal(out.picks.length, 10);
});

test('leaves out songs played or skipped lately', () => {
  const now = track('now', 'Playing Artist');
  const heard = track('heard', 'Heard Band');
  const skipped = track('skipped', 'Skipped Band');
  const profile = buildProfile([{ t: NOW - HOUR, type: 'skip', v: 'skipped', a: [artistKey('Skipped Band')] }]);
  const fine = radioOf(now, 14);
  const out = pickRecommendations(
    input({
      current: now,
      queue: [now],
      radios: [{ seed: now, tracks: [heard, skipped, ...fine] }],
      history: [played(heard, 20)],
      profile,
    })
  );
  const picked = new Set(ids(out.picks));
  assert.ok(!picked.has('heard'));
  assert.ok(!picked.has('skipped'));
  assert.equal(out.counts.screened, 14);
});

test('hides videos only when asked to', () => {
  const now = track('now', 'Playing Artist');
  const videos = Array.from({ length: 6 }, (_, i) => track(`v${i}`, `Video Artist ${i}`, `Clip ${i}`, 'VIDEO'));
  const songs = radioOf(now, 6, 's');
  const radios = [{ seed: now, tracks: [...videos, ...songs] }];
  const hidden = pickRecommendations(input({ current: now, queue: [now], radios, hideVideos: true }));
  assert.ok(!ids(hidden.picks).some((id) => id.startsWith('v')));
  assert.equal(hidden.picks.length, 6);
  const shown = pickRecommendations(input({ current: now, queue: [now], radios, hideVideos: false }));
  assert.ok(ids(shown.picks).some((id) => id.startsWith('v')));
});

test('lets older songs back in when the radio would otherwise run dry', () => {
  const now = track('now', 'Playing Artist');
  const list = radioOf(now, 6);
  const out = pickRecommendations(
    input({ current: now, queue: [now], radios: [{ seed: now, tracks: list }], history: list.map((t, i) => played(t, 30 + i)) })
  );
  assert.ok(out.picks.length >= 3, String(out.picks.length));
});

test('only one version of a song is added', () => {
  const now = track('now', 'Playing Artist');
  const a = track('a1', 'Duo', 'Blue Hour');
  const b = track('a2', 'Duo', 'Blue Hour (Official Video)', 'VIDEO');
  const c = track('a3', 'Other Duo', 'Blue Hour (Sped Up)');
  const out = pickRecommendations(input({ current: now, queue: [now], radios: [{ seed: now, tracks: [a, b, c, ...radioOf(now, 12)] }] }));
  const blue = ids(out.picks).filter((id) => ['a1', 'a2', 'a3'].includes(id));
  assert.ok(blue.length <= 1, blue.join(','));
});

/* ---- taste ------------------------------------------------------------------ */

test('songs by loved artists are chosen first', () => {
  const lovedNames = ['Loved 0', 'Loved 1', 'Loved 2', 'Loved 3'];
  const profile = lovedProfile(lovedNames);
  const now = track('now', 'Playing Artist');
  const loved = lovedNames.map((name, i) => track(`l${i}`, name));
  const others = Array.from({ length: 20 }, (_, i) => track(`o${i}`, `Other ${i}`));
  let withAll = 0;
  let strangers = 0;
  const runs = 100;
  for (let seed = 1; seed <= runs; seed++) {
    const out = pickRecommendations(
      input({ current: now, queue: [now], radios: [{ seed: now, tracks: [...others, ...loved] }], profile, rng: seeded(seed) })
    );
    const picked = ids(out.picks);
    if (loved.every((t) => picked.includes(t.videoId))) withAll++;
    strangers += picked.filter((id) => id.startsWith('o')).length;
  }
  assert.ok(withAll >= runs * 0.9, `all four loved songs in ${withAll} of ${runs} runs`);
  assert.ok(strangers / runs <= 6.2, `about ${(strangers / runs).toFixed(1)} songs by strangers per run`);
});

test('songs seen with the playing track in radio lists come first', () => {
  const now = track('now', 'Playing Artist');
  const near = Array.from({ length: 5 }, (_, i) => track(`n${i}`, `Near ${i}`));
  const far = Array.from({ length: 20 }, (_, i) => track(`f${i}`, `Far ${i}`));
  const metas = new Map<string, TrackMeta>();
  metas.set('now', { ...buildMeta(now, NOW), co: Object.fromEntries(near.map((t) => [t.videoId, 3])) });
  for (const t of near) metas.set(t.videoId, { ...buildMeta(t, NOW), co: { now: 3 } });
  const metaOf = (t: Track) => metas.get(t.videoId) ?? buildMeta(t, NOW);
  let all = 0;
  const runs = 100;
  for (let seed = 1; seed <= runs; seed++) {
    const out = pickRecommendations(
      input({ current: now, queue: [now], radios: [{ seed: now, tracks: [...far, ...near] }], metaOf, rng: seeded(seed) })
    );
    if (near.every((t) => ids(out.picks).includes(t.videoId))) all++;
  }
  assert.ok(all >= runs * 0.85, `${all} of ${runs}`);
});

test('songs next to a favourite artist join even when the radio gave nothing', () => {
  const profile = lovedProfile(['Loved Artist']);
  const favourite = track('fav', 'Loved Artist');
  const neighbour = track('nb', 'Neighbour Artist');
  const unrelated = track('un', 'Unrelated Artist');
  const pool: TrackMeta[] = [
    { ...buildMeta(favourite, NOW), co: { nb: 3 } },
    { ...buildMeta(neighbour, NOW), co: { fav: 3 } },
    buildMeta(unrelated, NOW),
  ];
  const out = pickRecommendations(input({ pool, profile }));
  assert.deepEqual([...ids(out.picks)].sort(), ['fav', 'nb']);
  const origin = Object.fromEntries(out.picks.map((p) => [p.track.videoId, p.origin]));
  assert.deepEqual(origin, { fav: 'profile', nb: 'co_occurrence' });
});

test('with no history and nothing cached nothing is invented', () => {
  const now = track('now', 'Playing Artist');
  const out = pickRecommendations(input({ current: now, queue: [now] }));
  assert.deepEqual(out.picks, []);
  assert.deepEqual(out.counts, { candidates: 0, screened: 0, picked: 0 });
});

test('a new user gets a plain draw from the radio', () => {
  const now = track('now', 'Playing Artist');
  const list = radioOf(now, 25);
  const first = pickRecommendations(input({ current: now, queue: [now], radios: [{ seed: now, tracks: list }], rng: seeded(3) }));
  const second = pickRecommendations(input({ current: now, queue: [now], radios: [{ seed: now, tracks: list }], rng: seeded(4) }));
  assert.equal(first.picks.length, 10);
  assert.ok(first.picks.every((p) => p.score === 0));
  assert.notDeepEqual(ids(first.picks), ids(second.picks));
});

/* ---- candidates --------------------------------------------------------------- */

test('radio lists of the tracks before the playing one count too', () => {
  const now = track('now', 'Playing Artist');
  const before = track('before', 'Earlier Artist');
  const own = radioOf(now, 3, 'own');
  const earlier = radioOf(before, 12, 'earlier');
  let fromEarlier = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const out = pickRecommendations(
      input({
        current: now,
        queue: [now],
        lately: [before],
        radios: [
          { seed: now, tracks: own },
          { seed: before, tracks: earlier },
        ],
        rng: seeded(seed),
      })
    );
    if (ids(out.picks).some((id) => id.startsWith('earlier'))) fromEarlier++;
  }
  assert.equal(fromEarlier, 30);
});

test('no more than 150 candidates are looked at', () => {
  const now = track('now', 'Playing Artist');
  const out = pickRecommendations(input({ current: now, queue: [now], radios: [{ seed: now, tracks: radioOf(now, 200) }] }));
  assert.equal(out.counts.candidates, DEFAULT_RECO_CONFIG.smartQueue.maxCandidates);
});

/* ---- artists ------------------------------------------------------------------- */

test('an artist has at most two songs among the ten and never two in a row', () => {
  const now = track('now', 'Playing Artist');
  const crowd = Array.from({ length: 7 }, (_, i) => track(`c${i}`, 'Crowded Artist'));
  const rest = radioOf(now, 14, 'o');
  for (let seed = 1; seed <= 40; seed++) {
    const out = pickRecommendations(input({ current: now, queue: [now], radios: [{ seed: now, tracks: [...crowd, ...rest] }], rng: seeded(seed) }));
    const artists = out.picks.map((p) => p.track.artist);
    assert.ok(artists.filter((a) => a === 'Crowded Artist').length <= 2, `seed ${seed}`);
    for (let i = 1; i < artists.length; i++) assert.notEqual(artists[i], artists[i - 1], `seed ${seed} at ${i}`);
  }
});

test('the first song is not by the artist who ends the queue', () => {
  const now = track('now', 'Last Artist');
  const same = Array.from({ length: 4 }, (_, i) => track(`s${i}`, 'Last Artist'));
  const rest = radioOf(now, 14, 'o');
  for (let seed = 1; seed <= 40; seed++) {
    const out = pickRecommendations(input({ current: now, queue: [now], radios: [{ seed: now, tracks: [...same, ...rest] }], rng: seeded(seed) }));
    assert.notEqual(out.picks[0].track.artist, 'Last Artist', `seed ${seed}`);
  }
});

test('when one artist is all there is, the songs still come', () => {
  const now = track('now', 'Solo');
  const list = Array.from({ length: 8 }, (_, i) => track(`s${i}`, 'Solo'));
  const out = pickRecommendations(input({ current: now, queue: [now], radios: [{ seed: now, tracks: list }] }));
  assert.equal(out.picks.length, 8);
});

/* ---- plumbing ------------------------------------------------------------------- */

test('one rng gives one result, and the inputs are left alone', () => {
  const now = track('now', 'Playing Artist');
  const list = radioOf(now, 25);
  const radios = [{ seed: now, tracks: list }];
  const queue = [now];
  const history = [played(list[0], 40)];
  const before = JSON.stringify({ radios, queue, history });
  const a = pickRecommendations(input({ current: now, queue, radios, history, rng: seeded(9) }));
  const b = pickRecommendations(input({ current: now, queue, radios, history, rng: seeded(9) }));
  assert.deepEqual(ids(a.picks), ids(b.picks));
  assert.equal(JSON.stringify({ radios, queue, history }), before);
});

test('scoring 150 candidates takes a few milliseconds', () => {
  const now = track('now', 'Playing Artist');
  const profile = lovedProfile(Array.from({ length: 20 }, (_, i) => `Loved ${i}`));
  const list = Array.from({ length: 150 }, (_, i) => track(`t${i}`, `Loved ${i % 40}`));
  const started = performance.now();
  for (let i = 0; i < 20; i++) {
    pickRecommendations(input({ current: now, queue: [now], radios: [{ seed: now, tracks: list }], profile, rng: seeded(i + 1) }));
  }
  const each = (performance.now() - started) / 20;
  assert.ok(each < 100, `${each.toFixed(1)} ms each`);
});
