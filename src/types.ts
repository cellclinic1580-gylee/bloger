export type WorkspaceView = 'home' | 'workspace' | 'tracker' | 'history' | 'database' | 'relevance-crm' | 'web-competitiveness' | 'place-score';

export interface RelevanceLink {
  title: string;
  link: string;
  postDate?: string;
}

export interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  content: string;
}

export interface BlogResult {
  rank: number;
  username: string;
  blog_name: string;
  url: string;
  author: string;
  title: string;
  profile_text: string;
  recent_posts: string[];
  contact: string;
  category: string;
  update_date: string;
  tags?: string;
  total_score?: number;
  exposure_score?: number;
  suitability_score?: number;
  quality_score?: number;
  grade?: string;
  ai_opinion?: string;
  followers?: string;
  total_posts?: string;
  final_comment?: string;
  sent_email?: string;
  is_sent?: boolean;
  sent_date?: string;

  contact_status?: '기록있음' | 'NEW';
  relevance_links?: RelevanceLink[];
  isLoadingRelevance?: boolean;
  search_datetime?: string;
  search_keyword?: string;
}

export interface SearchHistoryItem {
  id: string;
  keyword: string;
  device: 'PC' | 'Mobile';
  searchTab: 'VIEW' | '통합검색';
  limit: number;
  useAiAnalysis: boolean;
  timestamp: string;
  resultsCount: number;
  results?: BlogResult[];
}

export type DbRowSource = 'search_history' | 'saved_search' | 'relevance_crm';

export interface DbExcelRow extends BlogResult {
  id: string;
  dbDocId: string;
  search_datetime: string;
  search_keyword: string;
  created_at_raw?: any;
  dbSource?: DbRowSource;
  historyDocId?: string;
  savedDocIds?: string[];
}

export interface KeywordSummary {
  keyword: string;
  isPinned: boolean;
  runCount: number;
  lastTimestamp?: string;
  lastDevice: 'PC' | 'Mobile';
  lastSearchTab: 'VIEW' | '통합검색';
  lastLimit: number;
  lastUseAi: boolean;
  totalDiscovered: number;
  sGradeCount: number;
  aGradeCount: number;
  avgScore: number | null;
  emailedCount: number;
  isSavedInDb: boolean;
  latestHistoryItem?: SearchHistoryItem;
}

export interface RankCheckItem {
  rank: number;
  username: string;
  blog_name: string;
  author: string;
  title: string;
  url: string;
  publishDate: string; // YYYY-MM-DD
  matchesTarget: boolean;
}

export interface RankSnapshot {
  id: string;
  keyword: string;
  targetEntity: string;
  device: 'PC' | 'Mobile';
  searchTab: 'VIEW' | '통합검색';
  bestRank: number | null;
  matchedRanks: number[];
  totalScanned: number;
  timestamp: string;
  items: RankCheckItem[];
}

export interface RelatedKeywordItem {
  keyword: string;
  source: 'searchad' | 'autocomplete' | 'both';
  monthlyPcQcCnt: number | string | null;
  monthlyMobileQcCnt: number | string | null;
  monthlyTotalCnt: number | null;
  monthlyAvePcClkCnt?: number | null;
  monthlyAveMobileClkCnt?: number | null;
  compIdx?: string | null;
}

export interface NaverAdCredentials {
  customerId: string;
  accessLicense: string;
  secretKey: string;
  updatedAt?: string;
}

export interface RelevanceCustomer {
  id?: string;
  userId?: string;
  blog_name: string;
  author: string;
  username: string;
  email: string;
  relevance_keyword: string;
  search_keyword?: string;
  grade: string;
  total_score?: number;
  category: string;
  followers: string;
  total_posts: string;
  is_sent: boolean;
  sent_date: string;
  sent_email: string;
  visit_date: string;
  visit_dates?: string[];
  real_name?: string;
  age?: string;
  phone?: string;
  memo?: string;
  relevance_links?: RelevanceLink[];
  source: 'auto' | 'manual';
  createdAt?: any;
  updatedAt?: any;
}

export interface CompetitivenessScoreWeights {
  page1Weight: number;
  page2Weight: number;
  page3PlusWeight: number;
  dailyPostWeight: number;
}

export interface CompetitivenessGradeThresholds {
  sMin: number;
  aMin: number;
  bMin: number;
}

export interface CompetitivenessScoreConfig {
  storeKeywords: string[];
  targetKeywords: string[];
  exposureStartDate: string; // YYYY-MM-DD
  exposureEndDate: string; // YYYY-MM-DD
  scoringPeriodDays: number; // e.g., 1, 3, 7, 14, 30 (0 = entire exposure range)
  pageSize: number; // 10, 15, 30
  maxPages: number; // 3, 5, 10
  weights: CompetitivenessScoreWeights;
  gradeThresholds: CompetitivenessGradeThresholds;
  updatedAt?: string;
}

export interface CompetitivenessMatchedPost {
  rank: number;
  page: number;
  title: string;
  url: string;
  blogName: string;
  publishDate: string;
  matchedStoreKeywords?: string[];
}

export interface CompetitivenessKeywordBreakdown {
  keyword: string;
  totalSearchResults: number;
  totalScanned: number;
  totalMatched: number;
  bestRank: number | null;
  bestPage: number | null;
  pageCounts: number[];
  sharePercent: number;
  keywordScore: number;
  matchedPosts: CompetitivenessMatchedPost[];
}

export interface DailyExposurePostItem {
  title: string;
  url: string;
  blogName: string;
  keyword: string;
}

export interface DailyExposurePoint {
  date: string; // YYYY-MM-DD
  postCount: number;
  cumulativeCount: number;
  windowExposureCount: number;
  dailyScore: number;
  pageScore: number;
  activityScore: number;
  scoreDelta: number | null;
  grade: string;
  isMeasuredSnapshot: boolean;
  posts: DailyExposurePostItem[];
}

export interface WebCompetitivenessSnapshot {
  id?: string;
  userId?: string;
  dateKey: string; // YYYY-MM-DD
  measuredAt: string; // ISO
  storeKeywords: string[];
  targetKeywords: string[];
  exposureStartDate: string;
  exposureEndDate: string;
  scoringPeriodDays: number;
  pageSize: number;
  maxPages: number;
  totalAllTimeExposure: number;
  allTimeByKeyword?: Record<string, number>;
  periodTotalExposure: number;
  scoringWindowExposure: number;
  totalTargetMatched: number;
  page1TotalCount: number;
  pageScore: number;
  activityScore: number;
  overallScore: number;
  grade: string;
  keywordBreakdown: CompetitivenessKeywordBreakdown[];
  dailyPostsRaw: Record<
    string,
    { count: number; byKeyword?: Record<string, number>; posts: DailyExposurePostItem[] }
  >;
  createdAt?: any;
  updatedAt?: any;
}

export interface PlaceStorePlaceEntry {
  storeKeyword: string;
  placeUrl: string;
}

export interface PlaceScoreWeights {
  rankTop3Score: number;
  rankTop5Score: number;
  rankTop15Score: number;
  rankTop30Score: number;
  reviewCompetitivenessMax: number;
  profileQualityMax: number;
  targetReviewBenchmark: number;
}

export interface PlaceScoreConfig {
  storePlaces: PlaceStorePlaceEntry[];
  targetKeywords: string[];
  exposureStartDate: string; // YYYY-MM-DD
  exposureEndDate: string; // YYYY-MM-DD
  maxRankScan: number; // 10, 20, 30
  weights: PlaceScoreWeights;
  gradeThresholds: CompetitivenessGradeThresholds;
  updatedAt?: string;
}

export interface PlaceCompetitorItem {
  rank: number;
  placeId: string;
  name: string;
  category: string;
  roadAddress: string;
  visitorReviews: number;
  blogReviews: number;
  totalReviews: number;
  rating: number | null;
}

export interface PlaceStoreProfile {
  storeKeyword: string;
  placeUrl: string;
  placeId: string;
  placeName: string;
  category: string;
  roadAddress: string;
  visitorReviews: number;
  blogReviews: number;
  totalReviews: number;
  rating: number | null;
  textReviews: number;
  hasBooking: boolean;
  hasTalktalk: boolean;
  missingFields: string[];
  completenessPercent: number;
  error?: string;
}

export interface PlaceKeywordRankItem {
  storeKeyword: string;
  placeId: string;
  placeName: string;
  targetKeyword: string;
  totalPlaces: number;
  scannedCount: number;
  rank: number | null;
  myVisitorReviews: number;
  myBlogReviews: number;
  myTotalReviews: number;
  avgTop5Reviews: number;
  avgTop5VisitorReviews: number;
  avgTop5BlogReviews: number;
  topCompetitors: PlaceCompetitorItem[];
  rankScore: number;
  reviewScore: number;
  profileScore: number;
  totalScore: number;
  source: 'graphql' | 'mobile_fallback';
}

export interface PlaceScoreSnapshot {
  id?: string;
  userId?: string;
  dateKey: string; // YYYY-MM-DD
  measuredAt: string; // ISO
  storePlaces: PlaceStorePlaceEntry[];
  targetKeywords: string[];
  maxRankScan: number;
  storeProfiles: PlaceStoreProfile[];
  keywordBreakdowns: PlaceKeywordRankItem[];
  overallRankScore: number;
  overallReviewScore: number;
  overallProfileScore: number;
  overallScore: number;
  grade: string;
  totalReviewsSum: number;
  avgRating: number | null;
  bestRank: number | null;
  top5KeywordCount: number;
  createdAt?: any;
  updatedAt?: any;
}

