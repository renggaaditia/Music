/**
 * Labels for where a song was found, kept in the track cache and logged as the
 * `ctx` of a listening session. The profile turns them into a taste signal: a
 * user who keeps playing songs found under "Chill" likes that kind of music.
 *
 * `vibe:<id>` for the genre cards in Cari, `mood:<id>` for moods and activities.
 * A genre found in Jelajah gets the same label as its card in Cari, so the
 * signal is not split in two.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

const VIBE_IDS: ReadonlySet<string> = new Set(['hiphop', 'pop', 'chill', 'electronic', 'rnb', 'party']);

export const vibeTag = (id: string) => `vibe:${id}`;
export const moodTag = (id: string) => `mood:${id}`;

/** The label for an id that may name a genre card: its own label, or a mood otherwise. */
export const labelTag = (id: string) => (VIBE_IDS.has(id) ? vibeTag(id) : moodTag(id));
