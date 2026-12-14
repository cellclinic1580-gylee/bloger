import {
  CompetitivenessGradeThresholds,
  PlaceCompetitorItem,
  PlaceKeywordRankItem,
  PlaceScoreConfig,
  PlaceScoreSnapshot,
  PlaceScoreWeights,
  PlaceStorePlaceEntry,
  PlaceStoreProfile
} from '../types';
import { formatDateKst, addDaysToDateKey, enumerateDateKeys, scoreToGrade } from './competitiveness';

export function parsePlaceEntriesFromSettings(
  storeKeywordStr: string,
  storePlaceUrls: Record<string, string> = {}
): PlaceStorePlaceEntry[] {
  const keywords = Array.from(
    new Set(
      String(storeKeywordStr || '')
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  const urlKeys = Object.keys(storePlaceUrls || {}).map((k) => k.trim()).filter(Boolean);
  const allKeys = Array.from(new Set([...keywords, ...urlKeys]));
  return allKeys.map((kw) => ({
    storeKeyword: kw,
    placeUrl: String(storePlaceUrls?.[kw] || '').trim()
  }));
}

export function createDefaultPlaceScoreConfig(
  storeKeywordStr = '',
  storePlaceUrls: Record<string, string> = {}
): PlaceScoreConfig {
  const end = formatDateKst();
  const start = addDaysToDateKey(end, -29);
  return {
    storePlaces: parsePlaceEntriesFromSettings(storeKeywordStr, storePlaceUrls),
    targetKeywords: [],
    exposureStartDate: start,
    exposureEndDate: end,
    maxRankScan: 30,
    weights: {
      rankTop3Score: 60,
      rankTop5Score: 48,
      rankTop15Score: 32,
      rankTop30Score: 16,
      reviewCompetitivenessMax: 25,
      profileQualityMax: 15,
      targetReviewBenchmark: 500
    },
    gradeThresholds: {
      sMin: 80,
      aMin: 60,
      bMin: 40
    }
  };
}

export function computePlaceRankScore(rank: number | null, weights: PlaceScoreWeights): number {
  if (!rank || rank <= 0) return 0;
  if (rank <= 3) return Math.max(0, Math.min(100, weights.rankTop3Score));
  if (rank <= 5) return Math.max(0, Math.min(100, weights.rankTop5Score));
  if (rank <= 15) return Math.max(0, Math.min(100, weights.rankTop15Score));
  if (rank <= 30) return Math.max(0, Math.min(100, weights.rankTop30Score));
  return 0;
}

export function computePlaceProfileQualityScore(
  profile: Pick<PlaceStoreProfile, 'rating' | 'completenessPercent' | 'hasBooking' | 'hasTalktalk'> | undefined,
  maxPoints: number
): number {
  if (!profile || maxPoints <= 0) return 0;
  const ratingPart = profile.rating ? Math.min(1, Math.max(0, (profile.rating - 3.5) / 1.5)) : 0.6;
  const completePart = Math.min(1, Math.max(0, (profile.completenessPercent || 0) / 100));
  const convBonus = (profile.hasBooking ? 0.5 : 0) + (profile.hasTalktalk ? 0.5 : 0);
  const ratio = Math.min(1, ratingPart * 0.45 + completePart * 0.45 + convBonus * 0.1);
  return Math.round(maxPoints * ratio);
}

export function computePlaceReviewScore(
  myTotalReviews: number,
  avgTop5Reviews: number,
  weights: PlaceScoreWeights,
  hasRankTargets: boolean
): number {
  const maxPts = Math.max(0, weights.reviewCompetitivenessMax);
  if (maxPts === 0) return 0;
  const baseline =
    avgTop5Reviews > 0 ? avgTop5Reviews : Math.max(50, weights.targetReviewBenchmark || 500);
  const ratio = Math.min(1.15, Math.max(0, myTotalReviews / Math.max(1, baseline)));
  const scaled = Math.min(1, ratio);
  // If no target keywords are set, scale against absolute benchmark (can represent up to 70 pts on standalone mode)
  if (!hasRankTargets) {
    return Math.round(Math.min(70, 70 * scaled));
  }
  return Math.round(maxPts * scaled);
}

export function recalculatePlaceBreakdowns(
  breakdowns: PlaceKeywordRankItem[],
  profiles: PlaceStoreProfile[],
  weights: PlaceScoreWeights
): PlaceKeywordRankItem[] {
  const profileByStore = new Map<string, PlaceStoreProfile>();
  profiles.forEach((p) => {
    profileByStore.set(p.storeKeyword, p);
  });

  return (breakdowns || []).map((item) => {
    const prof = profileByStore.get(item.storeKeyword);
    const myReviews = prof?.totalReviews ?? item.myTotalReviews ?? 0;
    const rankScore = computePlaceRankScore(item.rank, weights);
    const reviewScore = computePlaceReviewScore(myReviews, item.avgTop5Reviews || 0, weights, true);
    const profileScore = computePlaceProfileQualityScore(prof, weights.profileQualityMax);
    const totalScore = Math.min(100, Math.max(0, rankScore + reviewScore + profileScore));
    return {
      ...item,
      myTotalReviews: myReviews,
      myVisitorReviews: prof?.visitorReviews ?? item.myVisitorReviews ?? 0,
      myBlogReviews: prof?.blogReviews ?? item.myBlogReviews ?? 0,
      rankScore,
      reviewScore,
      profileScore,
      totalScore
    };
  });
}

export function computePlaceOverallMetrics(params: {
  breakdowns: PlaceKeywordRankItem[];
  profiles: PlaceStoreProfile[];
  weights: PlaceScoreWeights;
  gradeThresholds: CompetitivenessGradeThresholds;
  storeKeywordFilter?: string;
}) {
  const { breakdowns, profiles, weights, gradeThresholds, storeKeywordFilter } = params;
  let recalc = recalculatePlaceBreakdowns(breakdowns, profiles, weights);
  let validProfiles = profiles.filter((p) => !p.error && p.placeId);

  if (storeKeywordFilter && storeKeywordFilter !== 'ALL') {
    recalc = recalc.filter((b) => b.storeKeyword === storeKeywordFilter);
    validProfiles = validProfiles.filter((p) => p.storeKeyword === storeKeywordFilter);
  }

  if (recalc.length > 0) {
    const overallRankScore = Math.round(
      recalc.reduce((sum, b) => sum + b.rankScore, 0) / recalc.length
    );
    const overallReviewScore = Math.round(
      recalc.reduce((sum, b) => sum + b.reviewScore, 0) / recalc.length
    );
    const overallProfileScore = Math.round(
      recalc.reduce((sum, b) => sum + b.profileScore, 0) / recalc.length
    );
    const overallScore = Math.min(
      100,
      Math.max(0, overallRankScore + overallReviewScore + overallProfileScore)
    );
    const rankedList = recalc.map((b) => b.rank).filter((r): r is number => typeof r === 'number' && r > 0);
    const bestRank = rankedList.length > 0 ? Math.min(...rankedList) : null;
    const top5KeywordCount = recalc.filter((b) => typeof b.rank === 'number' && b.rank > 0 && b.rank <= 5).length;

    return {
      breakdowns: recalc,
      overallRankScore,
      overallReviewScore,
      overallProfileScore,
      overallScore,
      grade: scoreToGrade(overallScore, gradeThresholds),
      bestRank,
      top5KeywordCount
    };
  }

  // Fallback standalone scoring when only Place URLs are measured (without target keywords yet)
  if (validProfiles.length > 0) {
    const avgReviews =
      validProfiles.reduce((s, p) => s + (p.totalReviews || 0), 0) / validProfiles.length;
    const reviewScore = computePlaceReviewScore(avgReviews, 0, weights, false);
    const profileScore = Math.round(
      validProfiles.reduce(
        (s, p) => s + computePlaceProfileQualityScore(p, 30),
        0
      ) / validProfiles.length
    );
    const overallScore = Math.min(100, Math.max(0, reviewScore + profileScore));
    return {
      breakdowns: [],
      overallRankScore: 0,
      overallReviewScore: reviewScore,
      overallProfileScore: profileScore,
      overallScore,
      grade: scoreToGrade(overallScore, gradeThresholds),
      bestRank: null,
      top5KeywordCount: 0
    };
  }

  return {
    breakdowns: [],
    overallRankScore: 0,
    overallReviewScore: 0,
    overallProfileScore: 0,
    overallScore: 0,
    grade: scoreToGrade(0, gradeThresholds),
    bestRank: null,
    top5KeywordCount: 0
  };
}

export interface PlaceDailyChartPoint {
  date: string;
  score: number;
  rankScore: number;
  reviewScore: number;
  profileScore: number;
  totalReviews: number;
  bestRank: number | null;
  scoreDelta: number | null;
  grade: string;
  isMeasuredSnapshot: boolean;
}

export function buildPlaceTrendSeries(params: {
  startDate: string;
  endDate: string;
  snapshotsByDate: Record<string, PlaceScoreSnapshot>;
  weights: PlaceScoreWeights;
  gradeThresholds: CompetitivenessGradeThresholds;
  storeKeywordFilter?: string;
  targetKeywordFilter?: string;
}): PlaceDailyChartPoint[] {
  const {
    startDate,
    endDate,
    snapshotsByDate,
    weights,
    gradeThresholds,
    storeKeywordFilter,
    targetKeywordFilter
  } = params;

  const dates = enumerateDateKeys(startDate, endDate);
  if (dates.length === 0) return [];

  // Only include dates from snapshots that actually exist (or carry forward only when needed? Better: keep snapshot dates within range, or build full timeline connecting measured snapshots!)
  const measuredDates = dates.filter((d) => Boolean(snapshotsByDate[d]));
  if (measuredDates.length === 0) return [];

  const points: PlaceDailyChartPoint[] = [];

  for (let i = 0; i < measuredDates.length; i++) {
    const dateKey = measuredDates[i];
    const snap = snapshotsByDate[dateKey];
    let filteredBreakdowns = snap.keywordBreakdowns || [];
    let filteredProfiles = snap.storeProfiles || [];

    if (storeKeywordFilter) {
      filteredBreakdowns = filteredBreakdowns.filter((b) => b.storeKeyword === storeKeywordFilter);
      filteredProfiles = filteredProfiles.filter((p) => p.storeKeyword === storeKeywordFilter);
    }
    if (targetKeywordFilter) {
      filteredBreakdowns = filteredBreakdowns.filter((b) => b.targetKeyword === targetKeywordFilter);
    }

    const metrics = computePlaceOverallMetrics({
      breakdowns: filteredBreakdowns,
      profiles: filteredProfiles,
      weights,
      gradeThresholds
    });

    const totalReviews = filteredProfiles.reduce((s, p) => s + (p.totalReviews || 0), 0);
    const prev = i > 0 ? points[i - 1] : null;
    const scoreDelta = prev ? metrics.overallScore - prev.score : null;

    points.push({
      date: dateKey,
      score: metrics.overallScore,
      rankScore: metrics.overallRankScore,
      reviewScore: metrics.overallReviewScore,
      profileScore: metrics.overallProfileScore,
      totalReviews,
      bestRank: metrics.bestRank,
      scoreDelta,
      grade: metrics.grade,
      isMeasuredSnapshot: true
    });
  }

  return points;
}

export function formatAvgCompetitorGap(
  myTotalReviews: number,
  topCompetitors: PlaceCompetitorItem[]
): { avgTop5: number; diff: number; ratioPercent: number } {
  const top5 = (topCompetitors || []).slice(0, 5);
  if (top5.length === 0) return { avgTop5: 0, diff: 0, ratioPercent: 0 };
  const avgTop5 = Math.round(top5.reduce((s, c) => s + (c.totalReviews || 0), 0) / top5.length);
  const diff = myTotalReviews - avgTop5;
  const ratioPercent = avgTop5 > 0 ? Math.round((myTotalReviews / avgTop5) * 1000) / 10 : 100;
  return { avgTop5, diff, ratioPercent };
}

export interface PlaceProfileQualityBreakdown {
  total: number;
  maxPoints: number;
  ratingScore: number;
  ratingMax: number;
  ratingPart: number;
  completenessScore: number;
  completenessMax: number;
  completePart: number;
  convScore: number;
  convMax: number;
  bookingScore: number;
  talktalkScore: number;
}

export function computePlaceProfileQualityBreakdown(
  profile: Pick<PlaceStoreProfile, 'rating' | 'completenessPercent' | 'hasBooking' | 'hasTalktalk'> | undefined,
  maxPoints: number
): PlaceProfileQualityBreakdown {
  const ratingMax = Math.round(maxPoints * 0.45 * 10) / 10;
  const completenessMax = Math.round(maxPoints * 0.45 * 10) / 10;
  const convMax = Math.round(maxPoints * 0.1 * 10) / 10;

  if (!profile || maxPoints <= 0) {
    return {
      total: 0,
      maxPoints,
      ratingScore: 0,
      ratingMax,
      ratingPart: 0,
      completenessScore: 0,
      completenessMax,
      completePart: 0,
      convScore: 0,
      convMax,
      bookingScore: 0,
      talktalkScore: 0
    };
  }

  const ratingPart = profile.rating ? Math.min(1, Math.max(0, (profile.rating - 3.5) / 1.5)) : 0.6;
  const completePart = Math.min(1, Math.max(0, (profile.completenessPercent || 0) / 100));
  const convBonus = (profile.hasBooking ? 0.5 : 0) + (profile.hasTalktalk ? 0.5 : 0);
  const ratio = Math.min(1, ratingPart * 0.45 + completePart * 0.45 + convBonus * 0.1);
  const total = Math.round(maxPoints * ratio);

  let ratingScore = Math.round(maxPoints * 0.45 * ratingPart);
  let completenessScore = Math.round(maxPoints * 0.45 * completePart);
  let convScore = convBonus === 0 ? 0 : Math.round(maxPoints * 0.1 * convBonus);

  const diff = total - (ratingScore + completenessScore + convScore);
  if (diff !== 0) {
    if (completePart >= ratingPart) {
      completenessScore = Math.max(0, completenessScore + diff);
    } else {
      ratingScore = Math.max(0, ratingScore + diff);
    }
    const afterDiff = total - (ratingScore + completenessScore + convScore);
    if (afterDiff !== 0) {
      ratingScore = Math.max(0, ratingScore + afterDiff);
    }
  }

  let bookingScore = 0;
  let talktalkScore = 0;
  if (convScore > 0) {
    if (profile.hasBooking && profile.hasTalktalk) {
      bookingScore = Math.ceil(convScore / 2);
      talktalkScore = convScore - bookingScore;
    } else if (profile.hasBooking) {
      bookingScore = convScore;
    } else if (profile.hasTalktalk) {
      talktalkScore = convScore;
    }
  }

  return {
    total,
    maxPoints,
    ratingScore,
    ratingMax,
    ratingPart,
    completenessScore,
    completenessMax,
    completePart,
    convScore,
    convMax,
    bookingScore,
    talktalkScore
  };
}

export interface PlaceDetailedScoreBreakdown {
  mode: 'keyword' | 'standalone' | 'empty';
  scopeLabel: string;
  totalScore: number;
  grade: string;
  rankScore: number;
  rankMax: number;
  reviewScore: number;
  reviewMax: number;
  visitorReviewScore: number;
  blogReviewScore: number;
  profileScore: number;
  profileMax: number;
  completenessScore: number;
  completenessMax: number;
  ratingScore: number;
  ratingMax: number;
  convScore: number;
  convMax: number;
  bookingScore: number;
  talktalkScore: number;
  visitorReviews: number;
  blogReviews: number;
  totalReviews: number;
  reviewBenchmark: number;
  benchmarkLabel: string;
  avgRating: number | null;
  hasMissingRatingFallback: boolean;
  avgCompletenessPercent: number;
  missingFields: string[];
  hasBookingCount: number;
  hasTalktalkCount: number;
  storeCount: number;
  keywordRanks: Array<{
    storeKeyword: string;
    targetKeyword: string;
    rank: number | null;
    rankScore: number;
    myTotalReviews: number;
    avgTop5Reviews: number;
    reviewScore: number;
    profileScore: number;
    totalScore: number;
  }>;
}

function splitReviewScoreByType(
  reviewScore: number,
  visitorReviews: number,
  blogReviews: number
): { visitorReviewScore: number; blogReviewScore: number } {
  if (reviewScore <= 0) return { visitorReviewScore: 0, blogReviewScore: 0 };
  const total = visitorReviews + blogReviews;
  if (total <= 0) return { visitorReviewScore: reviewScore, blogReviewScore: 0 };
  const visitorReviewScore = Math.round((reviewScore * visitorReviews) / total);
  const blogReviewScore = Math.max(0, reviewScore - visitorReviewScore);
  return { visitorReviewScore, blogReviewScore };
}

export function computePlaceDetailedBreakdown(params: {
  breakdowns: PlaceKeywordRankItem[];
  profiles: PlaceStoreProfile[];
  weights: PlaceScoreWeights;
  gradeThresholds: CompetitivenessGradeThresholds;
  storeKeywordFilter?: string;
}): PlaceDetailedScoreBreakdown {
  const { breakdowns, profiles, weights, gradeThresholds, storeKeywordFilter } = params;

  const filteredBreakdowns = storeKeywordFilter
    ? (breakdowns || []).filter((b) => b.storeKeyword === storeKeywordFilter)
    : breakdowns || [];
  const filteredProfiles = storeKeywordFilter
    ? (profiles || []).filter((p) => p.storeKeyword === storeKeywordFilter)
    : profiles || [];

  const validProfiles = filteredProfiles.filter((p) => !p.error && p.placeId);
  const metrics = computePlaceOverallMetrics({
    breakdowns: filteredBreakdowns,
    profiles: filteredProfiles,
    weights,
    gradeThresholds
  });

  const scopeLabel = storeKeywordFilter || '전체 매장 평균';

  if (metrics.breakdowns.length === 0 && validProfiles.length === 0) {
    return {
      mode: 'empty',
      scopeLabel,
      totalScore: 0,
      grade: metrics.grade,
      rankScore: 0,
      rankMax: 0,
      reviewScore: 0,
      reviewMax: 0,
      visitorReviewScore: 0,
      blogReviewScore: 0,
      profileScore: 0,
      profileMax: 0,
      completenessScore: 0,
      completenessMax: 0,
      ratingScore: 0,
      ratingMax: 0,
      convScore: 0,
      convMax: 0,
      bookingScore: 0,
      talktalkScore: 0,
      visitorReviews: 0,
      blogReviews: 0,
      totalReviews: 0,
      reviewBenchmark: weights.targetReviewBenchmark || 500,
      benchmarkLabel: '목표 리뷰 기준',
      avgRating: null,
      hasMissingRatingFallback: false,
      avgCompletenessPercent: 0,
      missingFields: [],
      hasBookingCount: 0,
      hasTalktalkCount: 0,
      storeCount: 0,
      keywordRanks: []
    };
  }

  const isKeywordMode = metrics.breakdowns.length > 0;
  const profileMax = isKeywordMode ? weights.profileQualityMax : 30;
  const rankMax = isKeywordMode
    ? Math.max(
        weights.rankTop3Score,
        weights.rankTop5Score,
        weights.rankTop15Score,
        weights.rankTop30Score,
        0
      )
    : 0;
  const reviewMax = isKeywordMode ? weights.reviewCompetitivenessMax : 70;

  const profileSourceList =
    validProfiles.length > 0
      ? validProfiles
      : filteredBreakdowns.map((b) => ({
          storeKeyword: b.storeKeyword,
          placeUrl: '',
          placeId: b.placeId,
          placeName: b.placeName,
          category: '',
          roadAddress: '',
          visitorReviews: b.myVisitorReviews,
          blogReviews: b.myBlogReviews,
          totalReviews: b.myTotalReviews,
          rating: null,
          textReviews: 0,
          hasBooking: false,
          hasTalktalk: false,
          missingFields: [],
          completenessPercent: 0
        }));

  const profileBreakdowns = profileSourceList.map((p) =>
    computePlaceProfileQualityBreakdown(p, profileMax)
  );
  const countP = Math.max(1, profileBreakdowns.length);

  let completenessScore = Math.round(
    profileBreakdowns.reduce((s, b) => s + b.completenessScore, 0) / countP
  );
  let ratingScore = Math.round(
    profileBreakdowns.reduce((s, b) => s + b.ratingScore, 0) / countP
  );
  let convScore = Math.round(
    profileBreakdowns.reduce((s, b) => s + b.convScore, 0) / countP
  );

  // Reconcile rounding so sub-items add up EXACTLY to overallProfileScore
  const profileDiff = metrics.overallProfileScore - (completenessScore + ratingScore + convScore);
  if (profileDiff !== 0) {
    if (completenessScore >= ratingScore) {
      completenessScore = Math.max(0, completenessScore + profileDiff);
    } else {
      ratingScore = Math.max(0, ratingScore + profileDiff);
    }
    const rem = metrics.overallProfileScore - (completenessScore + ratingScore + convScore);
    if (rem !== 0) {
      ratingScore = Math.max(0, ratingScore + rem);
    }
  }

  const bookingCount = profileSourceList.filter((p) => p.hasBooking).length;
  const talktalkCount = profileSourceList.filter((p) => p.hasTalktalk).length;
  let bookingScore = 0;
  let talktalkScore = 0;
  if (convScore > 0) {
    if (bookingCount > 0 && talktalkCount > 0) {
      bookingScore = Math.round((convScore * bookingCount) / (bookingCount + talktalkCount));
      talktalkScore = Math.max(0, convScore - bookingScore);
    } else if (bookingCount > 0) {
      bookingScore = convScore;
    } else if (talktalkCount > 0) {
      talktalkScore = convScore;
    }
  }

  const avgVisitorReviews = Math.round(
    profileSourceList.reduce((s, p) => s + (p.visitorReviews || 0), 0) / countP
  );
  const avgBlogReviews = Math.round(
    profileSourceList.reduce((s, p) => s + (p.blogReviews || 0), 0) / countP
  );
  const avgTotalReviews = avgVisitorReviews + avgBlogReviews;

  const { visitorReviewScore, blogReviewScore } = splitReviewScoreByType(
    metrics.overallReviewScore,
    avgVisitorReviews,
    avgBlogReviews
  );

  const rated = profileSourceList
    .map((p) => p.rating)
    .filter((r): r is number => typeof r === 'number' && r > 0);
  const avgRating =
    rated.length > 0 ? Math.round((rated.reduce((s, r) => s + r, 0) / rated.length) * 100) / 100 : null;
  const hasMissingRatingFallback = rated.length < profileSourceList.length;

  const avgCompletenessPercent = Math.round(
    profileSourceList.reduce((s, p) => s + (p.completenessPercent || 0), 0) / countP
  );
  const missingFields = Array.from(
    new Set(profileSourceList.flatMap((p) => p.missingFields || []).filter(Boolean))
  );

  const avgTop5AcrossBreakdowns =
    isKeywordMode && metrics.breakdowns.some((b) => b.avgTop5Reviews > 0)
      ? Math.round(
          metrics.breakdowns
            .filter((b) => b.avgTop5Reviews > 0)
            .reduce((s, b) => s + b.avgTop5Reviews, 0) /
            Math.max(1, metrics.breakdowns.filter((b) => b.avgTop5Reviews > 0).length)
        )
      : 0;

  const reviewBenchmark =
    isKeywordMode && avgTop5AcrossBreakdowns > 0
      ? avgTop5AcrossBreakdowns
      : Math.max(50, weights.targetReviewBenchmark || 500);
  const benchmarkLabel =
    isKeywordMode && avgTop5AcrossBreakdowns > 0
      ? 'TOP 5 경쟁사 평균 리뷰'
      : '목표 리뷰 기준';

  return {
    mode: isKeywordMode ? 'keyword' : 'standalone',
    scopeLabel,
    totalScore: metrics.overallScore,
    grade: metrics.grade,
    rankScore: metrics.overallRankScore,
    rankMax,
    reviewScore: metrics.overallReviewScore,
    reviewMax,
    visitorReviewScore,
    blogReviewScore,
    profileScore: metrics.overallProfileScore,
    profileMax,
    completenessScore,
    completenessMax: Math.round(profileMax * 0.45 * 10) / 10,
    ratingScore,
    ratingMax: Math.round(profileMax * 0.45 * 10) / 10,
    convScore,
    convMax: Math.round(profileMax * 0.1 * 10) / 10,
    bookingScore,
    talktalkScore,
    visitorReviews: avgVisitorReviews,
    blogReviews: avgBlogReviews,
    totalReviews: avgTotalReviews,
    reviewBenchmark,
    benchmarkLabel,
    avgRating,
    hasMissingRatingFallback,
    avgCompletenessPercent,
    missingFields,
    hasBookingCount: bookingCount,
    hasTalktalkCount: talktalkCount,
    storeCount: profileSourceList.length,
    keywordRanks: metrics.breakdowns.map((b) => ({
      storeKeyword: b.storeKeyword,
      targetKeyword: b.targetKeyword,
      rank: b.rank,
      rankScore: b.rankScore,
      myTotalReviews: b.myTotalReviews,
      avgTop5Reviews: b.avgTop5Reviews,
      reviewScore: b.reviewScore,
      profileScore: b.profileScore,
      totalScore: b.totalScore
    }))
  };
}

