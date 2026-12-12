import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterRepeats,
  recentFromHistory,
  recentIds,
  screenRadio,
  skipsFromProfile,
  spaceArtists,
  type PlayRef,
  type RepeatContext,
  type SkipRef,
} from './antiRepeat';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { emptyProfile } from './profile';
import type { PlayEvent, Track } from '@/lib/metrolist/types';

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-12T12:00:00Z');

let n = 0;
function track(title: string, artist: string, extra: Partial<Track> = {}): Track {
  n += 1;
  return {
    videoId: `v${n}`,
    title,
    artist,
    artists: [{ artistId: null, name: artist }],
    duration: 200,
    thumbnail: '',
    type: 'SONG',
    ...extra,
  };
}

function ctx(over: Partial<RepeatContext> = {}): RepeatContext {
  return { now: NOW, queue: [], ...over };
}

function plays(tracks: Track[], minutesAgo = 10): PlayRef[] {
  // newest first, 1 minute apart
  return tracks.map((t, i) => ({ track: t, at: NOW - (minutesAgo + i) * 60_000 }));
}

const ids = (tracks: readonly Track[]) => tracks.map((t) => t.videoId);

/* ---- filterRepeats ------------------------------------------------------- */

test('another version of the playing song is dropped, a different song stays', () => {
  const playing = track('Blinding Lights', 'The Weeknd');
  const sped = track('Blinding Lights (Sped Up)', 'Fast Edits');
  const live = track('Blinding Lights - Live', 'The Weeknd');
  const video = track('Blinding Lights (Official Video)', 'The Weeknd', { type: 'VIDEO' });
  const other = track('Save Your Tears', 'The Weeknd');

  const res = filterRepeats([sped, live, video, other], ctx({ queue: [playing] }));
  assert.deepEqual(ids(res.kept), [other.videoId]);
  assert.deepEqual(
    res.dropped.map((d) => d.reason),
    ['same_song_in_queue', 'same_song_in_queue', 'same_song_in_queue']
  );
});

test('the same video already in the queue is dropped with its own reason', () => {
  const a = track('Song A', 'X');
  const res = filterRepeats([a], ctx({ queue: [a] }));
  assert.equal(res.kept.length, 0);
  assert.equal(res.dropped[0].reason, 'in_queue');
});

test('songs earlier in the queue count too, not only the ones still waiting', () => {
  const played = track('Already Heard', 'X');
  const playing = track('Now', 'Y');
  const res = filterRepeats([track('Already Heard (Remix)', 'Z')], ctx({ queue: [played, playing] }));
  assert.equal(res.kept.length, 0);
});

test('a different song with the same title by another artist is kept', () => {
  const playing = track('Stay', 'The Kid LAROI');
  const other = track('Stay', 'Rihanna');
  const res = filterRepeats([other], ctx({ queue: [playing] }));
  assert.deepEqual(ids(res.kept), [other.videoId]);
});

test('repeats among the candidates themselves: the first version wins', () => {
  const a = track('Song B', 'X');
  const b = track('Song B (Lyrics)', 'Lyric Channel');
  const same = { ...a };
  const res = filterRepeats([a, b, same], ctx());
  assert.deepEqual(ids(res.kept), [a.videoId]);
  assert.deepEqual(res.dropped.map((d) => d.reason), ['duplicate', 'duplicate']);
});

test('plays inside the last 50 tracks are dropped even when older than 6 hours', () => {
  const old = track('Old Favourite', 'X');
  const recent: PlayRef[] = [{ track: old, at: NOW - 30 * HOUR }];
  const res = filterRepeats([old], ctx({ recent }));
  assert.equal(res.dropped[0].reason, 'recent_play');
});

test('a play past the 50th track and older than 6 hours is allowed again', () => {
  const filler = Array.from({ length: 50 }, (_, i) => track(`Filler ${i}`, `Artist ${i}`));
  const old = track('Way Back', 'X');
  const recent: PlayRef[] = [
    ...filler.map((t, i) => ({ track: t, at: NOW - (7 + i) * HOUR })),
    { track: old, at: NOW - 80 * HOUR },
  ];
  assert.equal(recent.length, 51);
  const res = filterRepeats([old], ctx({ recent }));
  assert.deepEqual(ids(res.kept), [old.videoId]);
});

test('a play inside 6 hours is dropped even past the 50th track', () => {
  const filler = Array.from({ length: 50 }, (_, i) => track(`Busy ${i}`, `Artist ${i}`));
  const target = track('Just Heard', 'X');
  // 51 plays within the last hour, the target is the oldest of them
  const recent: PlayRef[] = [
    ...filler.map((t, i) => ({ track: t, at: NOW - (1 + i) * 60_000 })),
    { track: target, at: NOW - 55 * 60_000 },
  ];
  const res = filterRepeats([target], ctx({ recent }));
  assert.equal(res.dropped[0].reason, 'recent_play');
});

test('another version of a recently played song is dropped', () => {
  const heard = track('Midnight City', 'M83');
  const res = filterRepeats([track('Midnight City (Slowed + Reverb)', 'Slow Channel')], ctx({ recent: plays([heard]) }));
  assert.equal(res.dropped[0].reason, 'same_song_recent');
});

test('a skipped track stays out for 24 hours and comes back after', () => {
  const skippedTrack = track('Not Today', 'X');
  const early: SkipRef[] = [{ videoId: skippedTrack.videoId, track: skippedTrack, at: NOW - 23 * HOUR }];
  assert.equal(filterRepeats([skippedTrack], ctx({ skipped: early })).dropped[0].reason, 'recent_skip');

  const late: SkipRef[] = [{ videoId: skippedTrack.videoId, track: skippedTrack, at: NOW - 25 * HOUR }];
  assert.deepEqual(ids(filterRepeats([skippedTrack], ctx({ skipped: late })).kept), [skippedTrack.videoId]);
});

test('skipping covers other versions of the song, and works by id when the track is unknown', () => {
  const skippedTrack = track('Annoying Hit', 'X');
  const version = track('Annoying Hit (Cover)', 'Someone');
  const withTrack: SkipRef[] = [{ videoId: skippedTrack.videoId, track: skippedTrack, at: NOW - HOUR }];
  assert.equal(filterRepeats([version], ctx({ skipped: withTrack })).dropped[0].reason, 'recent_skip');

  const byIdOnly: SkipRef[] = [{ videoId: skippedTrack.videoId, at: NOW - HOUR }];
  assert.equal(filterRepeats([skippedTrack], ctx({ skipped: byIdOnly })).dropped[0].reason, 'recent_skip');
});

test('the queue is checked before recent plays and skips, so the reason is the strongest one', () => {
  const a = track('Both', 'X');
  const res = filterRepeats([a], ctx({ queue: [a], recent: plays([a]), skipped: [{ videoId: a.videoId, at: NOW }] }));
  assert.equal(res.dropped[0].reason, 'in_queue');
});

test('nothing is dropped when there is nothing to compare with', () => {
  const list = [track('One', 'A'), track('Two', 'B'), track('Three', 'C')];
  const res = filterRepeats(list, ctx());
  assert.deepEqual(ids(res.kept), ids(list));
  assert.equal(res.dropped.length, 0);
  assert.deepEqual(filterRepeats([], ctx()).kept, []);
});

test('filtering does not change the order of what stays and does not touch its inputs', () => {
  const q = [track('Q1', 'A')];
  const cands = [track('C1', 'B'), track('Q1 (Live)', 'A'), track('C2', 'C'), track('C3', 'D')];
  const copyQ = [...q];
  const copyC = [...cands];
  const res = filterRepeats(cands, ctx({ queue: q }));
  assert.deepEqual(ids(res.kept), [cands[0].videoId, cands[2].videoId, cands[3].videoId]);
  assert.deepEqual(q, copyQ);
  assert.deepEqual(cands, copyC);
});

test('config can change the windows', () => {
  const cfg: RecoConfig = {
    ...DEFAULT_RECO_CONFIG,
    antiRepeat: { ...DEFAULT_RECO_CONFIG.antiRepeat, recentTrackCount: 0, recentTrackWindowMs: HOUR },
  };
  const a = track('Window Song', 'X');
  const inside = filterRepeats([a], ctx({ config: cfg, recent: [{ track: a, at: NOW - 30 * 60_000 }] }));
  const outside = filterRepeats([a], ctx({ config: cfg, recent: [{ track: a, at: NOW - 2 * HOUR }] }));
  assert.equal(inside.kept.length, 0);
  assert.equal(outside.kept.length, 1);
});

/* ---- recent ids and history helpers -------------------------------------- */

test('recentIds follows the same window as the filter', () => {
  const a = track('Fresh', 'X');
  const b = track('Stale', 'Y');
  const set = recentIds([{ track: a, at: NOW - HOUR }], NOW);
  assert.ok(set.has(a.videoId));
  const many = [{ track: b, at: NOW - 100 * HOUR }];
  assert.ok(recentIds(many, NOW).has(b.videoId)); // within the newest 50
  const config: RecoConfig = {
    ...DEFAULT_RECO_CONFIG,
    antiRepeat: { ...DEFAULT_RECO_CONFIG.antiRepeat, recentTrackCount: 0 },
  };
  assert.ok(!recentIds(many, NOW, config).has(b.videoId));
});

test('recentFromHistory lists plays newest first whatever the stored order', () => {
  const a = track('A', 'x');
  const b = track('B', 'y');
  const history: PlayEvent[] = [
    { track: a, playCount: 1, lastPlayedAt: NOW - 5 * HOUR, firstPlayedAt: NOW - 5 * HOUR },
    { track: b, playCount: 2, lastPlayedAt: NOW - HOUR, firstPlayedAt: NOW - 9 * HOUR },
  ];
  assert.deepEqual(ids(recentFromHistory(history).map((r) => r.track)), [b.videoId, a.videoId]);
});

test('skipsFromProfile keeps only skips inside the cooldown and attaches the known track', () => {
  const known = track('Known', 'x');
  const history: PlayEvent[] = [
    { track: known, playCount: 1, lastPlayedAt: NOW - HOUR, firstPlayedAt: NOW - HOUR },
  ];
  const profile = emptyProfile();
  profile.trackSkips[known.videoId] = { v: 0.6, t: NOW - 2 * HOUR };
  profile.trackSkips['unknown'] = { v: 0.6, t: NOW - 3 * HOUR };
  profile.trackSkips['old'] = { v: 0.6, t: NOW - 30 * HOUR };
  const skips = skipsFromProfile(profile, history, NOW);
  assert.deepEqual(skips.map((s) => s.videoId).sort(), [known.videoId, 'unknown'].sort());
  assert.equal(skips.find((s) => s.videoId === known.videoId)?.track, known);
  assert.equal(skips.find((s) => s.videoId === 'unknown')?.track, undefined);
});

/* ---- spaceArtists --------------------------------------------------------- */

function byArtists(spec: string): Track[] {
  // 'AABC' -> tracks by artists A, A, B, C
  return spec.split('').map((a, i) => track(`Song ${a}${i}`, `Artist ${a}`));
}

const artistOf = (t: Track) => t.artist.replace('Artist ', '');

test('the same artist ends up at least 3 positions apart when that is possible', () => {
  const list = byArtists('AAABCDEFG');
  const out = spaceArtists(list);
  assert.equal(out.length, list.length);
  const pos = out.map(artistOf);
  const aAt = pos.flatMap((a, i) => (a === 'A' ? [i] : []));
  for (let i = 1; i < aAt.length; i++) assert.ok(aAt[i] - aAt[i - 1] >= 3, pos.join(''));
});

test('order changes only where it has to', () => {
  const list = byArtists('ABCDEFGH');
  assert.deepEqual(ids(spaceArtists(list)), ids(list));
});

test('the tracks before count, and they never move', () => {
  const before = byArtists('XA'); // ends with artist A
  const list = byArtists('ABC');
  const out = spaceArtists(list, before);
  // A may not come right after A, nor 2 after
  assert.notEqual(artistOf(out[0]), 'A');
  assert.notEqual(artistOf(out[1]), 'A');
  assert.equal(before.length, 2);
});

test('at most 2 songs of one artist in any 10', () => {
  const list = [
    ...byArtists('AAAA'),
    ...Array.from({ length: 16 }, (_, i) => track(`Other ${i}`, `Other Artist ${i}`)),
  ];
  const out = spaceArtists(list);
  assert.equal(out.length, 20);
  const pos = out.map(artistOf);
  for (let start = 0; start + 10 <= pos.length; start++) {
    const a = pos.slice(start, start + 10).filter((x) => x === 'A').length;
    assert.ok(a <= 2, `${pos.join(',')} window ${start} has ${a}`);
  }
});

test('with only two artists the gap cannot be met, so they alternate instead of clumping', () => {
  const out = spaceArtists(byArtists('AAAABBBB'));
  const pos = out.map(artistOf).join('');
  assert.ok(!/AA|BB/.test(pos), pos);
});

test('nothing is lost when the rules cannot be met', () => {
  const list = byArtists('AAAAAAAA');
  const out = spaceArtists(list);
  assert.deepEqual(ids(out).sort(), ids(list).sort());
});

test('a crowded artist gets more songs per 10 before the gap shrinks', () => {
  // 5 songs by A among 14 cannot be 3 apart and 2 per 10, but they can be 3 apart and 3 per 10
  const list = [...byArtists('AAAAA'), ...Array.from({ length: 9 }, (_, i) => track(`Other ${i}`, `Other Artist ${i}`))];
  const out = spaceArtists(list);
  assert.deepEqual(ids(out).sort(), ids(list).sort());
  const aAt = out.map(artistOf).flatMap((a, i) => (a === 'A' ? [i] : []));
  for (let i = 1; i < aAt.length; i++) assert.ok(aAt[i] - aAt[i - 1] >= 3, `A at ${aAt.join(',')}`);
});

test('an artist with half the list is still never twice in a row', () => {
  const out = spaceArtists(byArtists('AAAAAABCDEFG'));
  const pos = out.map(artistOf).join('');
  assert.equal(out.length, 12);
  assert.ok(!/AA/.test(pos), pos);
});

test('the list does not end with the same artist twice when that can be avoided', () => {
  // letters stand for artists; this input made an earlier version end with "..DD"
  const out = spaceArtists(byArtists('DBCDBDDADEBEAE'));
  const pos = out.map(artistOf);
  for (let i = 0; i < pos.length; i++) {
    for (let j = Math.max(0, i - 2); j < i; j++) assert.notEqual(pos[i], pos[j], pos.join(''));
  }
});

test('spacing keeps every track, and keeps same artists apart whenever the counts allow it', () => {
  // small seeded generator so the test is the same on every run
  let seed = 20261212;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let checked = 0;
  for (let round = 0; round < 400; round++) {
    const artists = 2 + Math.floor(next() * 7);
    const counts = Array.from({ length: artists }, () => 1 + Math.floor(next() * 5));
    const total = counts.reduce((a, b) => a + b, 0);
    const letters = counts.flatMap((c, a) => Array.from({ length: c }, () => String.fromCharCode(65 + a)));
    for (let i = letters.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [letters[i], letters[j]] = [letters[j], letters[i]];
    }
    const list = byArtists(letters.join(''));
    const out = spaceArtists(list);
    assert.deepEqual(ids(out).sort(), ids(list).sort());

    const pos = out.map(artistOf);
    const most = Math.max(...counts);
    const withMost = counts.filter((c) => c === most).length;
    if (most <= Math.ceil(total / 2)) {
      checked++;
      for (let i = 1; i < pos.length; i++) assert.notEqual(pos[i], pos[i - 1], `${letters.join('')} -> ${pos.join('')}`);
    }
    if ((most - 1) * 3 + withMost <= total) {
      for (let i = 0; i < pos.length; i++) {
        for (let j = Math.max(0, i - 2); j < i; j++) {
          assert.notEqual(pos[i], pos[j], `${letters.join('')} -> ${pos.join('')}`);
        }
      }
    }
  }
  assert.ok(checked > 150, `only ${checked} rounds were checked`);
});

test('two artists on one track both count', () => {
  const duo = track('Duet', 'Artist A', {
    artists: [
      { artistId: null, name: 'Artist A' },
      { artistId: null, name: 'Artist B' },
    ],
  });
  const a = track('Solo A', 'Artist A');
  const c = track('Solo C', 'Artist C');
  const d = track('Solo D', 'Artist D');
  const out = spaceArtists([a, c, d], [duo]);
  assert.notEqual(out[0], a); // A just played in the duet
});

test('a shared YouTube artist id counts even when the names differ', () => {
  const x = track('One', 'The Band', { artists: [{ artistId: 'UC1', name: 'The Band' }] });
  const y = track('Two', 'The Band (VEVO)', { artists: [{ artistId: 'UC1', name: 'The Band (VEVO)' }] });
  const z = track('Three', 'Other', { artists: [{ artistId: 'UC2', name: 'Other' }] });
  const w = track('Four', 'Another', { artists: [{ artistId: 'UC3', name: 'Another' }] });
  const out = spaceArtists([x, y, z, w]);
  assert.deepEqual(ids(out), [x.videoId, z.videoId, w.videoId, y.videoId]);
});

test('spacing a single track, an empty list, and a tiny gap setting all work', () => {
  assert.deepEqual(spaceArtists([]), []);
  const one = track('Only', 'A');
  assert.deepEqual(spaceArtists([one]), [one]);
  const cfg: RecoConfig = {
    ...DEFAULT_RECO_CONFIG,
    antiRepeat: { ...DEFAULT_RECO_CONFIG.antiRepeat, artistMinGap: 1, artistMaxPer10: 10 },
  };
  const list = byArtists('AAB');
  assert.deepEqual(ids(spaceArtists(list, [], cfg)), ids(list));
});

/* ---- screenRadio ---------------------------------------------------------- */

test('radio of a song never brings back its other versions (the bug being fixed)', () => {
  const playing = track('Levitating', 'Dua Lipa');
  const radio = [
    track('Levitating (Sped Up)', 'Speed Edits'),
    track('Levitating - Live', 'Dua Lipa'),
    track('Levitating (Official Video)', 'Dua Lipa', { type: 'VIDEO' }),
    track('Levitating (Lyrics)', 'Lyric Channel'),
    track('Physical', 'Dua Lipa'),
    track('Dance The Night', 'Dua Lipa'),
    track('Houdini', 'Dua Lipa'),
    track('Break My Heart', 'Dua Lipa'),
  ];
  const out = screenRadio(radio, ctx({ queue: [playing] }));
  assert.ok(out.every((t) => !t.title.startsWith('Levitating')), out.map((t) => t.title).join(' | '));
  assert.equal(out.length, 4);
});

test('radio result is spread by artist after the end of the queue', () => {
  const queue = [track('Playing', 'Artist A')];
  const radio = [
    track('A2', 'Artist A'),
    track('A3', 'Artist A'),
    track('B1', 'Artist B'),
    track('C1', 'Artist C'),
    track('D1', 'Artist D'),
  ];
  const out = screenRadio(radio, ctx({ queue }));
  assert.notEqual(artistOf(out[0]), 'A');
  assert.notEqual(artistOf(out[1]), 'A');
});

test('when too few fresh tracks are left, songs heard a while ago are let back in', () => {
  const heard = Array.from({ length: 5 }, (_, i) => track(`Heard ${i}`, `Artist ${i}`));
  const fresh = track('Brand New', 'Artist Z');
  const out = screenRadio([...heard, fresh], ctx({ recent: plays(heard, 120) }));
  assert.equal(out.length, 3);
  assert.ok(ids(out).includes(fresh.videoId));
  assert.equal(out.filter((t) => t.videoId !== fresh.videoId).length, 2);
});

test('songs in the queue and skipped songs are never let back in, even when the radio would run dry', () => {
  const inQueue = track('Waiting', 'A');
  const skipped = track('Hated', 'B');
  const heard = track('Heard', 'C');
  const out = screenRadio(
    [inQueue, skipped, heard, track('Waiting (Live)', 'A')],
    ctx({
      queue: [inQueue],
      skipped: [{ videoId: skipped.videoId, track: skipped, at: NOW - HOUR }],
      recent: plays([heard]),
    })
  );
  assert.deepEqual(ids(out), [heard.videoId]);
});

test('the relaxed pass never puts two versions of one song back', () => {
  const heardA = track('Echo', 'Singer');
  const heardB = track('Echo (Cover)', 'Cover Artist');
  const out = screenRadio([heardA, heardB], ctx({ recent: plays([heardA]) }), { minKeep: 5 });
  assert.equal(out.length, 1);
});

test('an empty or fully filtered radio gives an empty list', () => {
  assert.deepEqual(screenRadio([], ctx()), []);
  const a = track('Same', 'X');
  assert.deepEqual(screenRadio([a], ctx({ queue: [a] })), []);
});
