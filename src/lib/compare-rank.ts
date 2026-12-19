/**
 * Pure ranking engine for ShowScout's Compare Tray.
 * Scores each theatre 0-10 in every category, redistributes unavailable weights
 * proportionally, and computes per-category + overall ranks (1st / 2nd / 3rd).
 */
export const RANK_WEIGHTS = {
  showtimes: 0.25,
  lowestPrice: 0.25,
  formats: 0.2,
  distance: 0.15,
  appPrices: 0.1,
  languages: 0.05,
} as const;

export type RankCategory = keyof typeof RANK_WEIGHTS;

export interface CompareTheatreInput {
  id?: string;
  name: string;
  /** Remaining showtime strings (e.g. "07:00 PM") or ISO timestamps. */
  showtimes: string[];
  /** Optional epoch milliseconds per showtime to filter out already-started shows. */
  showtimeMs?: number[];
  lowestPrice: number | null;
  /** App price quotes (e.g. [{ app: "BookMyShow", price: 180 }]). */
  appPrices: { app: string; price: number }[];
  /** Formats string (e.g. "3D · 4K" or "3D · Dolby Atmos"). */
  formats: string;
  /** Languages available at this theatre (e.g. ["English"]). */
  languages: string[];
  /** Optional distance in km (null/undefined skips Distance category). */
  distanceKm?: number | null;
}

export interface RankOptions {
  selectedLanguage?: string | null;
  nowMs?: number;
  weights?: Partial<Record<RankCategory, number>>;
}

export interface CategoryResult {
  score: number | null;
  rank: number | null;
}

export interface RankedTheatre {
  theatre: CompareTheatreInput;
  overallScore: number;
  overallRank: number;
  audioScore: number;
  categories: Record<RankCategory, CategoryResult>;
}

const clamp = (n: number, min = 0, max = 10): number => Math.max(min, Math.min(max, n));
const round1 = (n: number): number => Math.round(n * 10) / 10;

function parseHour24(timeLabel: string): number | null {
  const s = timeLabel.trim();
  const m12 = s.match(/(\d{1,2}):(\d{2})\s*(am|pm)/i);
  if (m12) {
    let h = Number.parseInt(m12[1], 10);
    const min = Number.parseInt(m12[2], 10);
    const ampm = m12[3].toLowerCase();
    if (ampm === 'pm' && h !== 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    return h + min / 60;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const ist = new Date(d.getTime() + istOffsetMs);
    return ist.getUTCHours() + ist.getUTCMinutes() / 60;
  }
  return null;
}

function convenienceScore(timeLabel: string): number {
  const h = parseHour24(timeLabel);
  if (h === null) return 5;
  if (h >= 18 && h < 21) return 10; // 6:00 PM - 8:59 PM
  if (h >= 21 && h <= 22) return 7; // 9:00 PM - 10:00 PM
  if (h > 22) return 5; // after 10:00 PM
  if (h < 12) return 4; // early morning / morning
  return 6; // afternoon (12:00 PM - 5:59 PM)
}

export function parseFormatScores(name: string, formats: string): {
  total: number;
  audio: number;
  picture: number;
  is3D: number;
} {
  const combined = `${name} ${formats}`.toLowerCase();

  let audio = 4; // stereo / unknown
  if (/dolby\s*atmos|\batmos\b/.test(combined)) audio = 10;
  else if (/\b7\.1\b/.test(combined)) audio = 8;
  else if (/\b5\.1\b/.test(combined)) audio = 6;

  let picture = 6; // 2K / unlisted
  if (/laser\s*4k|4k\s*laser|rgb\s*laser/.test(combined)) picture = 10;
  else if (/\b4k\b/.test(combined)) picture = 8;
  else if (/\b2k\b/.test(combined)) picture = 6;

  const is3D = /\b3d\b/.test(combined) ? 10 : 0;

  return {
    total: clamp(audio * 0.4 + picture * 0.4 + is3D * 0.2),
    audio,
    picture,
    is3D,
  };
}

function assignCompetitionRanks(scores: (number | null)[]): (number | null)[] {
  const indexed = scores
    .map((score, i) => ({ score, i }))
    .filter((x): x is { score: number; i: number } => x.score !== null && Number.isFinite(x.score))
    .sort((a, b) => b.score - a.score);

  const out: (number | null)[] = Array(scores.length).fill(null);
  for (let pos = 0; pos < indexed.length; pos++) {
    const cur = indexed[pos];
    if (pos > 0 && Math.abs(cur.score - indexed[pos - 1].score) < 1e-9) {
      out[cur.i] = out[indexed[pos - 1].i];
    } else {
      out[cur.i] = pos + 1;
    }
  }
  return out;
}

/**
 * Pure ranking function returning every theatre with overall score/rank
 * and per-category score/rank (0-10 scale).
 */
export function rankTheatres(
  theatres: CompareTheatreInput[],
  options: RankOptions = {},
): RankedTheatre[] {
  if (theatres.length === 0) return [];

  const nowMs = options.nowMs ?? 0;
  const selectedLang = options.selectedLanguage?.trim().toLowerCase() || '';
  const hasLangFilter = selectedLang.length > 0 && selectedLang !== 'all';
  const weights: Record<RankCategory, number> = { ...RANK_WEIGHTS, ...options.weights };

  const activeShows = theatres.map((t) => {
    if (!t.showtimeMs || t.showtimeMs.length !== t.showtimes.length || nowMs <= 0) {
      return t.showtimes;
    }
    return t.showtimes.filter((_, idx) => t.showtimeMs![idx] >= nowMs);
  });

  const maxShows = Math.max(0, ...activeShows.map((s) => s.length));
  const showtimeScores = activeShows.map((list) => {
    if (list.length === 0 || maxShows === 0) return 0;
    const countPart = 10 * (list.length / maxShows);
    const convPart = Math.max(...list.map(convenienceScore));
    return clamp(round1(countPart * 0.6 + convPart * 0.4));
  });

  const validLowest = theatres
    .map((t) => t.lowestPrice)
    .filter((p): p is number => typeof p === 'number' && Number.isFinite(p) && p > 0);
  const cheapest = validLowest.length ? Math.min(...validLowest) : null;
  const lowestPriceScores = theatres.map((t) => {
    if (cheapest === null || !t.lowestPrice || t.lowestPrice <= 0) return null;
    return clamp(round1(10 * (cheapest / t.lowestPrice)));
  });

  const bestAppPrices = theatres.map((t) => {
    const valid = t.appPrices
      .map((a) => a.price)
      .filter((p) => typeof p === 'number' && Number.isFinite(p) && p > 0);
    return valid.length ? Math.min(...valid) : null;
  });
  const validAppPrices = bestAppPrices.filter((p): p is number => p !== null);
  const bestAppOverall = validAppPrices.length ? Math.min(...validAppPrices) : null;
  const appPriceScores = theatres.map((t, i) => {
    const mine = bestAppPrices[i];
    if (bestAppOverall === null || mine === null) return null;
    let score = 10 * (bestAppOverall / mine);
    if (t.lowestPrice !== null && mine > t.lowestPrice) score -= 1;
    const uniqueApps = new Set(t.appPrices.map((a) => a.app.trim().toLowerCase()).filter(Boolean));
    const extraApps = Math.max(0, uniqueApps.size - 1);
    score += Math.min(1, extraApps * 0.5);
    return clamp(round1(score));
  });

  const formatDetails = theatres.map((t) => parseFormatScores(t.name, t.formats));
  const formatScores = formatDetails.map((d) => round1(d.total));

  const maxLangs = Math.max(0, ...theatres.map((t) => new Set(t.languages.map((l) => l.toLowerCase())).size));
  const languageScores = theatres.map((t) => {
    const langs = new Set(t.languages.map((l) => l.trim().toLowerCase()).filter(Boolean));
    if (hasLangFilter) return langs.has(selectedLang) ? 10 : 0;
    if (maxLangs === 0) return null;
    return clamp(round1(10 * (langs.size / maxLangs)));
  });

  const validDistances = theatres
    .map((t) => t.distanceKm)
    .filter((d): d is number => typeof d === 'number' && Number.isFinite(d) && d >= 0);
  const anyDistance = validDistances.length > 0;
  const nearest = anyDistance ? Math.min(...validDistances) : null;
  const distanceScores = theatres.map((t) => {
    if (!anyDistance || nearest === null || t.distanceKm == null || !Number.isFinite(t.distanceKm)) {
      return null;
    }
    if (t.distanceKm === 0 || nearest === 0) return 10;
    return clamp(round1(10 * (nearest / t.distanceKm)));
  });

  const catScores: Record<RankCategory, (number | null)[]> = {
    showtimes: showtimeScores,
    lowestPrice: lowestPriceScores,
    appPrices: appPriceScores,
    formats: formatScores,
    languages: languageScores,
    distance: distanceScores,
  };

  const catRanks: Record<RankCategory, (number | null)[]> = {
    showtimes: assignCompetitionRanks(showtimeScores),
    lowestPrice: assignCompetitionRanks(lowestPriceScores),
    appPrices: assignCompetitionRanks(appPriceScores),
    formats: assignCompetitionRanks(formatScores),
    languages: assignCompetitionRanks(languageScores),
    distance: assignCompetitionRanks(distanceScores),
  };

  const results: RankedTheatre[] = theatres.map((theatre, i) => {
    const cats = (Object.keys(RANK_WEIGHTS) as RankCategory[]).reduce(
      (acc, k) => {
        acc[k] = { score: catScores[k][i], rank: catRanks[k][i] };
        return acc;
      },
      {} as Record<RankCategory, CategoryResult>,
    );

    let totalWeight = 0;
    let weightedSum = 0;
    for (const k of Object.keys(RANK_WEIGHTS) as RankCategory[]) {
      const s = cats[k].score;
      if (s !== null && Number.isFinite(s) && weights[k] > 0) {
        totalWeight += weights[k];
        weightedSum += s * weights[k];
      }
    }
    const overallScore = totalWeight > 0 ? round1(weightedSum / totalWeight) : 0;

    return {
      theatre,
      overallScore,
      overallRank: 1,
      audioScore: formatDetails[i].audio,
      categories: cats,
    };
  });

  const sorted = [...results].sort((a, b) => {
    if (Math.abs(b.overallScore - a.overallScore) > 1e-9) return b.overallScore - a.overallScore;
    const aShows = a.theatre.showtimes.length;
    const bShows = b.theatre.showtimes.length;
    if (bShows !== aShows) return bShows - aShows;
    const aPrice = a.theatre.lowestPrice ?? Number.POSITIVE_INFINITY;
    const bPrice = b.theatre.lowestPrice ?? Number.POSITIVE_INFINITY;
    if (aPrice !== bPrice) return aPrice - bPrice;
    return b.audioScore - a.audioScore;
  });

  for (let pos = 0; pos < sorted.length; pos++) {
    const cur = sorted[pos];
    if (
      pos > 0 &&
      Math.abs(cur.overallScore - sorted[pos - 1].overallScore) < 1e-9 &&
      cur.theatre.showtimes.length === sorted[pos - 1].theatre.showtimes.length &&
      cur.theatre.lowestPrice === sorted[pos - 1].theatre.lowestPrice &&
      cur.audioScore === sorted[pos - 1].audioScore
    ) {
      cur.overallRank = sorted[pos - 1].overallRank;
    } else {
      cur.overallRank = pos + 1;
    }
  }

  return results;
}
