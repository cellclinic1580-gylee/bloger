import {
  CompetitivenessGradeThresholds,
  CompetitivenessKeywordBreakdown,
  CompetitivenessScoreConfig,
  CompetitivenessScoreWeights,
  DailyExposurePoint,
  DailyExposurePostItem,
  WebCompetitivenessSnapshot
} from '../types';

export function formatDateKst(date: Date = new Date()): string {
  const kstMs = date.getTime() + 9 * 60 * 60 * 1000;
  return new Date(kstMs).toISOString().slice(0, 10);
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function enumerateDateKeys(startDate: string, endDate: string): string[] {
  if (!startDate || !endDate || startDate > endDate) return [];
  const keys: string[] = [];
  let cursor = startDate;
  let guard = 0;
  while (cursor <= endDate && guard < 366) {
    keys.push(cursor);
    cursor = addDaysToDateKey(cursor, 1);
    guard++;
  }
  return keys;
}

export function createDefaultCompetitivenessConfig(storeKeywordStr = ''): CompetitivenessScoreConfig {
  const end = formatDateKst();
  const start = addDaysToDateKey(end, -29);
  const parsedStore = storeKeywordStr
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    storeKeywords: parsedStore,
    targetKeywords: [],
    exposureStartDate: start,
    exposureEndDate: end,
    scoringPeriodDays: 7,
    pageSize: 10,
    maxPages: 5,
    weights: {
      page1Weight: 15,
      page2Weight: 8,
      page3PlusWeight: 4,
      dailyPostWeight: 5
    },
    gradeThresholds: {
      sMin: 80,
      aMin: 60,
      bMin: 40
    }
  };
}

export function scoreToGrade(score: number, thresholds: CompetitivenessGradeThresholds): string {
  if (score >= thresholds.sMin) return 'S등급';
  if (score >= thresholds.aMin) return 'A등급';
  if (score >= thresholds.bMin) return 'B등급';
  return 'C등급';
}

export function computeKeywordPageScore(
  pageCounts: number[],
  weights: CompetitivenessScoreWeights
): number {
  const p1 = pageCounts[0] || 0;
  const p2 = pageCounts[1] || 0;
  const p3Plus = pageCounts.slice(2).reduce((acc, n) => acc + (n || 0), 0);
  const raw =
    p1 * Math.max(0, weights.page1Weight) +
    p2 * Math.max(0, weights.page2Weight) +
    p3Plus * Math.max(0, weights.page3PlusWeight);
  return Math.min(100, Math.round(raw));
}

export function computeOverallPageScore(
  breakdowns: CompetitivenessKeywordBreakdown[],
  weights: CompetitivenessScoreWeights
): number {
  if (!breakdowns || breakdowns.length === 0) return 0;
  const totalKeywordRaw = breakdowns.reduce((sum, item) => {
    const p1 = item.pageCounts[0] || 0;
    const p2 = item.pageCounts[1] || 0;
    const p3Plus = item.pageCounts.slice(2).reduce((acc, n) => acc + (n || 0), 0);
    return (
      sum +
      p1 * Math.max(0, weights.page1Weight) +
      p2 * Math.max(0, weights.page2Weight) +
      p3Plus * Math.max(0, weights.page3PlusWeight)
    );
  }, 0);
  const avg = totalKeywordRaw / breakdowns.length;
  return Math.min(60, Math.round(avg));
}

export function computeActivityScore(
  windowExposureCount: number,
  dailyPostWeight: number,
  hasTargetKeywords: boolean
): number {
  const cap = hasTargetKeywords ? 40 : 100;
  return Math.min(cap, Math.round(Math.max(0, windowExposureCount) * Math.max(0, dailyPostWeight)));
}

export function recalculateBreakdownScores(
  breakdowns: CompetitivenessKeywordBreakdown[],
  weights: CompetitivenessScoreWeights
): CompetitivenessKeywordBreakdown[] {
  return breakdowns.map((item) => ({
    ...item,
    keywordScore: computeKeywordPageScore(item.pageCounts || [], weights)
  }));
}

export function buildDailyTrendSeries(params: {
  startDate: string;
  endDate: string;
  scoringPeriodDays: number;
  weights: CompetitivenessScoreWeights;
  gradeThresholds: CompetitivenessGradeThresholds;
  dailyPostsRaw: Record<
    string,
    { count: number; byKeyword?: Record<string, number>; posts: DailyExposurePostItem[] }
  >;
  snapshotsByDate: Record<string, WebCompetitivenessSnapshot>;
  fallbackPageScore: number;
  hasTargetKeywords: boolean;
}): DailyExposurePoint[] {
  const {
    startDate,
    endDate,
    scoringPeriodDays,
    weights,
    gradeThresholds,
    dailyPostsRaw,
    snapshotsByDate,
    fallbackPageScore,
    hasTargetKeywords
  } = params;

  const dates = enumerateDateKeys(startDate, endDate);
  if (dates.length === 0) return [];

  let cumulativeCount = 0;
  const points: DailyExposurePoint[] = [];

  for (let i = 0; i < dates.length; i++) {
    const dateKey = dates[i];
    const dayEntry = dailyPostsRaw[dateKey];
    const postCount = dayEntry?.count || 0;
    const posts = Array.isArray(dayEntry?.posts) ? dayEntry.posts : [];
    cumulativeCount += postCount;

    // Determine rolling window start date for score calculation
    const windowDays = scoringPeriodDays <= 0 ? i + 1 : scoringPeriodDays;
    const windowStart =
      scoringPeriodDays <= 0 ? startDate : addDaysToDateKey(dateKey, -(windowDays - 1));

    let windowExposureCount = 0;
    let cursor = windowStart;
    let guard = 0;
    while (cursor <= dateKey && guard < 366) {
      windowExposureCount += dailyPostsRaw[cursor]?.count || 0;
      cursor = addDaysToDateKey(cursor, 1);
      guard++;
    }

    const daySnapshot = snapshotsByDate[dateKey];
    const isMeasuredSnapshot = Boolean(daySnapshot);
    const pageScore = hasTargetKeywords
      ? daySnapshot
        ? computeOverallPageScore(daySnapshot.keywordBreakdown || [], weights)
        : fallbackPageScore
      : 0;

    const activityScore = computeActivityScore(
      windowExposureCount,
      weights.dailyPostWeight,
      hasTargetKeywords
    );
    const dailyScore = Math.min(100, Math.max(0, pageScore + activityScore));
    const prevScore = i > 0 ? points[i - 1].dailyScore : null;
    const scoreDelta = prevScore !== null ? dailyScore - prevScore : null;

    points.push({
      date: dateKey,
      postCount,
      cumulativeCount,
      windowExposureCount,
      dailyScore,
      pageScore,
      activityScore,
      scoreDelta,
      grade: scoreToGrade(dailyScore, gradeThresholds),
      isMeasuredSnapshot,
      posts
    });
  }

  return points;
}

export function buildTargetKeywordDailyTrendSeries(params: {
  targetKeyword: string;
  startDate: string;
  endDate: string;
  scoringPeriodDays: number;
  weights: CompetitivenessScoreWeights;
  gradeThresholds: CompetitivenessGradeThresholds;
  snapshotsByDate: Record<string, WebCompetitivenessSnapshot>;
  fallbackBreakdown?: CompetitivenessKeywordBreakdown;
}): DailyExposurePoint[] {
  const {
    targetKeyword,
    startDate,
    endDate,
    scoringPeriodDays,
    weights,
    gradeThresholds,
    snapshotsByDate,
    fallbackBreakdown
  } = params;

  const dates = enumerateDateKeys(startDate, endDate);
  if (dates.length === 0) return [];

  // Collect matched posts across snapshots + fallbackBreakdown, grouped by publishDate
  const postsByDate: Record<string, DailyExposurePostItem[]> = {};
  const seenUrlPerDate: Record<string, Set<string>> = {};

  const collectBreakdown = (bd?: CompetitivenessKeywordBreakdown) => {
    if (!bd || !Array.isArray(bd.matchedPosts)) return;
    for (const mp of bd.matchedPosts) {
      const pDate = (mp.publishDate || '').trim();
      if (!pDate || !/^\d{4}-\d{2}-\d{2}$/.test(pDate)) continue;
      if (!postsByDate[pDate]) {
        postsByDate[pDate] = [];
        seenUrlPerDate[pDate] = new Set();
      }
      const key = mp.url || `${mp.blogName}_${mp.title}`;
      if (seenUrlPerDate[pDate].has(key)) continue;
      seenUrlPerDate[pDate].add(key);
      postsByDate[pDate].push({
        title: mp.title,
        url: mp.url,
        blogName: mp.blogName,
        keyword: targetKeyword
      });
    }
  };

  Object.values(snapshotsByDate).forEach((snap) => {
    const bd = (snap.keywordBreakdown || []).find((b) => b.keyword === targetKeyword);
    collectBreakdown(bd);
  });
  collectBreakdown(fallbackBreakdown);

  const fallbackSinglePageScore = fallbackBreakdown
    ? computeOverallPageScore([fallbackBreakdown], weights)
    : 0;

  let cumulativeCount = 0;
  const points: DailyExposurePoint[] = [];

  for (let i = 0; i < dates.length; i++) {
    const dateKey = dates[i];
    const posts = postsByDate[dateKey] || [];
    const postCount = posts.length;
    cumulativeCount += postCount;

    const windowDays = scoringPeriodDays <= 0 ? i + 1 : scoringPeriodDays;
    const windowStart =
      scoringPeriodDays <= 0 ? startDate : addDaysToDateKey(dateKey, -(windowDays - 1));

    let windowExposureCount = 0;
    let cursor = windowStart;
    let guard = 0;
    while (cursor <= dateKey && guard < 366) {
      windowExposureCount += postsByDate[cursor]?.length || 0;
      cursor = addDaysToDateKey(cursor, 1);
      guard++;
    }

    const daySnapshot = snapshotsByDate[dateKey];
    const dayBreakdown = daySnapshot?.keywordBreakdown?.find((b) => b.keyword === targetKeyword);
    const isMeasuredSnapshot = Boolean(dayBreakdown);

    const pageScore = dayBreakdown
      ? computeOverallPageScore([dayBreakdown], weights)
      : fallbackSinglePageScore;

    const activityScore = computeActivityScore(windowExposureCount, weights.dailyPostWeight, true);
    const dailyScore = Math.min(100, Math.max(0, pageScore + activityScore));
    const prevScore = i > 0 ? points[i - 1].dailyScore : null;
    const scoreDelta = prevScore !== null ? dailyScore - prevScore : null;

    points.push({
      date: dateKey,
      postCount,
      cumulativeCount,
      windowExposureCount,
      dailyScore,
      pageScore,
      activityScore,
      scoreDelta,
      grade: scoreToGrade(dailyScore, gradeThresholds),
      isMeasuredSnapshot,
      posts
    });
  }

  return points;
}

export function computeStoreKeywordPageScore(
  breakdowns: CompetitivenessKeywordBreakdown[],
  storeKeyword: string,
  weights: CompetitivenessScoreWeights
): number {
  if (!breakdowns || breakdowns.length === 0) return 0;
  const normStore = String(storeKeyword || '').replace(/\s+/g, '').toLowerCase();
  if (!normStore) return 0;

  const storeBreakdowns: CompetitivenessKeywordBreakdown[] = breakdowns.map((b) => {
    const maxPages = Math.max(1, b.pageCounts?.length || 5);
    const storePageCounts = Array.from({ length: maxPages }, () => 0);
    const matchedPosts = (b.matchedPosts || []).filter((mp) => {
      if (Array.isArray(mp.matchedStoreKeywords) && mp.matchedStoreKeywords.length > 0) {
        return mp.matchedStoreKeywords.some(
          (k) => String(k || '').replace(/\s+/g, '').toLowerCase() === normStore
        );
      }
      const hay = `${mp.title || ''} ${mp.blogName || ''} ${mp.url || ''}`.replace(/\s+/g, '').toLowerCase();
      return hay.includes(normStore);
    });

    for (const mp of matchedPosts) {
      const idx = Math.min(maxPages - 1, Math.max(0, (mp.page || 1) - 1));
      storePageCounts[idx] += 1;
    }

    return {
      ...b,
      pageCounts: storePageCounts,
      matchedPosts
    };
  });

  return computeOverallPageScore(storeBreakdowns, weights);
}

export function buildStoreKeywordDailyTrendSeries(params: {
  storeKeyword: string;
  startDate: string;
  endDate: string;
  scoringPeriodDays: number;
  weights: CompetitivenessScoreWeights;
  gradeThresholds: CompetitivenessGradeThresholds;
  dailyPostsRaw: Record<
    string,
    { count: number; byKeyword?: Record<string, number>; posts: DailyExposurePostItem[] }
  >;
  snapshotsByDate: Record<string, WebCompetitivenessSnapshot>;
  fallbackBreakdowns: CompetitivenessKeywordBreakdown[];
  hasTargetKeywords: boolean;
}): DailyExposurePoint[] {
  const {
    storeKeyword,
    startDate,
    endDate,
    scoringPeriodDays,
    weights,
    gradeThresholds,
    dailyPostsRaw,
    snapshotsByDate,
    fallbackBreakdowns,
    hasTargetKeywords
  } = params;

  const dates = enumerateDateKeys(startDate, endDate);
  if (dates.length === 0) return [];

  const filteredRaw: Record<string, { count: number; posts: DailyExposurePostItem[] }> = {};
  for (const [dKey, entry] of Object.entries(dailyPostsRaw || {})) {
    const matchedPosts = (entry.posts || []).filter((p) => p.keyword === storeKeyword);
    const cnt =
      entry.byKeyword && typeof entry.byKeyword[storeKeyword] === 'number'
        ? entry.byKeyword[storeKeyword]
        : matchedPosts.length;
    if (cnt > 0 || matchedPosts.length > 0) {
      filteredRaw[dKey] = { count: cnt, posts: matchedPosts };
    }
  }

  const fallbackStorePageScore = hasTargetKeywords
    ? computeStoreKeywordPageScore(fallbackBreakdowns, storeKeyword, weights)
    : 0;

  let cumulativeCount = 0;
  const points: DailyExposurePoint[] = [];

  for (let i = 0; i < dates.length; i++) {
    const dateKey = dates[i];
    const dayEntry = filteredRaw[dateKey];
    const postCount = dayEntry?.count || 0;
    const posts = Array.isArray(dayEntry?.posts) ? dayEntry.posts : [];
    cumulativeCount += postCount;

    const windowDays = scoringPeriodDays <= 0 ? i + 1 : scoringPeriodDays;
    const windowStart =
      scoringPeriodDays <= 0 ? startDate : addDaysToDateKey(dateKey, -(windowDays - 1));

    let windowExposureCount = 0;
    let cursor = windowStart;
    let guard = 0;
    while (cursor <= dateKey && guard < 366) {
      windowExposureCount += filteredRaw[cursor]?.count || 0;
      cursor = addDaysToDateKey(cursor, 1);
      guard++;
    }

    const daySnapshot = snapshotsByDate[dateKey];
    const isMeasuredSnapshot = Boolean(daySnapshot);
    const pageScore = hasTargetKeywords
      ? daySnapshot
        ? computeStoreKeywordPageScore(daySnapshot.keywordBreakdown || [], storeKeyword, weights)
        : fallbackStorePageScore
      : 0;

    const activityScore = computeActivityScore(
      windowExposureCount,
      weights.dailyPostWeight,
      hasTargetKeywords
    );
    const dailyScore = Math.min(100, Math.max(0, pageScore + activityScore));
    const prevScore = i > 0 ? points[i - 1].dailyScore : null;
    const scoreDelta = prevScore !== null ? dailyScore - prevScore : null;

    points.push({
      date: dateKey,
      postCount,
      cumulativeCount,
      windowExposureCount,
      dailyScore,
      pageScore,
      activityScore,
      scoreDelta,
      grade: scoreToGrade(dailyScore, gradeThresholds),
      isMeasuredSnapshot,
      posts
    });
  }

  return points;
}
