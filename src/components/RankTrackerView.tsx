import React, { useMemo, useState } from 'react';
import axios from 'axios';
import * as XLSX from 'xlsx';
import {
  Search,
  Loader2,
  TrendingUp,
  Calendar,
  Download,
  ExternalLink,
  Pin,
  Trash2,
  CheckCircle2,
  Building2,
  Sparkles,
  X,
  Smartphone,
  Monitor,
  Flame,
  Gem,
  Compass,
  RefreshCw,
  Layers,
  Tag
} from 'lucide-react';
import {
  RankCheckItem,
  RankSnapshot,
  RelatedKeywordItem,
  SearchHistoryItem,
  NaverAdCredentials
} from '../types';

export const POPULAR_INSPIRATION_KEYWORDS = [
  { label: '다이어트 식단', cat: '헬스·식품' },
  { label: '성수 핫플', cat: '트렌드' },
  { label: '피부장벽 크림', cat: '뷰티' },
  { label: '제주도 여행 코스', cat: '여행' },
  { label: '캠핑용품 추천', cat: '취미' },
  { label: '직장인 부업', cat: '비즈니스' },
  { label: '원룸 인테리어', cat: '인테리어' },
  { label: '아이폰 16 케이스', cat: 'IT·쇼핑' },
  { label: '강남 맛집', cat: '로컬' }
];

interface RankTrackerViewProps {
  initialKeyword: string;
  initialTargetEntity: string;
  rankSnapshots: RankSnapshot[];
  searchHistory: SearchHistoryItem[];
  trackedKeywords: string[];
  naverAdCredentials?: NaverAdCredentials;
  onOpenNaverApiSettings?: () => void;
  onSaveRankSnapshot: (snapshot: RankSnapshot) => Promise<void>;
  onDeleteRankSnapshot: (id: string) => Promise<void>;
  onAddTrackedKeyword: (kw: string) => void;
  onRunFullPipeline: (kw: string) => void;
}

type PeriodPreset = '7d' | '14d' | '30d' | 'all' | 'custom';

function toDateInputString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPresetDates(preset: Exclude<PeriodPreset, 'custom'>): { start: string; end: string } {
  const now = new Date();
  const end = toDateInputString(now);
  if (preset === 'all') {
    return { start: '2020-01-01', end };
  }
  const days = preset === '7d' ? 6 : preset === '14d' ? 13 : 29;
  const startDt = new Date(now);
  startDt.setDate(startDt.getDate() - days);
  return { start: toDateInputString(startDt), end };
}

function formatShortTimestamp(ts: string): string {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return ts;
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}.${dd} ${hh}:${min}`;
}

export const RankTrackerView: React.FC<RankTrackerViewProps> = ({
  initialKeyword,
  initialTargetEntity,
  rankSnapshots,
  searchHistory,
  trackedKeywords,
  naverAdCredentials,
  onOpenNaverApiSettings,
  onSaveRankSnapshot,
  onDeleteRankSnapshot,
  onAddTrackedKeyword,
  onRunFullPipeline
}) => {
  const defaultRange = getPresetDates('30d');

  const [kwInput, setKwInput] = useState(initialKeyword || '');
  const [targetEntityInput, setTargetEntityInput] = useState(initialTargetEntity || '');
  const [device, setDevice] = useState<'PC' | 'Mobile'>('PC');
  const [searchTab, setSearchTab] = useState<'VIEW' | '통합검색'>('VIEW');
  const [scanLimit, setScanLimit] = useState(50);

  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('30d');
  const [startDate, setStartDate] = useState(defaultRange.start);
  const [endDate, setEndDate] = useState(defaultRange.end);

  // Rank Check State
  const [rankLoading, setRankLoading] = useState(false);
  const [rankError, setRankError] = useState('');
  const [latestRankData, setLatestRankData] = useState<{
    keyword: string;
    targetEntity: string;
    checkedAt: string;
    totalScanned: number;
    bestRank: number | null;
    matchedRanks: number[];
    items: RankCheckItem[];
  } | null>(null);
  const [rankListFilter, setRankListFilter] = useState<'all' | 'period' | 'target'>('all');

  // Related Keywords State
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [relatedError, setRelatedError] = useState('');
  const [relatedResult, setRelatedResult] = useState<{
    keyword: string;
    searchAdConfigured: boolean;
    searchAdError: string;
    items: RelatedKeywordItem[];
  } | null>(null);
  const [relatedFilterText, setRelatedFilterText] = useState('');
  const [relatedSortBy, setRelatedSortBy] = useState<'total' | 'pc' | 'mobile' | 'alpha'>('total');
  const [relatedSegment, setRelatedSegment] = useState<'all' | 'golden' | 'mobile' | 'longtail' | 'high'>('all');

  const handleSelectPreset = (preset: Exclude<PeriodPreset, 'custom'>) => {
    setPeriodPreset(preset);
    const range = getPresetDates(preset);
    setStartDate(range.start);
    setEndDate(range.end);
  };

  const runRankCheck = async (targetKw?: string) => {
    const activeKw = (targetKw ?? kwInput).trim();
    if (!activeKw) return;

    if (targetKw) setKwInput(activeKw);
    setRankLoading(true);
    setRankError('');

    try {
      const res = await axios.post('/api/rank-check', {
        keyword: activeKw,
        targetEntity: targetEntityInput.trim(),
        device,
        searchTab,
        limit: scanLimit
      });

      const data = res.data;
      setLatestRankData({
        keyword: data.keyword,
        targetEntity: data.targetEntity || '',
        checkedAt: data.checkedAt,
        totalScanned: data.totalScanned,
        bestRank: data.bestRank,
        matchedRanks: data.matchedRanks || [],
        items: data.items || []
      });

      const snapshot: RankSnapshot = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        keyword: data.keyword,
        targetEntity: data.targetEntity || '',
        device: data.device,
        searchTab: data.searchTab,
        bestRank: data.bestRank,
        matchedRanks: data.matchedRanks || [],
        totalScanned: data.totalScanned,
        timestamp: data.checkedAt || new Date().toISOString(),
        items: data.items || []
      };

      await onSaveRankSnapshot(snapshot);
    } catch (err: any) {
      setRankError(err.response?.data?.error || err.message || '순위 측정 중 오류가 발생했습니다.');
    } finally {
      setRankLoading(false);
    }
  };

  const runRelatedKeywords = async (targetKw?: string) => {
    const activeKw = (targetKw ?? kwInput).trim();
    if (!activeKw) return;

    if (targetKw) setKwInput(activeKw);
    setRelatedLoading(true);
    setRelatedError('');

    try {
      const res = await axios.post('/api/related-keywords', {
        keyword: activeKw,
        credentials: naverAdCredentials
      });
      setRelatedResult({
        keyword: res.data.keyword,
        searchAdConfigured: Boolean(res.data.searchAdConfigured),
        searchAdError: res.data.searchAdError || '',
        items: res.data.items || []
      });
    } catch (err: any) {
      setRelatedError(err.response?.data?.error || err.message || '관련검색어 조회 중 오류가 발생했습니다.');
    } finally {
      setRelatedLoading(false);
    }
  };

  const handleRunBoth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kwInput.trim()) return;
    await Promise.all([runRankCheck(), runRelatedKeywords()]);
  };

  const handleExploreKeyword = async (targetKw: string) => {
    const cleanKw = targetKw.trim();
    if (!cleanKw) return;
    setKwInput(cleanKw);
    await Promise.all([runRankCheck(cleanKw), runRelatedKeywords(cleanKw)]);
  };

  // Combine rank_snapshots + matching searchHistory records for the active keyword within [startDate, endDate]
  const activeKeywordForSeries = (latestRankData?.keyword || kwInput).trim();

  const timelineSnapshots = useMemo(() => {
    if (!activeKeywordForSeries) return [];

    const cleanTarget = targetEntityInput.trim().toLowerCase();
    const targetTerms = cleanTarget
      .split(/[\n,;]+/)
      .map((s) => {
        const clean = s.trim();
        const urlMatch = clean.match(/blog\.naver\.com\/([a-zA-Z0-9_-]+)/i);
        return urlMatch ? urlMatch[1].toLowerCase() : clean.toLowerCase();
      })
      .filter(Boolean);

    const points: {
      id: string;
      source: 'snapshot' | 'history';
      timestamp: string;
      dateStr: string;
      device: 'PC' | 'Mobile';
      searchTab: 'VIEW' | '통합검색';
      targetEntity: string;
      bestRank: number | null;
      totalScanned: number;
    }[] = [];

    rankSnapshots.forEach((snap) => {
      if (snap.keyword.trim() !== activeKeywordForSeries) return;
      const dStr = snap.timestamp.slice(0, 10);
      if (startDate && dStr < startDate) return;
      if (endDate && dStr > endDate) return;

      // Recompute bestRank dynamically if user changed targetEntityInput
      let bestRank = snap.bestRank;
      if (targetTerms.length > 0 && snap.items && snap.items.length > 0) {
        const matches = snap.items.filter((it) =>
          targetTerms.some(
            (t) =>
              it.username.toLowerCase().includes(t) ||
              it.blog_name.toLowerCase().includes(t) ||
              it.author.toLowerCase().includes(t) ||
              it.title.toLowerCase().includes(t) ||
              it.url.toLowerCase().includes(t)
          )
        );
        bestRank = matches.length > 0 ? Math.min(...matches.map((m) => m.rank)) : null;
      }

      points.push({
        id: snap.id,
        source: 'snapshot',
        timestamp: snap.timestamp,
        dateStr: dStr,
        device: snap.device,
        searchTab: snap.searchTab,
        targetEntity: snap.targetEntity || targetEntityInput.trim(),
        bestRank,
        totalScanned: snap.totalScanned
      });
    });

    // Also include existing searchHistory runs for this keyword
    searchHistory.forEach((hist) => {
      if (hist.keyword.trim() !== activeKeywordForSeries) return;
      const dStr = hist.timestamp.slice(0, 10);
      if (startDate && dStr < startDate) return;
      if (endDate && dStr > endDate) return;

      // Avoid duplicating if a snapshot was recorded within 30s
      const histMs = new Date(hist.timestamp).getTime();
      const hasCloseSnapshot = points.some(
        (p) => p.source === 'snapshot' && Math.abs(new Date(p.timestamp).getTime() - histMs) < 30000
      );
      if (hasCloseSnapshot) return;

      let bestRank: number | null = null;
      if (targetTerms.length > 0 && hist.results && hist.results.length > 0) {
        const matches = hist.results.filter((r) =>
          targetTerms.some(
            (t) =>
              (r.username || '').toLowerCase().includes(t) ||
              (r.blog_name || '').toLowerCase().includes(t) ||
              (r.author || '').toLowerCase().includes(t) ||
              (r.title || '').toLowerCase().includes(t) ||
              (r.url || '').toLowerCase().includes(t)
          )
        );
        bestRank = matches.length > 0 ? Math.min(...matches.map((m) => m.rank)) : null;
      }

      points.push({
        id: hist.id,
        source: 'history',
        timestamp: hist.timestamp,
        dateStr: dStr,
        device: hist.device,
        searchTab: hist.searchTab,
        targetEntity: targetEntityInput.trim(),
        bestRank,
        totalScanned: hist.resultsCount || hist.results?.length || hist.limit
      });
    });

    return points.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  }, [activeKeywordForSeries, rankSnapshots, searchHistory, startDate, endDate, targetEntityInput]);

  // Period statistics from timelineSnapshots
  const periodRankStats = useMemo(() => {
    const validRanks = timelineSnapshots
      .map((p) => p.bestRank)
      .filter((r): r is number => typeof r === 'number' && r > 0);
    if (validRanks.length === 0) {
      return { best: null, worst: null, avg: null, measuredCount: timelineSnapshots.length };
    }
    const best = Math.min(...validRanks);
    const worst = Math.max(...validRanks);
    const avg = Math.round((validRanks.reduce((a, b) => a + b, 0) / validRanks.length) * 10) / 10;
    return { best, worst, avg, measuredCount: timelineSnapshots.length };
  }, [timelineSnapshots]);

  // Posts published inside [startDate, endDate] in the current crawled rank list
  const itemsInPeriod = useMemo(() => {
    if (!latestRankData) return [];
    return latestRankData.items.filter((item) => {
      if (!item.publishDate) return false;
      if (startDate && item.publishDate < startDate) return false;
      if (endDate && item.publishDate > endDate) return false;
      return true;
    });
  }, [latestRankData, startDate, endDate]);

  const displayedRankItems = useMemo(() => {
    if (!latestRankData) return [];
    if (rankListFilter === 'period') return itemsInPeriod;
    if (rankListFilter === 'target') return latestRankData.items.filter((it) => it.matchesTarget);
    return latestRankData.items;
  }, [latestRankData, rankListFilter, itemsInPeriod]);

  // Segment counts for quick discovery tabs
  const relatedSegmentCounts = useMemo(() => {
    if (!relatedResult) return { all: 0, golden: 0, mobile: 0, longtail: 0, high: 0 };
    const items = relatedResult.items;
    let golden = 0;
    let mobile = 0;
    let longtail = 0;
    let high = 0;

    items.forEach((it) => {
      const tot = it.monthlyTotalCnt ?? 0;
      const pc = typeof it.monthlyPcQcCnt === 'number' ? it.monthlyPcQcCnt : 0;
      const mo = typeof it.monthlyMobileQcCnt === 'number' ? it.monthlyMobileQcCnt : 0;
      const sum = pc + mo;

      if ((it.compIdx === '낮음' || it.compIdx === '보통' || !it.compIdx) && tot >= 300) {
        golden++;
      }
      if (sum > 0 && mo / sum >= 0.7) {
        mobile++;
      }
      if (it.keyword.trim().split(/\s+/).length >= 3 || it.keyword.length >= 9) {
        longtail++;
      }
      if (tot >= 3000) {
        high++;
      }
    });

    return { all: items.length, golden, mobile, longtail, high };
  }, [relatedResult]);

  // Filtered & sorted related keywords
  const filteredRelatedKeywords = useMemo(() => {
    if (!relatedResult) return [];
    const q = relatedFilterText.trim().toLowerCase();
    let filtered = relatedResult.items.filter((it) => !q || it.keyword.toLowerCase().includes(q));

    if (relatedSegment === 'golden') {
      filtered = filtered.filter(
        (it) =>
          (it.compIdx === '낮음' || it.compIdx === '보통' || !it.compIdx) &&
          (it.monthlyTotalCnt ?? 0) >= 300
      );
    } else if (relatedSegment === 'mobile') {
      filtered = filtered.filter((it) => {
        const pc = typeof it.monthlyPcQcCnt === 'number' ? it.monthlyPcQcCnt : 0;
        const mo = typeof it.monthlyMobileQcCnt === 'number' ? it.monthlyMobileQcCnt : 0;
        const sum = pc + mo;
        return sum > 0 && mo / sum >= 0.7;
      });
    } else if (relatedSegment === 'longtail') {
      filtered = filtered.filter(
        (it) => it.keyword.trim().split(/\s+/).length >= 3 || it.keyword.length >= 9
      );
    } else if (relatedSegment === 'high') {
      filtered = filtered.filter((it) => (it.monthlyTotalCnt ?? 0) >= 3000);
    }

    return [...filtered].sort((a, b) => {
      if (relatedSortBy === 'alpha') return a.keyword.localeCompare(b.keyword, 'ko');
      if (relatedSortBy === 'pc') {
        const ap = typeof a.monthlyPcQcCnt === 'number' ? a.monthlyPcQcCnt : a.monthlyPcQcCnt === '< 10' ? 5 : -1;
        const bp = typeof b.monthlyPcQcCnt === 'number' ? b.monthlyPcQcCnt : b.monthlyPcQcCnt === '< 10' ? 5 : -1;
        return bp - ap;
      }
      if (relatedSortBy === 'mobile') {
        const am =
          typeof a.monthlyMobileQcCnt === 'number'
            ? a.monthlyMobileQcCnt
            : a.monthlyMobileQcCnt === '< 10'
            ? 5
            : -1;
        const bm =
          typeof b.monthlyMobileQcCnt === 'number'
            ? b.monthlyMobileQcCnt
            : b.monthlyMobileQcCnt === '< 10'
            ? 5
            : -1;
        return bm - am;
      }
      const at = a.monthlyTotalCnt ?? -1;
      const bt = b.monthlyTotalCnt ?? -1;
      if (bt !== at) return bt - at;
      return a.keyword.localeCompare(b.keyword, 'ko');
    });
  }, [relatedResult, relatedFilterText, relatedSortBy, relatedSegment]);

  // Main keyword search volume (if returned by Search Ad API)
  const mainKeywordVolume = useMemo(() => {
    if (!relatedResult) return null;
    const seedClean = relatedResult.keyword.replace(/\s+/g, '').toLowerCase();
    const match = relatedResult.items.find(
      (it) => it.keyword.replace(/\s+/g, '').toLowerCase() === seedClean
    );
    return match || null;
  }, [relatedResult]);

  // Comprehensive Keyword Insights
  const keywordInsights = useMemo(() => {
    let pcCnt = 0;
    let moCnt = 0;
    let totalCnt = 0;
    let compIdx: string | null = null;
    let aveClk: number | null = null;

    if (mainKeywordVolume) {
      pcCnt = typeof mainKeywordVolume.monthlyPcQcCnt === 'number' ? mainKeywordVolume.monthlyPcQcCnt : 0;
      moCnt = typeof mainKeywordVolume.monthlyMobileQcCnt === 'number' ? mainKeywordVolume.monthlyMobileQcCnt : 0;
      totalCnt = mainKeywordVolume.monthlyTotalCnt || (pcCnt + moCnt);
      compIdx = mainKeywordVolume.compIdx || null;
      aveClk = (mainKeywordVolume.monthlyAvePcClkCnt || 0) + (mainKeywordVolume.monthlyAveMobileClkCnt || 0);
    } else if (relatedResult && relatedResult.items.length > 0) {
      const first = relatedResult.items[0];
      compIdx = first.compIdx || null;
    }

    const moRatio = totalCnt > 0 ? Math.round((moCnt / totalCnt) * 100) : null;
    const pcRatio = totalCnt > 0 ? 100 - moRatio! : null;

    // Content Pattern Insights from top ranked posts
    let freshCount = 0;
    const wordCounts: Record<string, number> = {};
    const stopWords = new Set([
      '등', '및', '위한', '수', '있는', '하는', '에서', '으로', '를', '을', '의', '에', '이', '가',
      '은', '는', '과', '와', '로', '더', '잘', '네이버', '블로그', '포스팅', '글', '사진'
    ]);

    if (latestRankData && latestRankData.items.length > 0) {
      const now = new Date();
      latestRankData.items.forEach((it) => {
        if (it.publishDate) {
          const diffDays = (now.getTime() - new Date(it.publishDate).getTime()) / (1000 * 3600 * 24);
          if (diffDays <= 30) freshCount++;
        }
        const tokens = it.title
          .replace(/<[^>]+>/g, '')
          .replace(/[^\w\sㄱ-ㅎㅏ-ㅣ가-힣]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 2 && !stopWords.has(w));
        tokens.forEach((w) => {
          wordCounts[w] = (wordCounts[w] || 0) + 1;
        });
      });
    }

    const topKeywords = Object.entries(wordCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([word, count]) => ({ word, count }));

    return {
      totalCnt,
      pcCnt,
      moCnt,
      pcRatio,
      moRatio,
      compIdx,
      aveClk,
      scannedCount: latestRankData?.items.length || 0,
      freshCount,
      freshRatio: latestRankData?.items.length
        ? Math.round((freshCount / latestRankData.items.length) * 100)
        : null,
      topKeywords
    };
  }, [mainKeywordVolume, relatedResult, latestRankData]);

  const handleExportRelatedExcel = () => {
    if (!relatedResult || filteredRelatedKeywords.length === 0) return;
    const rows = filteredRelatedKeywords.map((item, idx) => ({
      번호: idx + 1,
      연관키워드: item.keyword,
      수집출처:
        item.source === 'both'
          ? '검색광고API+자동완성'
          : item.source === 'searchad'
          ? '네이버 검색광고API'
          : '실시간 자동완성',
      '월간 PC 검색수': item.monthlyPcQcCnt ?? '-',
      '월간 모바일 검색수': item.monthlyMobileQcCnt ?? '-',
      '월간 합계 검색수': item.monthlyTotalCnt ?? '-',
      경쟁정도: item.compIdx ?? '-',
      '월평균 PC 클릭수': item.monthlyAvePcClkCnt ?? '-',
      '월평균 모바일 클릭수': item.monthlyAveMobileClkCnt ?? '-'
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 8 },
      { wch: 28 },
      { wch: 22 },
      { wch: 16 },
      { wch: 18 },
      { wch: 16 },
      { wch: 12 },
      { wch: 16 },
      { wch: 18 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Related_Keywords');
    XLSX.writeFile(wb, `naver_related_keywords_${relatedResult.keyword}.xlsx`);
  };

  // SVG Chart geometry for timeline points with valid rank
  const chartPoints = useMemo(() => {
    const ranked = timelineSnapshots.filter((p) => typeof p.bestRank === 'number' && p.bestRank > 0);
    if (ranked.length < 2) return null;

    const width = 640;
    const height = 180;
    const padX = 36;
    const padY = 22;
    const maxRank = Math.max(10, ...ranked.map((p) => p.bestRank || 10));

    const pts = ranked.map((p, i) => {
      const x = padX + (i / Math.max(1, ranked.length - 1)) * (width - padX * 2);
      const norm = ((p.bestRank || 1) - 1) / Math.max(1, maxRank - 1);
      const y = padY + norm * (height - padY * 2);
      return { ...p, x, y };
    });

    const polyline = pts.map((pt) => `${pt.x},${pt.y}`).join(' ');
    return { width, height, padX, padY, maxRank, pts, polyline };
  }, [timelineSnapshots]);

  return (
    <div className="space-y-6">
      {/* 1. Unified Rank & Related Keyword Search Form */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 shadow-2xs">
        <div className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                키워드·연관검색어 종합 탐색
              </h2>
              <span className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full inline-flex items-center gap-1">
                <Compass className="w-3.5 h-3.5 text-emerald-700" />
                <span>네이버 전체 키워드 자유 탐색</span>
              </span>
            </div>
          </div>
          <p className="text-[13px] sm:text-sm text-gray-600 mt-1 leading-relaxed">
            특정 매장이나 플레이스에 국한되지 않고, 쇼핑·뷰티·푸드·여행·라이프 등 네이버의 모든 검색 키워드를 자유롭게 탐색합니다.
            월간 검색량(PC/모바일), 경쟁도 지표, 상위 노출 콘텐츠 트렌드 및 황금 키워드까지 폭넓은 시장 인사이트를 분석합니다.
          </p>

          {/* Popular Inspiration Keyword Chips */}
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-gray-600 font-semibold inline-flex items-center gap-1 shrink-0">
              <Flame className="w-3.5 h-3.5 text-rose-500" />
              <span>추천 탐색 테마:</span>
            </span>
            {POPULAR_INSPIRATION_KEYWORDS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => handleExploreKeyword(item.label)}
                disabled={rankLoading || relatedLoading}
                className="px-2.5 py-1 bg-neutral-100 hover:bg-neutral-200 text-gray-700 rounded-full transition-colors font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <span>{item.label}</span>
                <span className="text-[10px] text-gray-600 bg-white px-1.5 py-0.2 rounded-full font-normal">
                  {item.cat}
                </span>
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleRunBoth} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6">
              <label className="block text-[13px] font-semibold text-slate-700 mb-1">
                분석 키워드 (네이버 전체 대상)
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={kwInput}
                  onChange={(e) => setKwInput(e.target.value)}
                  placeholder="예: 다이어트 식단, 성수 핫플, 피부장벽 크림, 국내 여행지, 캠핑용품..."
                  className="w-full h-10 pl-9 pr-3 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-900 placeholder:text-gray-500 focus:outline-none focus:border-brand-600"
                  required
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[13px] font-semibold text-slate-700 mb-1">
                특정 블로그 / 매장 순위 추적 <span className="text-gray-600 font-normal">(선택)</span>
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={targetEntityInput}
                  onChange={(e) => setTargetEntityInput(e.target.value)}
                  placeholder="미입력 시 전체 상위 노출 분석"
                  className="w-full h-10 pl-9 pr-3 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-900 placeholder:text-gray-500 focus:outline-none focus:border-brand-600"
                />
              </div>
            </div>

            <div className="md:col-span-3 flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1">기준 / 범위</label>
                <div className="flex gap-1.5">
                  <select
                    value={searchTab === 'VIEW' ? 'VIEW' : device === 'Mobile' ? 'Mobile' : 'PC'}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'VIEW') {
                        setSearchTab('VIEW');
                        setDevice('PC');
                      } else if (val === 'Mobile') {
                        setDevice('Mobile');
                        setSearchTab('통합검색');
                      } else {
                        setDevice('PC');
                        setSearchTab('통합검색');
                      }
                    }}
                    className="flex-1 h-10 px-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <option value="PC">PC 기준</option>
                    <option value="VIEW">VIEW 탭</option>
                    <option value="Mobile">모바일</option>
                  </select>
                  <select
                    value={scanLimit}
                    onChange={(e) => setScanLimit(Number(e.target.value))}
                    className="w-22 h-10 px-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 cursor-pointer tabular-nums"
                  >
                    <option value={30}>30위</option>
                    <option value={50}>50위</option>
                    <option value={100}>100위</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Date Period Selector + Action Buttons */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 inline-flex items-center gap-1 mr-1">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>조회 기간</span>
              </span>

              <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
                {(
                  [
                    { key: '7d', label: '최근 7일' },
                    { key: '14d', label: '최근 14일' },
                    { key: '30d', label: '최근 30일' },
                    { key: 'all', label: '전체' }
                  ] as const
                ).map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => handleSelectPreset(p.key)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      periodPreset === p.key ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setPeriodPreset('custom');
                    setStartDate(e.target.value);
                  }}
                  className="h-8 px-2 bg-white border border-slate-300 rounded-md text-xs font-mono tabular-nums text-slate-800"
                />
                <span className="text-slate-400">~</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setPeriodPreset('custom');
                    setEndDate(e.target.value);
                  }}
                  className="h-8 px-2 bg-white border border-slate-300 rounded-md text-xs font-mono tabular-nums text-slate-800"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => runRelatedKeywords()}
                disabled={relatedLoading || !kwInput.trim()}
                className="h-10 px-4 bg-white hover:bg-neutral-50 disabled:opacity-50 text-slate-800 border border-slate-300 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {relatedLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-brand-600" />}
                <span>연관검색어만 조회</span>
              </button>

              <button
                type="submit"
                disabled={rankLoading || relatedLoading || !kwInput.trim()}
                className="h-10 px-5 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {rankLoading || relatedLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>분석 진행 중...</span>
                  </>
                ) : (
                  <>
                    <TrendingUp className="w-4 h-4" />
                    <span>순위 측정 + 연관검색어 동시 분석</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {(rankError || relatedError) && (
          <div className="mt-3 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-medium text-rose-700">
            {rankError || relatedError}
          </div>
        )}
      </section>

      {/* 2. Single Unified Box KPI Strip */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
        <div className="min-w-0 pr-0 sm:pr-4">
          <div className="text-[13px] font-medium text-gray-600 truncate">
            {targetEntityInput.trim() ? '현재 타겟 순위' : '현재 1위 블로그'}
          </div>
          <div className="mt-1 sm:mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums truncate">
            {latestRankData ? (
              targetEntityInput.trim() ? (
                latestRankData.bestRank ? (
                  `${latestRankData.bestRank}위`
                ) : (
                  <span className="text-gray-600 text-base sm:text-lg">{latestRankData.totalScanned}위권 외</span>
                )
              ) : (
                <span className="text-sm sm:text-base">{latestRankData.items[0]?.blog_name || '-'}</span>
              )
            ) : (
              <span className="text-gray-500">-</span>
            )}
          </div>
          <div className="mt-1 sm:mt-1.5 text-[13px] text-gray-600 truncate tabular-nums">
            {latestRankData
              ? targetEntityInput.trim()
                ? `매칭 ${latestRankData.matchedRanks.length}건 · ${latestRankData.totalScanned}위`
                : `상위 ${latestRankData.totalScanned}위 수집`
              : '측정 시 표시'}
          </div>
        </div>

        <div className="min-w-0 pl-0 sm:pl-4 pr-0 sm:pr-4 pt-4 sm:pt-0">
          <div className="text-[13px] font-medium text-gray-600 truncate">기간 내 누적 순위</div>
          <div className="mt-1 sm:mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums truncate">
            {periodRankStats.best !== null ? (
              <>
                {periodRankStats.best}
                <span className="text-[13px] sm:text-sm font-medium text-gray-600 ml-0.5">위</span>
                <span className="text-[13px] font-normal text-gray-600 ml-1.5">평균 {periodRankStats.avg}위</span>
              </>
            ) : (
              <span className="text-gray-500">-</span>
            )}
          </div>
          <div className="mt-1 sm:mt-1.5 text-[13px] text-gray-600 tabular-nums truncate">
            기록 {periodRankStats.measuredCount}회 · {startDate} ~ {endDate}
          </div>
        </div>

        <div className="min-w-0 pl-0 sm:pl-4 pr-0 sm:pr-4 pt-4 lg:pt-0">
          <div className="text-[13px] font-medium text-gray-600 truncate">선택 기간 발행 글</div>
          <div className="mt-1 sm:mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums truncate">
            {latestRankData ? (
              <>
                {itemsInPeriod.length}
                <span className="text-[13px] sm:text-sm font-medium text-gray-600 ml-1">/ {latestRankData.totalScanned}건</span>
              </>
            ) : (
              <span className="text-gray-500">-</span>
            )}
          </div>
          <div className="mt-1 sm:mt-1.5 text-[13px] text-gray-600 tabular-nums truncate">
            {latestRankData && itemsInPeriod.length > 0
              ? `최상위 ${itemsInPeriod[0].rank}위 (${itemsInPeriod[0].publishDate})`
              : '기간 내 작성된 글 수'}
          </div>
        </div>

        <div className="min-w-0 pl-0 sm:pl-4 pt-4 lg:pt-0">
          <div className="text-[13px] font-medium text-gray-600 truncate">월간 검색량 · 연관어</div>
          <div className="mt-1 sm:mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums truncate">
            {mainKeywordVolume && mainKeywordVolume.monthlyTotalCnt !== null ? (
              <>
                {mainKeywordVolume.monthlyTotalCnt.toLocaleString()}
                <span className="text-[13px] sm:text-sm font-medium text-gray-600 ml-1">회/월</span>
              </>
            ) : relatedResult ? (
              <>
                {relatedResult.items.length}
                <span className="text-[13px] sm:text-sm font-medium text-gray-600 ml-1">개 연관어</span>
              </>
            ) : (
              <span className="text-gray-500">-</span>
            )}
          </div>
          <div className="mt-1 sm:mt-1.5 text-[13px] text-gray-600 tabular-nums truncate">
            {mainKeywordVolume
              ? `PC ${mainKeywordVolume.monthlyPcQcCnt} · 모바일 ${mainKeywordVolume.monthlyMobileQcCnt}`
              : relatedResult
              ? relatedResult.searchAdConfigured
                ? `연관검색어 ${relatedResult.items.length}개`
                : '실시간 자동완성 기준'
              : '연관검색어 조회 시 표시'}
          </div>
        </div>
      </section>

      {/* 2-B. Comprehensive Keyword Insight Hub (기기별 분포, 경쟁도, 콘텐츠 패턴, 핵심 연관 단어) */}
      {(relatedResult || latestRankData) ? (
        <section className="bg-gradient-to-br from-white to-slate-50/70 border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80">
            <div className="flex items-center gap-2">
              <span className="p-1.5 bg-brand-50 text-brand-600 rounded-lg">
                <Sparkles className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  '{kwInput.trim() || activeKeywordForSeries}' 키워드 다각도 시장 인사이트
                </h3>
                <p className="text-xs text-gray-600 mt-0.5">
                  매장/플레이스에 얽매이지 않고 검색 디바이스 선호도, 경쟁 강도, 상위 랭킹 콘텐츠 발행 패턴을 종합 진단합니다.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <span className="px-2.5 py-1 bg-white border border-slate-200 rounded-full font-semibold text-slate-700">
                연관어 {relatedResult?.items.length ?? 0}개 분석
              </span>
              <span className="px-2.5 py-1 bg-white border border-slate-200 rounded-full font-semibold text-slate-700">
                상위 {latestRankData?.items.length ?? 0}개 글 패턴 추출
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* 1. PC vs Mobile Ratio */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between shadow-2xs">
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-gray-700 mb-2">
                  <span className="flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-indigo-600" />
                    <span>디바이스 검색 분포</span>
                  </span>
                  <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
                    {keywordInsights.moRatio !== null && keywordInsights.moRatio >= 65
                      ? '모바일 압도'
                      : keywordInsights.pcRatio !== null && keywordInsights.pcRatio >= 50
                      ? 'PC 활용 높음'
                      : '골고루 분산'}
                  </span>
                </div>

                <div className="mt-2 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-800 tabular-nums">
                    <span className="flex items-center gap-1 text-indigo-700 font-semibold">
                      <Smartphone className="w-3 h-3" /> 모바일 {keywordInsights.moRatio !== null ? `${keywordInsights.moRatio}%` : '-'}
                    </span>
                    <span className="flex items-center gap-1 text-slate-600 font-semibold">
                      <Monitor className="w-3 h-3" /> PC {keywordInsights.pcRatio !== null ? `${keywordInsights.pcRatio}%` : '-'}
                    </span>
                  </div>
                  {/* Progress bar */}
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden flex">
                    <div
                      className="bg-indigo-600 h-full transition-all"
                      style={{ width: `${keywordInsights.moRatio ?? 50}%` }}
                    />
                    <div
                      className="bg-slate-300 h-full transition-all"
                      style={{ width: `${keywordInsights.pcRatio ?? 50}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-gray-600 leading-snug">
                {keywordInsights.moRatio !== null && keywordInsights.moRatio >= 70
                  ? '모바일 검색 비중이 70% 이상입니다. 스마트폰 화면에 최적화된 짧은 단락과 이미지 중심 구성이 유리합니다.'
                  : keywordInsights.pcRatio !== null && keywordInsights.pcRatio >= 40
                  ? 'PC 검색 유입도 탄탄하여 업무용·전문 정보성 롱폼 콘텐츠 구성이 효과적입니다.'
                  : 'PC와 모바일 양쪽 채널에서 고르게 검색 수요가 발생하는 키워드입니다.'}
              </div>
            </div>

            {/* 2. Competition & Opportunity */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between shadow-2xs">
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-gray-700 mb-2">
                  <span className="flex items-center gap-1.5">
                    <Gem className="w-3.5 h-3.5 text-amber-600" />
                    <span>경쟁 강도 & 기회 지수</span>
                  </span>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      keywordInsights.compIdx === '낮음'
                        ? 'bg-emerald-50 text-emerald-800'
                        : keywordInsights.compIdx === '보통'
                        ? 'bg-blue-50 text-blue-800'
                        : keywordInsights.compIdx === '높음'
                        ? 'bg-rose-50 text-rose-800'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    경쟁 {keywordInsights.compIdx || '보통'}
                  </span>
                </div>

                <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                  {keywordInsights.totalCnt > 0 ? (
                    <>
                      {keywordInsights.totalCnt.toLocaleString()}
                      <span className="text-xs font-medium text-gray-600 ml-1">회/월</span>
                    </>
                  ) : (
                    <span className="text-sm font-semibold text-gray-600">검색광고 연동 시 표시</span>
                  )}
                </div>
                <div className="text-xs text-gray-600 mt-1">
                  월평균 클릭수 약 {keywordInsights.aveClk ? `${keywordInsights.aveClk.toLocaleString()}회` : '-'}
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-gray-600 leading-snug">
                {keywordInsights.compIdx === '낮음'
                  ? '경쟁도가 낮아 신규 콘텐츠로도 상위 랭킹 선점 가능성이 높은 기회 키워드입니다.'
                  : keywordInsights.compIdx === '높음'
                  ? '광고주 및 발행 경쟁이 치열하므로 롱테일 확장 키워드를 복합 공략하는 것을 추천합니다.'
                  : '안정적인 검색량과 통상적인 경쟁도를 가진 표준 키워드입니다.'}
              </div>
            </div>

            {/* 3. Content Freshness & Ranking Lifecycle */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between shadow-2xs">
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-gray-700 mb-2">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                    <span>상위 노출 최신성 비중</span>
                  </span>
                  <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full">
                    {keywordInsights.freshRatio !== null
                      ? `최근 30일 ${keywordInsights.freshRatio}%`
                      : '순위 스캔 시 산출'}
                  </span>
                </div>

                <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                  {keywordInsights.freshCount}
                  <span className="text-xs font-medium text-gray-600 ml-1">
                    / {keywordInsights.scannedCount}건
                  </span>
                </div>
                <div className="text-xs text-gray-600 mt-1">
                  상위 노출 글 중 최근 30일 이내 발행건
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-gray-600 leading-snug">
                {keywordInsights.freshRatio !== null && keywordInsights.freshRatio >= 50
                  ? '상위 글의 절반 이상이 최근 30일 내 발행되어 최신성 알고리즘 점수가 크게 작용하는 트렌드 키워드입니다.'
                  : keywordInsights.freshRatio !== null && keywordInsights.freshRatio <= 20
                  ? '과거에 발행된 양질의 글이 오랫동안 상위를 지키는 누적형 스테디셀러 키워드입니다.'
                  : '최신 글과 기존 상위 글이 균형을 이루며 노출되는 키워드입니다.'}
              </div>
            </div>

            {/* 4. Top Co-occurring Title Words */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between shadow-2xs">
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-gray-700 mb-2">
                  <span className="flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-blue-600" />
                    <span>상위 글 빈출 핵심 어휘</span>
                  </span>
                  <span className="text-[11px] font-bold text-blue-800 bg-blue-50 px-2 py-0.5 rounded-full">
                    상위 6개
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {keywordInsights.topKeywords.length > 0 ? (
                    keywordInsights.topKeywords.map((item) => (
                      <button
                        key={item.word}
                        type="button"
                        onClick={() => handleExploreKeyword(`${kwInput.trim()} ${item.word}`)}
                        className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        title="이 어휘를 결합해 확장 검색"
                      >
                        <span>#{item.word}</span>
                        <span className="text-[10px] text-gray-600 font-mono">({item.count})</span>
                      </button>
                    ))
                  ) : (
                    <span className="text-xs text-gray-600 py-1">상위 노출 글 스캔 시 자동 분석됩니다</span>
                  )}
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-gray-600 leading-snug">
                상위 노출 블로그 제목에 공통적으로 많이 쓰인 단어입니다. 클릭 시 조합하여 심층 확장 검색할 수 있습니다.
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="bg-gradient-to-r from-slate-50 to-brand-50/30 border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-white border border-slate-200 rounded-xl text-brand-600 shadow-2xs shrink-0">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">
                매장키워드 외에 관심 있는 모든 네이버 키워드를 자유롭게 검색해보세요!
              </div>
              <div className="text-xs text-gray-600 mt-0.5">
                상단 검색창에 키워드를 입력하거나 추천 테마(다이어트 식단, 성수 핫플, 피부장벽 크림 등)를 클릭하면 기기별 검색량, 경쟁도, 콘텐츠 패턴 등의 시장 인사이트가 즉시 분석됩니다.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleExploreKeyword('다이어트 식단')}
            className="h-8 px-3.5 bg-white hover:bg-neutral-50 text-brand-600 border border-brand-200 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-2xs"
          >
            샘플 인사이트 보기 →
          </button>
        </section>
      )}

      {/* 3. Period Rank Trend & Current Ranking Table */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Period Rank Timeline & Chart */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">기간별 순위 추이</h3>
              <p className="text-[13px] text-gray-600 mt-0.5 tabular-nums">
                {activeKeywordForSeries
                  ? `'${activeKeywordForSeries}' (${startDate} ~ ${endDate})`
                  : '키워드를 입력하고 측정을 실행하세요'}
              </p>
            </div>
            <span className="text-[13px] font-mono tabular-nums text-gray-600">
              {timelineSnapshots.length}건 기록
            </span>
          </div>

          <div className="p-5">
            {chartPoints ? (
              <div className="mb-4">
                <svg
                  viewBox={`0 0 ${chartPoints.width} ${chartPoints.height}`}
                  className="w-full h-44 bg-white rounded-lg border border-slate-200"
                >
                  {/* Horizontal Grid */}
                  {[1, Math.ceil(chartPoints.maxRank / 2), chartPoints.maxRank].map((rVal, idx) => {
                    const norm = (rVal - 1) / Math.max(1, chartPoints.maxRank - 1);
                    const y = chartPoints.padY + norm * (chartPoints.height - chartPoints.padY * 2);
                    return (
                      <g key={idx}>
                        <line
                          x1={chartPoints.padX}
                          y1={y}
                          x2={chartPoints.width - chartPoints.padX}
                          y2={y}
                          stroke="#e5e7eb"
                          strokeDasharray="3 3"
                        />
                        <text x={6} y={y + 4} fontSize="10" fill="#64748b" fontFamily="monospace">
                          {rVal}위
                        </text>
                      </g>
                    );
                  })}

                  <polyline
                    fill="none"
                    stroke="#cf390f"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={chartPoints.polyline}
                  />

                  {chartPoints.pts.map((pt) => (
                    <g key={pt.id}>
                      <circle cx={pt.x} cy={pt.y} r="4.5" fill="#ffffff" stroke="#cf390f" strokeWidth="2.5" />
                      <text
                        x={pt.x}
                        y={pt.y - 9}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="bold"
                        fill="#0f172a"
                        fontFamily="monospace"
                      >
                        {pt.bestRank}위
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            ) : (
              <div className="mb-4 p-4 bg-white border border-slate-200 rounded-lg text-[13px] text-gray-600 leading-relaxed">
                {timelineSnapshots.length === 0
                  ? '선택한 기간 내 누적된 순위 측정 기록이 없습니다. [순위 측정]을 실행하면 오늘부터 날짜별 순위 스냅샷이 쌓입니다.'
                  : !targetEntityInput.trim()
                  ? '특정 기관/블로그 ID를 입력하면 해당 대상의 날짜별 순위 변동 그래프가 그려집니다.'
                  : '2회 이상 서로 다른 시점에 타겟 순위가 기록되면 추이 그래프가 자동으로 표시됩니다.'}
              </div>
            )}

            {/* Snapshot Log List */}
            {timelineSnapshots.length > 0 && (
              <div className="divide-y divide-slate-100 border-t border-slate-100 max-h-72 overflow-y-auto custom-scrollbar">
                {[...timelineSnapshots].reverse().map((pt) => (
                  <div key={pt.id} className="py-2.5 flex items-center justify-between gap-2 text-[13px]">
                    <div className="min-w-0">
                      <div className="font-mono tabular-nums font-semibold text-slate-800">
                        {formatShortTimestamp(pt.timestamp)}
                      </div>
                      <div className="text-gray-600 truncate">
                        {pt.searchTab === 'VIEW' ? 'VIEW 탭' : pt.device === 'Mobile' ? '모바일' : 'PC'} · 탐색{' '}
                        {pt.totalScanned}위
                        {pt.targetEntity ? ` · ${pt.targetEntity}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          pt.bestRank ? 'text-brand-700' : 'text-gray-600'
                        }`}
                      >
                        {pt.bestRank ? `${pt.bestRank}위` : '순위권 외'}
                      </span>
                      {pt.source === 'snapshot' && (
                        <button
                          type="button"
                          onClick={() => onDeleteRankSnapshot(pt.id)}
                          className="p-1 text-gray-500 hover:text-rose-600 rounded cursor-pointer"
                          title="이 측정 기록 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Crawled Current Top N List */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">실시간 상위 노출 순위 리스트</h3>
              <p className="text-[13px] text-gray-600 mt-0.5 tabular-nums">
                {latestRankData
                  ? `${latestRankData.keyword} · 총 ${latestRankData.totalScanned}위 수집`
                  : '검색 기준 내 상위 노출 블로그와 발행일자를 확인합니다'}
              </p>
            </div>

            {latestRankData && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setRankListFilter('all')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    rankListFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  전체 ({latestRankData.items.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRankListFilter('period')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    rankListFilter === 'period' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  기간 내 발행 ({itemsInPeriod.length})
                </button>
                {targetEntityInput.trim() && (
                  <button
                    type="button"
                    onClick={() => setRankListFilter('target')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      rankListFilter === 'target' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    타겟 일치 ({latestRankData.matchedRanks.length})
                  </button>
                )}
              </div>
            )}
          </div>

          {!latestRankData ? (
            <div className="px-6 py-16 text-center text-[13px] text-gray-600">
              상단에서 키워드와 타겟 기관/블로그를 입력하고 [순위 측정]을 실행하세요.
            </div>
          ) : displayedRankItems.length === 0 ? (
            <div className="px-6 py-16 text-center text-[13px] text-gray-600">
              선택한 필터 조건에 해당하는 포스팅이 없습니다.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[420px] custom-scrollbar">
              <table className="w-full text-left text-xs whitespace-nowrap border-collapse">
                <thead className="bg-white border-b border-slate-200 text-slate-600 font-semibold sticky top-0 z-10">
                  <tr>
                    <th className="px-4 py-2.5 text-center w-14">순위</th>
                    <th className="px-4 py-2.5 w-28">발행일</th>
                    <th className="px-4 py-2.5 min-w-[140px]">블로그 / 아이디</th>
                    <th className="px-4 py-2.5 min-w-[220px]">포스팅 제목</th>
                    <th className="px-4 py-2.5 text-center w-20">매칭</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {displayedRankItems.map((item) => {
                    const inPeriod =
                      Boolean(item.publishDate) &&
                      (!startDate || item.publishDate >= startDate) &&
                      (!endDate || item.publishDate <= endDate);

                    return (
                      <tr
                        key={`${item.rank}_${item.username}`}
                        className={`transition-colors ${
                          item.matchesTarget ? 'bg-brand-50/70 hover:bg-brand-50' : 'hover:bg-neutral-50'
                        }`}
                      >
                        <td className="px-4 py-2.5 text-center font-mono tabular-nums font-bold text-slate-800">
                          #{item.rank}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600">
                          <span className={inPeriod ? 'text-emerald-700 font-semibold' : ''}>
                            {item.publishDate || '-'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900 truncate max-w-[150px]" title={item.blog_name}>
                            {item.blog_name || '-'}
                          </div>
                          <div className="text-xs font-mono text-gray-600">{item.username}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-slate-800 hover:text-brand-600 hover:underline max-w-[260px]"
                            title={item.title}
                          >
                            <span className="truncate">{item.title}</span>
                            <ExternalLink className="w-3 h-3 shrink-0 text-gray-500" />
                          </a>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {item.matchesTarget ? (
                            <span className="inline-flex items-center gap-1 text-brand-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>타겟</span>
                            </span>
                          ) : (
                            <span className="text-gray-500">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* 4. Related Keywords & Monthly Search Volume Section */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">관련검색어 및 월간 검색량 분석</h3>
            <p className="text-[13px] text-gray-600 mt-0.5 leading-relaxed">
              {relatedResult ? (
                relatedResult.searchAdConfigured && !relatedResult.searchAdError ? (
                  <span className="text-emerald-700 font-medium">
                    네이버 검색광고 API + 실시간 자동완성 연동됨 · 총 {relatedResult.items.length}개 키워드
                  </span>
                ) : (
                  <span>
                    실시간 네이버 자동완성 기준 ({relatedResult.items.length}개) · 월간 검색량까지 조회하려면{' '}
                    {onOpenNaverApiSettings ? (
                      <button
                        type="button"
                        onClick={onOpenNaverApiSettings}
                        className="text-brand-600 hover:text-brand-700 font-semibold underline cursor-pointer"
                      >
                        네이버 검색API 키 설정
                      </button>
                    ) : (
                      '네이버 검색API 키'
                    )}
                    를 등록하세요.
                    {relatedResult.searchAdError ? ` (API 오류: ${relatedResult.searchAdError})` : ''}
                  </span>
                )
              ) : (
                '네이버 검색광고 API와 실시간 자동완성을 결합해 연관 키워드와 PC/모바일 검색량을 조회합니다.'
              )}
            </p>
          </div>

          {relatedResult && relatedResult.items.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={relatedFilterText}
                  onChange={(e) => setRelatedFilterText(e.target.value)}
                  placeholder="연관어 필터..."
                  className="h-8 w-44 pl-8 pr-7 bg-white border border-slate-300 rounded-md text-[13px] text-slate-800 placeholder:text-gray-500 focus:outline-none focus:border-brand-600"
                />
                {relatedFilterText && (
                  <button
                    type="button"
                    onClick={() => setRelatedFilterText('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <select
                value={relatedSortBy}
                onChange={(e) => setRelatedSortBy(e.target.value as any)}
                className="h-8 px-2.5 bg-white border border-slate-300 rounded-md text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <option value="total">월간 합계순</option>
                <option value="pc">PC 검색량순</option>
                <option value="mobile">모바일 검색량순</option>
                <option value="alpha">가나다순</option>
              </select>

              <button
                type="button"
                onClick={handleExportRelatedExcel}
                className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>엑셀 (.xlsx)</span>
              </button>
            </div>
          )}
        </div>

        {/* Smart Category Tabs for Exploration */}
        {relatedResult && relatedResult.items.length > 0 && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-gray-600 font-semibold mr-1 inline-flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-slate-500" />
              <span>스마트 인사이트 필터:</span>
            </span>
            <button
              type="button"
              onClick={() => setRelatedSegment('all')}
              className={`px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                relatedSegment === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              전체 ({relatedSegmentCounts.all})
            </button>
            <button
              type="button"
              onClick={() => setRelatedSegment('golden')}
              className={`px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                relatedSegment === 'golden'
                  ? 'bg-amber-600 text-white'
                  : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
              }`}
              title="경쟁도 낮음/보통 & 월 검색수 300 이상 (공략하기 좋은 블루오션)"
            >
              <span>💎 황금 키워드</span>
              <span className="font-mono">({relatedSegmentCounts.golden})</span>
            </button>
            <button
              type="button"
              onClick={() => setRelatedSegment('mobile')}
              className={`px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                relatedSegment === 'mobile'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-indigo-50 text-indigo-900 border border-indigo-200 hover:bg-indigo-100'
              }`}
              title="모바일 검색 비중 70% 이상 (모바일 유입 집중 키워드)"
            >
              <span>📱 모바일 집중</span>
              <span className="font-mono">({relatedSegmentCounts.mobile})</span>
            </button>
            <button
              type="button"
              onClick={() => setRelatedSegment('longtail')}
              className={`px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                relatedSegment === 'longtail'
                  ? 'bg-blue-600 text-white'
                  : 'bg-blue-50 text-blue-900 border border-blue-200 hover:bg-blue-100'
              }`}
              title="3단어 이상 또는 9글자 이상 세부 롱테일 키워드"
            >
              <span>🔍 롱테일 확장</span>
              <span className="font-mono">({relatedSegmentCounts.longtail})</span>
            </button>
            <button
              type="button"
              onClick={() => setRelatedSegment('high')}
              className={`px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                relatedSegment === 'high'
                  ? 'bg-rose-600 text-white'
                  : 'bg-rose-50 text-rose-900 border border-rose-200 hover:bg-rose-100'
              }`}
              title="월간 검색수 3,000건 이상 (대형 트래픽 키워드)"
            >
              <span>🔥 고검색량</span>
              <span className="font-mono">({relatedSegmentCounts.high})</span>
            </button>
          </div>
        )}

        {!relatedResult ? (
          <div className="px-6 py-12 text-center text-[13px] text-gray-600">
            [연관검색어만 조회] 또는 [순위 측정 + 연관검색어 동시 분석]을 실행하면 연관 키워드 목록이 표시됩니다.
          </div>
        ) : filteredRelatedKeywords.length === 0 ? (
          <div className="px-6 py-12 text-center text-[13px] text-gray-600">
            선택한 필터 조건에 해당하는 연관검색어가 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[440px] custom-scrollbar">
            <table className="w-full text-left text-[13px] whitespace-nowrap border-collapse">
              <thead className="bg-white border-b border-slate-200 text-gray-700 font-semibold sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 w-12 text-center">No</th>
                  <th className="px-4 py-3 min-w-[180px]">연관 키워드 (클릭 시 즉시 탐색)</th>
                  <th className="px-4 py-3 text-center">수집 출처</th>
                  <th className="px-4 py-3 text-right">월간 PC 검색수</th>
                  <th className="px-4 py-3 text-right">월간 모바일 검색수</th>
                  <th className="px-4 py-3 text-right">월간 합계</th>
                  <th className="px-4 py-3 text-center">경쟁정도</th>
                  <th className="px-5 py-3 text-right min-w-[280px]">바로 실행</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredRelatedKeywords.map((item, idx) => {
                  const isPinned = trackedKeywords.includes(item.keyword);
                  return (
                    <tr key={item.keyword} className="hover:bg-neutral-50 transition-colors">
                      <td className="px-4 py-2.5 text-center font-mono tabular-nums text-gray-600">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => handleExploreKeyword(item.keyword)}
                          className="font-semibold text-slate-900 text-sm hover:text-brand-600 text-left cursor-pointer inline-flex items-center gap-1 group"
                          title="클릭 시 이 키워드로 즉시 재탐색"
                        >
                          <span>{item.keyword}</span>
                          <Compass className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-brand-600 transition-opacity" />
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-center text-gray-600">
                        {item.source === 'both'
                          ? '검색광고API · 자동완성'
                          : item.source === 'searchad'
                          ? '검색광고API'
                          : '자동완성'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {item.monthlyPcQcCnt !== null ? item.monthlyPcQcCnt.toLocaleString() : '-'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {item.monthlyMobileQcCnt !== null ? item.monthlyMobileQcCnt.toLocaleString() : '-'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900">
                        {item.monthlyTotalCnt !== null ? item.monthlyTotalCnt.toLocaleString() : '-'}
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${
                            item.compIdx === '낮음'
                              ? 'bg-emerald-50 text-emerald-800'
                              : item.compIdx === '보통'
                              ? 'bg-blue-50 text-blue-800'
                              : item.compIdx === '높음'
                              ? 'bg-rose-50 text-rose-800'
                              : 'text-gray-600'
                          }`}
                        >
                          {item.compIdx || '-'}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleExploreKeyword(item.keyword)}
                            className="h-7 px-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1"
                            title="이 키워드를 기준으로 순위와 연관검색어를 즉시 재탐색"
                          >
                            <RefreshCw className="w-3 h-3 text-indigo-600" />
                            <span>심층 탐색</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => runRankCheck(item.keyword)}
                            className="h-7 px-2.5 bg-white hover:bg-neutral-50 text-slate-700 border border-slate-300 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            순위 측정
                          </button>
                          <button
                            type="button"
                            onClick={() => onRunFullPipeline(item.keyword)}
                            className="h-7 px-2.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            지수 검사
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddTrackedKeyword(item.keyword)}
                            disabled={isPinned}
                            className="h-7 px-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-md transition-colors cursor-pointer"
                            title={isPinned ? '이미 고정된 키워드' : '홈 대시보드 타겟 키워드로 고정'}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
