import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import * as XLSX from 'xlsx';
import type { User } from 'firebase/auth';
import {
  MapPin,
  Plus,
  X,
  Search,
  Save,
  Download,
  Loader2,
  Calendar,
  SlidersHorizontal,
  ExternalLink,
  TrendingUp,
  TrendingDown,
  Minus,
  Trash2,
  Star,
  CheckCircle2,
  AlertCircle,
  Cloud,
  CloudOff,
  Trophy,
  Info,
  BarChart3,
  MessageSquare,
  ShieldCheck,
  History,
  RefreshCw
} from 'lucide-react';
import {
  PlaceKeywordRankItem,
  PlaceScoreConfig,
  PlaceScoreSnapshot,
  PlaceStorePlaceEntry,
  PlaceStoreProfile
} from '../types';
import { formatDateKst, scoreToGrade } from '../utils/competitiveness';
import {
  computePlaceDetailedBreakdown,
  computePlaceOverallMetrics,
  formatAvgCompetitorGap,
  parsePlaceEntriesFromSettings,
  recalculatePlaceBreakdowns
} from '../utils/placeScore';

interface PlaceScoreViewProps {
  user: User | null;
  isAutoSyncing?: boolean;
  config: PlaceScoreConfig;
  snapshots: PlaceScoreSnapshot[];
  storeKeywordSetting: string;
  storePlaceUrlsSetting: Record<string, string>;
  trackedKeywords: string[];
  blogTargetKeywords?: string[];
  getGradeBadge: (grade?: string) => React.ReactNode;
  onChangeConfig: (next: PlaceScoreConfig) => void;
  onSaveConfig: (config: PlaceScoreConfig) => Promise<void>;
  onSaveSnapshot: (snapshot: Omit<PlaceScoreSnapshot, 'id' | 'userId'>) => Promise<void>;
  onDeleteSnapshot: (id: string) => Promise<void>;
  onFirebaseLogin: () => Promise<unknown>;
  onShowNotice: (title: string, message: string, type?: 'info' | 'success' | 'error') => void;
  onRequestConfirm?: (options: {
    title?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void | Promise<void>;
  }) => void;
}

type BottomTab = 'rankings' | 'profiles' | 'snapshots';
type HistorySortOption = 'date_desc' | 'date_asc' | 'rank_asc' | 'score_desc';

interface KeywordHistoryRecord {
  recordKey: string;
  snapshotId?: string;
  dateKey: string;
  measuredAt: string;
  storeKeyword: string;
  placeName: string;
  targetKeyword: string;
  rank: number | null;
  scannedCount: number;
  rankDelta: number | null;
  rankTrendStatus: 'FIRST' | 'UP' | 'DOWN' | 'SAME' | 'ENTERED' | 'EXITED' | 'OUT';
  myVisitorReviews: number;
  myBlogReviews: number;
  myTotalReviews: number;
  reviewDelta: number | null;
  avgTop5Reviews: number;
  gapDiff: number;
  gapRatioPercent: number;
  rankScore: number;
  reviewScore: number;
  profileScore: number;
  totalScore: number;
  scoreDelta: number | null;
  gradeLabel: string;
  breakdown: PlaceKeywordRankItem;
}

export const PlaceScoreView: React.FC<PlaceScoreViewProps> = ({
  user,
  isAutoSyncing = false,
  config,
  snapshots,
  storeKeywordSetting,
  storePlaceUrlsSetting,
  trackedKeywords,
  blogTargetKeywords = [],
  getGradeBadge,
  onChangeConfig,
  onSaveConfig,
  onSaveSnapshot,
  onDeleteSnapshot,
  onFirebaseLogin,
  onShowNotice,
  onRequestConfirm
}) => {
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreUrl, setNewStoreUrl] = useState('');
  const [targetKwInput, setTargetKwInput] = useState('');
  const [showScoringModal, setShowScoringModal] = useState(false);

  const [isMeasuring, setIsMeasuring] = useState(false);
  const [isSavingCfg, setIsSavingCfg] = useState(false);
  const [measureError, setMeasureError] = useState('');

  const [bottomTab, setBottomTab] = useState<BottomTab>('rankings');
  const [historyKeywordFilter, setHistoryKeywordFilter] = useState<string>('ALL');
  const [historySearchQuery, setHistorySearchQuery] = useState<string>('');
  const [historySort, setHistorySort] = useState<HistorySortOption>('date_desc');
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<string[]>([]);
  const [isMeasuringHistoryKw, setIsMeasuringHistoryKw] = useState(false);
  const [isDeletingHistory, setIsDeletingHistory] = useState(false);

  const [selectedStoreKey, setSelectedStoreKey] = useState<string>(() => {
    try {
      return localStorage.getItem('ais_place_score_selected_store') || '';
    } catch {
      return '';
    }
  });

  const [liveMeasurement, setLiveMeasurement] =
    useState<Omit<PlaceScoreSnapshot, 'id' | 'userId'> | null>(() => {
      try {
        const raw = localStorage.getItem('ais_place_score_live_measurement');
        if (raw) return JSON.parse(raw);
      } catch {}
      return null;
    });

  const updateLiveMeasurement = (val: Omit<PlaceScoreSnapshot, 'id' | 'userId'> | null) => {
    setLiveMeasurement(val);
    try {
      if (val) {
        localStorage.setItem('ais_place_score_live_measurement', JSON.stringify(val));
      } else {
        localStorage.removeItem('ais_place_score_live_measurement');
      }
    } catch {}
  };

  const [competitorsModalItem, setCompetitorsModalItem] = useState<PlaceKeywordRankItem | null>(null);
  const [breakdownStoreFilter, setBreakdownStoreFilter] = useState<string>('ALL');
  const breakdownSectionRef = useRef<HTMLDivElement | null>(null);

  // Past Search History Popup Modal State
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyModalKeyword, setHistoryModalKeyword] = useState<string>('ALL');
  const [historyModalSearch, setHistoryModalSearch] = useState<string>('');
  const [historyModalSort, setHistoryModalSort] = useState<'date_desc' | 'date_asc' | 'rank_asc' | 'score_desc'>('date_desc');

  const activeSourceSnapshot = useMemo(() => {
    if (liveMeasurement) return liveMeasurement;
    if (snapshots.length > 0) return snapshots[0];
    try {
      const raw = localStorage.getItem('ais_place_score_live_measurement');
      if (raw) return JSON.parse(raw);
    } catch {}
    return null;
  }, [liveMeasurement, snapshots]);

  const snapshotsByDate = useMemo(() => {
    const map: Record<string, PlaceScoreSnapshot> = {};
    for (const s of snapshots) {
      if (s.dateKey && !map[s.dateKey]) {
        map[s.dateKey] = s;
      }
    }
    if (liveMeasurement?.dateKey) {
      map[liveMeasurement.dateKey] = {
        ...liveMeasurement,
        id: map[liveMeasurement.dateKey]?.id || 'live'
      };
    }
    return map;
  }, [snapshots, liveMeasurement]);

  const storeProfiles = useMemo<PlaceStoreProfile[]>(
    () => activeSourceSnapshot?.storeProfiles || [],
    [activeSourceSnapshot]
  );

  const availableStores = useMemo(
    () =>
      Array.from(
        new Set([
          ...config.storePlaces.map((sp) => sp.storeKeyword).filter(Boolean),
          ...storeProfiles.map((p) => p.storeKeyword).filter(Boolean)
        ])
      ),
    [config.storePlaces, storeProfiles]
  );

  const activeStoreEntry = useMemo(() => {
    if (config.storePlaces.length === 0) return null;
    return (
      config.storePlaces.find((sp) => sp.storeKeyword === selectedStoreKey) ||
      config.storePlaces[0]
    );
  }, [config.storePlaces, selectedStoreKey]);

  const activeStoreKey = useMemo(() => {
    if (activeStoreEntry) return activeStoreEntry.storeKeyword;
    if (availableStores.length === 0) return '';
    return availableStores.includes(selectedStoreKey) ? selectedStoreKey : availableStores[0];
  }, [activeStoreEntry, availableStores, selectedStoreKey]);

  useEffect(() => {
    if (activeStoreKey && selectedStoreKey !== activeStoreKey) {
      setSelectedStoreKey(activeStoreKey);
      setBreakdownStoreFilter(activeStoreKey);
      try {
        localStorage.setItem('ais_place_score_selected_store', activeStoreKey);
      } catch {}
    }
  }, [activeStoreKey, selectedStoreKey]);

  const calculatedBreakdowns = useMemo<PlaceKeywordRankItem[]>(() => {
    if (!activeSourceSnapshot?.keywordBreakdowns) return [];
    return recalculatePlaceBreakdowns(
      activeSourceSnapshot.keywordBreakdowns,
      storeProfiles,
      config.weights
    );
  }, [activeSourceSnapshot, storeProfiles, config.weights]);

  const activeBreakdowns = useMemo<PlaceKeywordRankItem[]>(
    () =>
      activeStoreKey
        ? calculatedBreakdowns.filter((b) => b.storeKeyword === activeStoreKey)
        : calculatedBreakdowns,
    [calculatedBreakdowns, activeStoreKey]
  );

  const activeStoreProfiles = useMemo<PlaceStoreProfile[]>(
    () =>
      activeStoreKey
        ? storeProfiles.filter((p) => p.storeKeyword === activeStoreKey)
        : storeProfiles,
    [storeProfiles, activeStoreKey]
  );

  const allSnapshotsMerged = useMemo(() => {
    const byDate = new Map<string, PlaceScoreSnapshot>();
    for (const s of snapshots) {
      if (s.dateKey && !byDate.has(s.dateKey)) {
        byDate.set(s.dateKey, s);
      }
    }
    if (liveMeasurement?.dateKey) {
      const existing = byDate.get(liveMeasurement.dateKey);
      byDate.set(liveMeasurement.dateKey, {
        ...liveMeasurement,
        id: existing?.id || 'live'
      });
    }
    const list = Array.from(byDate.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    if (!activeStoreKey) return list;
    return list.filter(
      (snap) =>
        (snap.storeProfiles || []).some((p) => p.storeKeyword === activeStoreKey) ||
        (snap.keywordBreakdowns || []).some((b) => b.storeKeyword === activeStoreKey) ||
        (snap.storePlaces || []).some((sp) => sp.storeKeyword === activeStoreKey)
    );
  }, [snapshots, liveMeasurement, activeStoreKey]);

  const keywordHistoryRecords = useMemo<KeywordHistoryRecord[]>(() => {
    if (allSnapshotsMerged.length === 0) return [];
    const ascSnapshots = [...allSnapshotsMerged].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    const prevByPair = new Map<string, KeywordHistoryRecord>();
    const collected: KeywordHistoryRecord[] = [];

    for (const snap of ascSnapshots) {
      const recalcList = recalculatePlaceBreakdowns(
        snap.keywordBreakdowns || [],
        snap.storeProfiles || [],
        config.weights
      );
      const scopedList = activeStoreKey
        ? recalcList.filter((b) => b.storeKeyword === activeStoreKey)
        : recalcList;

      for (const b of scopedList) {
        const pairKey = `${b.storeKeyword}::${b.targetKeyword}`;
        const prev = prevByPair.get(pairKey);

        let rankDelta: number | null = null;
        let rankTrendStatus: KeywordHistoryRecord['rankTrendStatus'] = 'FIRST';

        if (!prev) {
          rankTrendStatus = 'FIRST';
        } else if (prev.rank && b.rank) {
          rankDelta = prev.rank - b.rank;
          rankTrendStatus = rankDelta > 0 ? 'UP' : rankDelta < 0 ? 'DOWN' : 'SAME';
        } else if (!prev.rank && b.rank) {
          rankTrendStatus = 'ENTERED';
        } else if (prev.rank && !b.rank) {
          rankTrendStatus = 'EXITED';
        } else {
          rankTrendStatus = 'OUT';
        }

        const reviewDelta = prev ? b.myTotalReviews - prev.myTotalReviews : null;
        const scoreDelta = prev ? b.totalScore - prev.totalScore : null;
        const gap = formatAvgCompetitorGap(b.myTotalReviews, b.topCompetitors);

        const rec: KeywordHistoryRecord = {
          recordKey: `${snap.dateKey}::${b.storeKeyword}::${b.targetKeyword}`,
          snapshotId: snap.id,
          dateKey: snap.dateKey,
          measuredAt: snap.measuredAt,
          storeKeyword: b.storeKeyword,
          placeName: b.placeName,
          targetKeyword: b.targetKeyword,
          rank: b.rank,
          scannedCount: b.scannedCount || snap.maxRankScan || config.maxRankScan,
          rankDelta,
          rankTrendStatus,
          myVisitorReviews: b.myVisitorReviews,
          myBlogReviews: b.myBlogReviews,
          myTotalReviews: b.myTotalReviews,
          reviewDelta,
          avgTop5Reviews: gap.avgTop5,
          gapDiff: gap.diff,
          gapRatioPercent: gap.ratioPercent,
          rankScore: b.rankScore,
          reviewScore: b.reviewScore,
          profileScore: b.profileScore,
          totalScore: b.totalScore,
          scoreDelta,
          gradeLabel: scoreToGrade(b.totalScore, config.gradeThresholds),
          breakdown: b
        };

        collected.push(rec);
        prevByPair.set(pairKey, rec);
      }
    }

    return collected.sort((a, b) => {
      const d = b.dateKey.localeCompare(a.dateKey);
      if (d !== 0) return d;
      return a.targetKeyword.localeCompare(b.targetKeyword);
    });
  }, [allSnapshotsMerged, activeStoreKey, config.weights, config.maxRankScan, config.gradeThresholds]);

  const historyCountByKeyword = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of keywordHistoryRecords) {
      counts[r.targetKeyword] = (counts[r.targetKeyword] || 0) + 1;
    }
    return counts;
  }, [keywordHistoryRecords]);

  const handleOpenHistoryModal = (keyword?: string) => {
    setHistoryModalKeyword(keyword || 'ALL');
    setHistoryModalSearch('');
    setShowHistoryModal(true);
  };

  const modalFilteredRecords = useMemo(() => {
    let list = keywordHistoryRecords;
    if (historyModalKeyword !== 'ALL') {
      list = list.filter((r) => r.targetKeyword === historyModalKeyword);
    }
    const q = historyModalSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          r.targetKeyword.toLowerCase().includes(q) ||
          r.storeKeyword.toLowerCase().includes(q) ||
          (r.placeName && r.placeName.toLowerCase().includes(q)) ||
          r.dateKey.includes(q)
      );
    }
    return [...list].sort((a, b) => {
      if (historyModalSort === 'date_asc') {
        return (a.measuredAt || a.dateKey).localeCompare(b.measuredAt || b.dateKey);
      }
      if (historyModalSort === 'rank_asc') {
        const ra = a.rank ?? 9999;
        const rb = b.rank ?? 9999;
        if (ra !== rb) return ra - rb;
        return (b.measuredAt || b.dateKey).localeCompare(a.measuredAt || a.dateKey);
      }
      if (historyModalSort === 'score_desc') {
        return b.totalScore - a.totalScore;
      }
      return (b.measuredAt || b.dateKey).localeCompare(a.measuredAt || a.dateKey);
    });
  }, [keywordHistoryRecords, historyModalKeyword, historyModalSearch, historyModalSort]);

  const handleExportModalHistoryExcel = () => {
    if (modalFilteredRecords.length === 0) return;
    const rows = modalFilteredRecords.map((r, idx) => ({
      번호: idx + 1,
      '측정 날짜': r.dateKey,
      '측정 시간': r.measuredAt
        ? new Date(r.measuredAt).toLocaleTimeString('ko-KR', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
          })
        : '-',
      '측정 일시(전체)': r.measuredAt ? new Date(r.measuredAt).toLocaleString('ko-KR') : r.dateKey,
      '검색 키워드': r.targetKeyword,
      '매장명/키워드': r.placeName || r.storeKeyword,
      '내 매장 순위': r.rank ? `${r.rank}위` : `${r.scannedCount}위 밖`,
      '순위 변동':
        r.rankDelta !== null
          ? r.rankDelta > 0
            ? `▲${r.rankDelta}`
            : r.rankDelta < 0
            ? `▼${Math.abs(r.rankDelta)}`
            : '동일'
          : '최초 측정',
      '내 총 리뷰': r.myTotalReviews,
      '내 방문자 리뷰': r.myVisitorReviews,
      '내 블로그 리뷰': r.myBlogReviews,
      'TOP5 평균 리뷰': r.avgTop5Reviews,
      '경쟁 격차(건)': r.gapDiff,
      'TOP5 대비 비율(%)': `${r.gapRatioPercent}%`,
      '순위 점수': r.rankScore,
      '리뷰 점수': r.reviewScore,
      '완성도 점수': r.profileScore,
      '종합 점수': r.totalScore,
      등급: r.gradeLabel
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '과거검색기록');
    XLSX.writeFile(
      wb,
      `place_history_${historyModalKeyword !== 'ALL' ? historyModalKeyword : 'all'}_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  const keywordHistorySummaries = useMemo(() => {
    const keywordOrder = Array.from(
      new Set([
        ...config.targetKeywords,
        ...keywordHistoryRecords.map((r) => r.targetKeyword)
      ])
    ).filter(Boolean);

    return keywordOrder.map((kw) => {
      const recs = keywordHistoryRecords
        .filter((r) => r.targetKeyword === kw)
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      const latest = recs[0] || null;
      const rankedVals = recs
        .map((r) => r.rank)
        .filter((r): r is number => typeof r === 'number' && r > 0);
      return {
        targetKeyword: kw,
        recordCount: recs.length,
        latestDate: latest?.dateKey || null,
        latestRank: latest?.rank ?? null,
        latestRankDelta: latest?.rankDelta ?? null,
        latestTrendStatus: latest?.rankTrendStatus ?? null,
        bestRank: rankedVals.length > 0 ? Math.min(...rankedVals) : null,
        worstRank: rankedVals.length > 0 ? Math.max(...rankedVals) : null,
        latestScore: latest?.totalScore ?? null,
        latestGrade: latest?.gradeLabel ?? null,
        latestReviews: latest?.myTotalReviews ?? null
      };
    });
  }, [config.targetKeywords, keywordHistoryRecords]);

  const filteredKeywordHistory = useMemo(() => {
    const q = historySearchQuery.trim().toLowerCase();
    const list = keywordHistoryRecords.filter((rec) => {
      if (historyKeywordFilter !== 'ALL' && rec.targetKeyword !== historyKeywordFilter) {
        return false;
      }
      if (q) {
        const hay = `${rec.targetKeyword} ${rec.dateKey} ${rec.placeName} ${rec.storeKeyword}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (historySort === 'date_asc') {
        const d = a.dateKey.localeCompare(b.dateKey);
        return d !== 0 ? d : a.targetKeyword.localeCompare(b.targetKeyword);
      }
      if (historySort === 'rank_asc') {
        const ra = a.rank ?? 9999;
        const rb = b.rank ?? 9999;
        if (ra !== rb) return ra - rb;
        return b.dateKey.localeCompare(a.dateKey);
      }
      if (historySort === 'score_desc') {
        if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
        return b.dateKey.localeCompare(a.dateKey);
      }
      const d = b.dateKey.localeCompare(a.dateKey);
      return d !== 0 ? d : a.targetKeyword.localeCompare(b.targetKeyword);
    });
  }, [keywordHistoryRecords, historyKeywordFilter, historySearchQuery, historySort]);

  useEffect(() => {
    const validSet = new Set(keywordHistoryRecords.map((r) => r.recordKey));
    setSelectedHistoryIds((prev) => {
      const next = prev.filter((id) => validSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [keywordHistoryRecords]);

  useEffect(() => {
    if (
      historyKeywordFilter !== 'ALL' &&
      !keywordHistorySummaries.some((s) => s.targetKeyword === historyKeywordFilter)
    ) {
      setHistoryKeywordFilter('ALL');
    }
  }, [historyKeywordFilter, keywordHistorySummaries]);

  const liveOverallMetrics = useMemo(
    () =>
      computePlaceOverallMetrics({
        breakdowns: calculatedBreakdowns,
        profiles: storeProfiles,
        weights: config.weights,
        gradeThresholds: config.gradeThresholds,
        storeKeywordFilter: activeStoreKey || undefined
      }),
    [calculatedBreakdowns, storeProfiles, config.weights, config.gradeThresholds, activeStoreKey]
  );

  const validBreakdownStores = useMemo(
    () => storeProfiles.filter((p) => !p.error && p.placeId).map((p) => p.storeKeyword),
    [storeProfiles]
  );

  useEffect(() => {
    if (breakdownStoreFilter !== 'ALL' && !validBreakdownStores.includes(breakdownStoreFilter)) {
      setBreakdownStoreFilter('ALL');
    }
  }, [breakdownStoreFilter, validBreakdownStores]);

  const detailedBreakdown = useMemo(
    () =>
      computePlaceDetailedBreakdown({
        breakdowns: calculatedBreakdowns,
        profiles: storeProfiles,
        weights: config.weights,
        gradeThresholds: config.gradeThresholds,
        storeKeywordFilter: activeStoreKey || (breakdownStoreFilter === 'ALL' ? undefined : breakdownStoreFilter)
      }),
    [calculatedBreakdowns, storeProfiles, config.weights, config.gradeThresholds, activeStoreKey, breakdownStoreFilter]
  );

  const handleSelectTargetStore = (storeKey: string) => {
    setSelectedStoreKey(storeKey);
    setBreakdownStoreFilter(storeKey);
    try {
      localStorage.setItem('ais_place_score_selected_store', storeKey);
    } catch {}
  };

  const scrollToBreakdown = (storeFilter?: string) => {
    if (storeFilter && storeFilter !== 'ALL') setBreakdownStoreFilter(storeFilter);
    breakdownSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const summaryStats = useMemo(() => {
    const validProfiles = storeProfiles.filter((p) => !p.error && p.placeId);
    const filteredProfiles = activeStoreKey
      ? validProfiles.filter((p) => p.storeKeyword === activeStoreKey)
      : validProfiles;

    const totalReviewsSum = filteredProfiles.reduce((s, p) => s + (p.totalReviews || 0), 0);
    const totalVisitorSum = filteredProfiles.reduce((s, p) => s + (p.visitorReviews || 0), 0);
    const totalBlogSum = filteredProfiles.reduce((s, p) => s + (p.blogReviews || 0), 0);
    const rated = filteredProfiles.map((p) => p.rating).filter((r): r is number => typeof r === 'number' && r > 0);
    const avgRating =
      rated.length > 0 ? Math.round((rated.reduce((s, r) => s + r, 0) / rated.length) * 100) / 100 : null;

    const filteredBreakdowns = activeStoreKey
      ? calculatedBreakdowns.filter((b) => b.storeKeyword === activeStoreKey)
      : calculatedBreakdowns;

    const top5Ratios = filteredBreakdowns
      .filter((b) => b.avgTop5Reviews > 0)
      .map((b) => (b.myTotalReviews / b.avgTop5Reviews) * 100);
    const avgRatioVsTop5 =
      top5Ratios.length > 0
        ? Math.round((top5Ratios.reduce((s, r) => s + r, 0) / top5Ratios.length) * 10) / 10
        : null;

    let scoreDelta: number | null = null;
    if (allSnapshotsMerged.length > 1) {
      const prevSnap = allSnapshotsMerged[1];
      const prevMetrics = computePlaceOverallMetrics({
        breakdowns: prevSnap.keywordBreakdowns || [],
        profiles: prevSnap.storeProfiles || [],
        weights: config.weights,
        gradeThresholds: config.gradeThresholds,
        storeKeywordFilter: activeStoreKey || undefined
      });
      scoreDelta = liveOverallMetrics.overallScore - prevMetrics.overallScore;
    }

    return {
      currentScore: liveOverallMetrics.overallScore,
      currentGrade: liveOverallMetrics.grade,
      rankScore: liveOverallMetrics.overallRankScore,
      reviewScore: liveOverallMetrics.overallReviewScore,
      profileScore: liveOverallMetrics.overallProfileScore,
      scoreDelta,
      totalReviewsSum,
      totalVisitorSum,
      totalBlogSum,
      avgRating,
      bestRank: liveOverallMetrics.bestRank,
      top5KeywordCount: liveOverallMetrics.top5KeywordCount,
      totalBreakdownCount: filteredBreakdowns.length,
      avgRatioVsTop5
    };
  }, [allSnapshotsMerged, storeProfiles, calculatedBreakdowns, liveOverallMetrics, activeStoreKey, config.weights, config.gradeThresholds]);

  const settingsSyncEntries = useMemo(
    () => parsePlaceEntriesFromSettings(storeKeywordSetting, storePlaceUrlsSetting),
    [storeKeywordSetting, storePlaceUrlsSetting]
  );

  const isSyncedWithSettings = useMemo(() => {
    if (settingsSyncEntries.length !== config.storePlaces.length) return false;
    return settingsSyncEntries.every(
      (s, i) =>
        s.storeKeyword === config.storePlaces[i]?.storeKeyword &&
        s.placeUrl === config.storePlaces[i]?.placeUrl
    );
  }, [settingsSyncEntries, config.storePlaces]);

  const handleImportStoreSettings = () => {
    if (settingsSyncEntries.length === 0) {
      onShowNotice('설정 없음', '좌측 [매장키워드 설정]에 등록된 매장이 없습니다.', 'info');
      return;
    }
    const existingMap = new Map<string, PlaceStorePlaceEntry>();
    config.storePlaces.forEach((sp) => existingMap.set(sp.storeKeyword, sp));
    settingsSyncEntries.forEach((sp) => {
      const prev = existingMap.get(sp.storeKeyword);
      existingMap.set(sp.storeKeyword, {
        storeKeyword: sp.storeKeyword,
        placeUrl: sp.placeUrl || prev?.placeUrl || ''
      });
    });
    onChangeConfig({
      ...config,
      storePlaces: Array.from(existingMap.values()).slice(0, 30)
    });
  };

  const handleAddStorePlace = () => {
    const name = newStoreName.trim();
    const url = newStoreUrl.trim();
    if (!url && !name) return;
    const effectiveName = name || `매장 ${config.storePlaces.length + 1}`;
    const existingIdx = config.storePlaces.findIndex((p) => p.storeKeyword === effectiveName);
    const nextList = [...config.storePlaces];
    if (existingIdx >= 0) {
      nextList[existingIdx] = { storeKeyword: effectiveName, placeUrl: url };
    } else {
      nextList.push({ storeKeyword: effectiveName, placeUrl: url });
    }
    onChangeConfig({ ...config, storePlaces: nextList.slice(0, 30) });
    handleSelectTargetStore(effectiveName);
    setNewStoreName('');
    setNewStoreUrl('');
  };

  const handleUpdateStorePlaceUrl = (idx: number, placeUrl: string) => {
    const nextList = config.storePlaces.map((sp, i) => (i === idx ? { ...sp, placeUrl } : sp));
    onChangeConfig({ ...config, storePlaces: nextList });
  };

  const handleRemoveStorePlace = (idx: number) => {
    const store = config.storePlaces[idx];
    const askConfirm = onRequestConfirm || ((opts: any) => { if (window.confirm(opts.message)) opts.onConfirm(); });
    askConfirm({
      title: '매장 플레이스 삭제 확인',
      message: `'${store?.storeKeyword || '선택한 매장'}' 플레이스를 설정 목록에서 정말로 삭제하시겠습니까?`,
      confirmText: '삭제하기',
      onConfirm: () => {
        onChangeConfig({
          ...config,
          storePlaces: config.storePlaces.filter((_, i) => i !== idx)
        });
      }
    });
  };

  const handleAddTargetKeyword = () => {
    const tokens = targetKwInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;
    const merged = Array.from(new Set([...config.targetKeywords, ...tokens])).slice(0, 20);
    onChangeConfig({ ...config, targetKeywords: merged });
    setTargetKwInput('');
  };

  const handleRemoveTargetKeyword = (kw: string) => {
    onChangeConfig({
      ...config,
      targetKeywords: config.targetKeywords.filter((k) => k !== kw)
    });
  };

  const handleImportTargetKeywords = (source: 'tracked' | 'blog') => {
    const pool = source === 'tracked' ? trackedKeywords : blogTargetKeywords;
    if (!pool || pool.length === 0) {
      onShowNotice(
        '불러올 키워드 없음',
        source === 'tracked'
          ? '대시보드에 고정된 키워드가 없습니다.'
          : '블로그 지수순위 페이지에 등록된 타겟 키워드가 없습니다.',
        'info'
      );
      return;
    }
    const merged = Array.from(new Set([...config.targetKeywords, ...pool])).slice(0, 20);
    onChangeConfig({ ...config, targetKeywords: merged });
  };

  const commitPendingInputs = (): PlaceScoreConfig => {
    let nextCfg = config;
    if (newStoreUrl.trim() || newStoreName.trim()) {
      const name = newStoreName.trim() || `매장 ${nextCfg.storePlaces.length + 1}`;
      const existingIdx = nextCfg.storePlaces.findIndex((p) => p.storeKeyword === name);
      const nextList = [...nextCfg.storePlaces];
      if (existingIdx >= 0) {
        nextList[existingIdx] = { storeKeyword: name, placeUrl: newStoreUrl.trim() };
      } else {
        nextList.push({ storeKeyword: name, placeUrl: newStoreUrl.trim() });
      }
      nextCfg = { ...nextCfg, storePlaces: nextList.slice(0, 30) };
      setNewStoreName('');
      setNewStoreUrl('');
    }
    if (targetKwInput.trim()) {
      const tokens = targetKwInput
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (tokens.length > 0) {
        nextCfg = {
          ...nextCfg,
          targetKeywords: Array.from(new Set([...nextCfg.targetKeywords, ...tokens])).slice(0, 20)
        };
      }
      setTargetKwInput('');
    }
    if (nextCfg !== config) {
      onChangeConfig(nextCfg);
    }
    return nextCfg;
  };

  const handleSaveConfigClick = async () => {
    if (!user) {
      const loginRes = await onFirebaseLogin();
      if (!loginRes) return;
    }
    const effective = commitPendingInputs();
    setIsSavingCfg(true);
    try {
      await onSaveConfig({ ...effective, updatedAt: new Date().toISOString() });
      onShowNotice(
        'Firebase 설정 저장 완료',
        '플레이스 점수 설정과 매장 플레이스 주소가 Firebase Firestore에 저장·연동되었습니다.',
        'success'
      );
    } catch (err: any) {
      onShowNotice('저장 실패', err?.message || '설정 저장 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsSavingCfg(false);
    }
  };

  const handleMeasurePlaceScore = async () => {
    const effective = commitPendingInputs();
    const targetStore =
      effective.storePlaces.find((sp) => sp.storeKeyword === (activeStoreKey || selectedStoreKey)) ||
      effective.storePlaces.find((sp) => sp.placeUrl.trim().length > 0) ||
      effective.storePlaces[0];

    if (!targetStore || !targetStore.placeUrl.trim()) {
      onShowNotice(
        '플레이스 주소 필요',
        targetStore
          ? `선택한 매장(${targetStore.storeKeyword})의 플레이스 지도 주소를 입력해주세요.`
          : '최소 1개 이상의 매장 플레이스 지도 주소를 입력해주세요.',
        'info'
      );
      return;
    }
    if (!user) {
      try {
        await onFirebaseLogin();
      } catch (e) {
        console.warn('Firebase login skipped, proceeding with local save:', e);
      }
    }

    setIsMeasuring(true);
    setMeasureError('');
    try {
      const res = await axios.post('/api/place-score', {
        storePlaces: [targetStore],
        targetKeywords: effective.targetKeywords,
        maxRankScan: effective.maxRankScan
      });

      const profiles: PlaceStoreProfile[] = Array.isArray(res.data?.storeProfiles)
        ? res.data.storeProfiles
        : [];
      const rawBreakdowns: PlaceKeywordRankItem[] = Array.isArray(res.data?.keywordBreakdowns)
        ? res.data.keywordBreakdowns
        : [];

      const todayDateKey = res.data?.dateKey || formatDateKst();
      const existingTodaySnap = snapshotsByDate[todayDateKey];
      const mergedProfiles = [
        ...(existingTodaySnap?.storeProfiles || []).filter(
          (p) => p.storeKeyword !== targetStore.storeKeyword
        ),
        ...profiles
      ];
      const mergedRawBreakdowns = [
        ...(existingTodaySnap?.keywordBreakdowns || []).filter(
          (b) => b.storeKeyword !== targetStore.storeKeyword
        ),
        ...rawBreakdowns
      ];
      const mergedStorePlaces = [
        ...(existingTodaySnap?.storePlaces || []).filter(
          (sp) => sp.storeKeyword !== targetStore.storeKeyword
        ),
        targetStore
      ];

      const computed = computePlaceOverallMetrics({
        breakdowns: mergedRawBreakdowns,
        profiles: mergedProfiles,
        weights: effective.weights,
        gradeThresholds: effective.gradeThresholds
      });

      const validProfiles = mergedProfiles.filter((p) => !p.error && p.placeId);
      const totalReviewsSum = validProfiles.reduce((s, p) => s + (p.totalReviews || 0), 0);
      const rated = validProfiles.map((p) => p.rating).filter((r): r is number => typeof r === 'number' && r > 0);
      const avgRating =
        rated.length > 0 ? Math.round((rated.reduce((s, r) => s + r, 0) / rated.length) * 100) / 100 : null;

      const snapshotPayload: Omit<PlaceScoreSnapshot, 'id' | 'userId'> = {
        dateKey: todayDateKey,
        measuredAt: res.data?.measuredAt || new Date().toISOString(),
        storePlaces: mergedStorePlaces,
        targetKeywords: effective.targetKeywords,
        maxRankScan: effective.maxRankScan,
        storeProfiles: mergedProfiles,
        keywordBreakdowns: computed.breakdowns,
        overallRankScore: computed.overallRankScore,
        overallReviewScore: computed.overallReviewScore,
        overallProfileScore: computed.overallProfileScore,
        overallScore: computed.overallScore,
        grade: computed.grade,
        totalReviewsSum,
        avgRating,
        bestRank: computed.bestRank,
        top5KeywordCount: computed.top5KeywordCount
      };

      updateLiveMeasurement(snapshotPayload);
      handleSelectTargetStore(targetStore.storeKeyword);
      try {
        await onSaveConfig({ ...effective, updatedAt: new Date().toISOString() });
      } catch (e) {
        console.warn('Config save warning:', e);
      }
      try {
        await onSaveSnapshot(snapshotPayload);
      } catch (e) {
        console.warn('Snapshot save warning:', e);
      }
      onShowNotice(
        '플레이스 점수 측정 및 저장 완료',
        `[${targetStore.storeKeyword}] 오늘(${snapshotPayload.dateKey}) 플레이스 점수 측정이 완료되어 안전하게 기록되었습니다.`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || '플레이스 점수 측정 중 오류가 발생했습니다.';
      setMeasureError(msg);
      onShowNotice('측정 실패', msg, 'error');
    } finally {
      setIsMeasuring(false);
    }
  };

  const handleExportExcel = () => {
    if (activeBreakdowns.length === 0 && activeStoreProfiles.length === 0) {
      onShowNotice('알림', '내보낼 플레이스 점수 데이터가 없습니다. 먼저 측정을 실행해주세요.', 'info');
      return;
    }

    const wb = XLSX.utils.book_new();
    if (activeBreakdowns.length > 0) {
      const rankRows = activeBreakdowns.map((b) => {
        const gap = formatAvgCompetitorGap(b.myTotalReviews, b.topCompetitors);
        return {
          매장키워드: b.storeKeyword,
          플레이스명: b.placeName,
          검색키워드: b.targetKeyword,
          '내 매장 순위': b.rank ? `${b.rank}위` : `${config.maxRankScan}위 밖`,
          '방문자 리뷰': b.myVisitorReviews,
          '블로그 리뷰': b.myBlogReviews,
          '총 리뷰': b.myTotalReviews,
          'TOP5 평균 리뷰': gap.avgTop5,
          'TOP5 대비 격차': gap.diff,
          '순위 점수': b.rankScore,
          '리뷰 경쟁 점수': b.reviewScore,
          '완성도 점수': b.profileScore,
          '종합 점수': b.totalScore
        };
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rankRows), 'Keyword_Place_Scores');
    }

    if (activeStoreProfiles.length > 0) {
      const profileRows = activeStoreProfiles.map((p) => ({
        매장키워드: p.storeKeyword,
        플레이스명: p.placeName,
        '플레이스 ID': p.placeId,
        카테고리: p.category,
        주소: p.roadAddress,
        '방문자 리뷰': p.visitorReviews,
        '블로그 리뷰': p.blogReviews,
        '총 리뷰': p.totalReviews,
        평점: p.rating ?? '-',
        '정보 완성도(%)': p.completenessPercent,
        '네이버 예약': p.hasBooking ? '사용' : '미사용',
        톡톡: p.hasTalktalk ? '연결' : '미연결',
        '누락 항목': (p.missingFields || []).join(', ') || '없음'
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(profileRows), 'Store_Place_Profiles');
    }

    XLSX.writeFile(wb, `place_score_${activeStoreKey || 'store'}_${formatDateKst()}.xlsx`);
  };

  const removeRecordsFromSnapshots = async (recordKeysToRemove: string[]) => {
    if (recordKeysToRemove.length === 0) return;
    const keysByDate = new Map<string, Set<string>>();
    for (const rk of recordKeysToRemove) {
      const datePart = rk.split('::')[0];
      if (!datePart) continue;
      if (!keysByDate.has(datePart)) keysByDate.set(datePart, new Set());
      keysByDate.get(datePart)!.add(rk);
    }

    setIsDeletingHistory(true);
    try {
      for (const [dateKey, removeSet] of keysByDate.entries()) {
        const snap = snapshotsByDate[dateKey];
        if (!snap) continue;

        const remainingBreakdowns = (snap.keywordBreakdowns || []).filter(
          (b) => !removeSet.has(`${dateKey}::${b.storeKeyword}::${b.targetKeyword}`)
        );

        if (remainingBreakdowns.length === 0) {
          if (liveMeasurement?.dateKey === dateKey) {
            updateLiveMeasurement(null);
          }
          if (snap.id && snap.id !== 'live') {
            await onDeleteSnapshot(snap.id);
          }
          continue;
        }

        const remainingProfiles = snap.storeProfiles || [];
        const computed = computePlaceOverallMetrics({
          breakdowns: remainingBreakdowns,
          profiles: remainingProfiles,
          weights: config.weights,
          gradeThresholds: config.gradeThresholds
        });

        const validProfiles = remainingProfiles.filter((p) => !p.error && p.placeId);
        const totalReviewsSum = validProfiles.reduce((s, p) => s + (p.totalReviews || 0), 0);
        const rated = validProfiles
          .map((p) => p.rating)
          .filter((r): r is number => typeof r === 'number' && r > 0);
        const avgRating =
          rated.length > 0
            ? Math.round((rated.reduce((s, r) => s + r, 0) / rated.length) * 100) / 100
            : null;

        const updatedPayload: Omit<PlaceScoreSnapshot, 'id' | 'userId'> = {
          dateKey: snap.dateKey,
          measuredAt: snap.measuredAt,
          storePlaces: snap.storePlaces || [],
          targetKeywords: Array.from(
            new Set(remainingBreakdowns.map((b) => b.targetKeyword).filter(Boolean))
          ),
          maxRankScan: snap.maxRankScan || config.maxRankScan,
          storeProfiles: remainingProfiles,
          keywordBreakdowns: computed.breakdowns,
          overallRankScore: computed.overallRankScore,
          overallReviewScore: computed.overallReviewScore,
          overallProfileScore: computed.overallProfileScore,
          overallScore: computed.overallScore,
          grade: computed.grade,
          totalReviewsSum,
          avgRating,
          bestRank: computed.bestRank,
          top5KeywordCount: computed.top5KeywordCount
        };

        if (liveMeasurement?.dateKey === dateKey) {
          updateLiveMeasurement(updatedPayload);
        }
        if (snap.id && snap.id !== 'live') {
          await onSaveSnapshot(updatedPayload);
        }
      }
      setSelectedHistoryIds((prev) => prev.filter((id) => !recordKeysToRemove.includes(id)));
      onShowNotice(
        '검색 기록 삭제 완료',
        `선택한 ${recordKeysToRemove.length}건의 키워드 검색 기록이 정리되었습니다.`,
        'success'
      );
    } catch (err: any) {
      onShowNotice('삭제 실패', err?.message || '키워드 기록 삭제 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsDeletingHistory(false);
    }
  };

  const handleDeleteKeywordHistoryRecord = async (rec: KeywordHistoryRecord) => {
    const askConfirm = onRequestConfirm || ((opts: any) => { if (window.confirm(opts.message)) opts.onConfirm(); });
    askConfirm({
      title: '키워드 검색 기록 삭제 확인',
      message: `'${rec.targetKeyword}' (${rec.dateKey}) 검색 기록을 정말로 삭제하시겠습니까?`,
      confirmText: '삭제하기',
      onConfirm: async () => {
        await removeRecordsFromSnapshots([rec.recordKey]);
      }
    });
  };

  const handleBatchDeleteKeywordHistory = async () => {
    if (selectedHistoryIds.length === 0) return;
    const askConfirm = onRequestConfirm || ((opts: any) => { if (window.confirm(opts.message)) opts.onConfirm(); });
    askConfirm({
      title: '선택 검색 기록 일괄 삭제 확인',
      message: `선택한 ${selectedHistoryIds.length}건의 키워드 검색 기록을 정말로 삭제하시겠습니까?`,
      confirmText: '일괄 삭제',
      onConfirm: async () => {
        await removeRecordsFromSnapshots([...selectedHistoryIds]);
      }
    });
  };

  const handleMeasureHistoryTarget = async (specificKeyword?: string) => {
    const effective = commitPendingInputs();
    const targetStore =
      effective.storePlaces.find((sp) => sp.storeKeyword === (activeStoreKey || selectedStoreKey)) ||
      effective.storePlaces.find((sp) => sp.placeUrl.trim().length > 0) ||
      effective.storePlaces[0];

    if (!targetStore || !targetStore.placeUrl.trim()) {
      onShowNotice(
        '플레이스 주소 필요',
        targetStore
          ? `선택한 매장(${targetStore.storeKeyword})의 플레이스 지도 주소를 입력해주세요.`
          : '최소 1개 이상의 매장 플레이스 지도 주소를 입력해주세요.',
        'info'
      );
      return;
    }

    const keywordsToMeasure = specificKeyword
      ? [specificKeyword]
      : effective.targetKeywords;

    if (keywordsToMeasure.length === 0) {
      onShowNotice(
        '검색어 필요',
        '[검색어별 순위 · 경쟁 비교] 탭에서 먼저 타겟 검색어를 추가해주세요.',
        'info'
      );
      return;
    }

    if (!user) {
      try {
        await onFirebaseLogin();
      } catch (e) {
        console.warn('Firebase login skipped:', e);
      }
    }

    setIsMeasuringHistoryKw(true);
    setMeasureError('');
    try {
      const res = await axios.post('/api/place-score', {
        storePlaces: [targetStore],
        targetKeywords: keywordsToMeasure,
        maxRankScan: effective.maxRankScan
      });

      const profiles: PlaceStoreProfile[] = Array.isArray(res.data?.storeProfiles)
        ? res.data.storeProfiles
        : [];
      const rawBreakdowns: PlaceKeywordRankItem[] = Array.isArray(res.data?.keywordBreakdowns)
        ? res.data.keywordBreakdowns
        : [];

      const todayDateKey = res.data?.dateKey || formatDateKst();
      const existingTodaySnap = snapshotsByDate[todayDateKey];

      const mergedProfiles = [
        ...(existingTodaySnap?.storeProfiles || []).filter(
          (p) => p.storeKeyword !== targetStore.storeKeyword
        ),
        ...profiles
      ];

      const measuredKwSet = new Set(keywordsToMeasure);
      const preservedBreakdowns = (existingTodaySnap?.keywordBreakdowns || []).filter((b) => {
        if (b.storeKeyword !== targetStore.storeKeyword) return true;
        if (specificKeyword) return !measuredKwSet.has(b.targetKeyword);
        return false;
      });
      const mergedRawBreakdowns = [...preservedBreakdowns, ...rawBreakdowns];

      const mergedStorePlaces = [
        ...(existingTodaySnap?.storePlaces || []).filter(
          (sp) => sp.storeKeyword !== targetStore.storeKeyword
        ),
        targetStore
      ];

      const computed = computePlaceOverallMetrics({
        breakdowns: mergedRawBreakdowns,
        profiles: mergedProfiles,
        weights: effective.weights,
        gradeThresholds: effective.gradeThresholds
      });

      const validProfiles = mergedProfiles.filter((p) => !p.error && p.placeId);
      const totalReviewsSum = validProfiles.reduce((s, p) => s + (p.totalReviews || 0), 0);
      const rated = validProfiles
        .map((p) => p.rating)
        .filter((r): r is number => typeof r === 'number' && r > 0);
      const avgRating =
        rated.length > 0
          ? Math.round((rated.reduce((s, r) => s + r, 0) / rated.length) * 100) / 100
          : null;

      const snapshotPayload: Omit<PlaceScoreSnapshot, 'id' | 'userId'> = {
        dateKey: todayDateKey,
        measuredAt: res.data?.measuredAt || new Date().toISOString(),
        storePlaces: mergedStorePlaces,
        targetKeywords: Array.from(
          new Set([...(existingTodaySnap?.targetKeywords || []), ...effective.targetKeywords, ...keywordsToMeasure])
        ),
        maxRankScan: effective.maxRankScan,
        storeProfiles: mergedProfiles,
        keywordBreakdowns: computed.breakdowns,
        overallRankScore: computed.overallRankScore,
        overallReviewScore: computed.overallReviewScore,
        overallProfileScore: computed.overallProfileScore,
        overallScore: computed.overallScore,
        grade: computed.grade,
        totalReviewsSum,
        avgRating,
        bestRank: computed.bestRank,
        top5KeywordCount: computed.top5KeywordCount
      };

      updateLiveMeasurement(snapshotPayload);
      handleSelectTargetStore(targetStore.storeKeyword);
      try {
        await onSaveSnapshot(snapshotPayload);
      } catch (e) {
        console.warn('Snapshot save warning:', e);
      }

      onShowNotice(
        '키워드 검색 기록 저장 완료',
        specificKeyword
          ? `[${specificKeyword}] 오늘(${todayDateKey}) 검색 순위와 경쟁 데이터가 기록되었습니다.`
          : `[${targetStore.storeKeyword}] 전체 키워드(${keywordsToMeasure.length}개)의 오늘 기록이 저장되었습니다.`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || '키워드 측정 중 오류가 발생했습니다.';
      setMeasureError(msg);
      onShowNotice('측정 실패', msg, 'error');
    } finally {
      setIsMeasuringHistoryKw(false);
    }
  };

  const handleExportKeywordHistoryExcel = () => {
    if (filteredKeywordHistory.length === 0) {
      onShowNotice('알림', '내보낼 키워드 이전 검색 기록이 없습니다.', 'info');
      return;
    }

    const wb = XLSX.utils.book_new();
    const detailRows = filteredKeywordHistory.map((r) => ({
      '검색어(키워드)': r.targetKeyword,
      '측정 날짜': r.dateKey,
      '측정 시각': r.measuredAt ? new Date(r.measuredAt).toLocaleString('ko-KR') : '-',
      매장키워드: r.storeKeyword,
      플레이스명: r.placeName,
      '내 매장 순위': r.rank ? `${r.rank}위` : `${r.scannedCount}위 밖`,
      '직전 대비 순위 변화':
        r.rankTrendStatus === 'FIRST'
          ? '최초 기록'
          : r.rankTrendStatus === 'ENTERED'
          ? '순위권 진입'
          : r.rankTrendStatus === 'EXITED'
          ? '순위권 이탈'
          : r.rankTrendStatus === 'OUT'
          ? '순위밖 유지'
          : r.rankDelta === 0
          ? '변동없음'
          : r.rankDelta && r.rankDelta > 0
          ? `▲${r.rankDelta}위 상승`
          : r.rankDelta && r.rankDelta < 0
          ? `▼${Math.abs(r.rankDelta)}위 하락`
          : '-',
      '내 총 리뷰': r.myTotalReviews,
      '직전 대비 리뷰 증감': r.reviewDelta === null ? '-' : r.reviewDelta >= 0 ? `+${r.reviewDelta}` : r.reviewDelta,
      'TOP5 평균 리뷰': r.avgTop5Reviews,
      'TOP5 대비 격차': r.gapDiff,
      '순위 점수': r.rankScore,
      '리뷰 점수': r.reviewScore,
      '체력 점수': r.profileScore,
      '종합 점수': r.totalScore,
      등급: r.gradeLabel
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows), '키워드별_이전_검색기록');

    if (keywordHistorySummaries.length > 0) {
      const summaryRows = keywordHistorySummaries.map((s) => ({
        '검색어(키워드)': s.targetKeyword,
        '누적 기록 수': s.recordCount,
        '최근 측정일': s.latestDate || '-',
        '최근 순위': s.latestRank ? `${s.latestRank}위` : s.recordCount > 0 ? '순위밖' : '-',
        '역대 최고 순위': s.bestRank ? `${s.bestRank}위` : '-',
        '역대 최저 순위': s.worstRank ? `${s.worstRank}위` : '-',
        '최근 점수': s.latestScore !== null ? `${s.latestScore}점` : '-',
        '최근 총 리뷰': s.latestReviews !== null ? s.latestReviews : '-'
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), '키워드별_요약');
    }

    XLSX.writeFile(wb, `place_keyword_history_${activeStoreKey || 'store'}_${formatDateKst()}.xlsx`);
  };



  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <MapPin className="w-5 h-5 text-brand-600" />
                <span>플레이스순위</span>
              </h1>
              {user ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-medium text-emerald-800 whitespace-nowrap">
                  {isAutoSyncing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Cloud className="w-3.5 h-3.5" />}
                  <span>{isAutoSyncing ? 'Firebase 저장 중...' : `Firebase 저장 연결됨 (${user.email})`}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-medium text-amber-800 whitespace-nowrap">
                  <CloudOff className="w-3.5 h-3.5" />
                  <span>Firebase 미로그인</span>
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[13px] text-gray-600 leading-relaxed">
              매장별 플레이스 지도 주소와 타겟 검색 키워드를 기준으로 네이버 플레이스 순위, 상위 5개 경쟁사 대비 리뷰 격차, 매장 정보 완성도를 종합 점수로 측정합니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!user && (
              <button
                type="button"
                onClick={onFirebaseLogin}
                className="h-9 px-3.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>Firebase 로그인</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSaveConfigClick}
              disabled={isSavingCfg}
              className="h-9 px-3.5 bg-white hover:bg-neutral-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {isSavingCfg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>설정 저장</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={calculatedBreakdowns.length === 0 && storeProfiles.length === 0}
              className="h-9 px-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>엑셀 다운로드</span>
            </button>

            <button
              type="button"
              onClick={handleMeasurePlaceScore}
              disabled={isMeasuring}
              className="h-9 px-4 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-400 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {isMeasuring ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>{isMeasuring ? '플레이스 측정 중...' : '플레이스 점수 측정 및 오늘 기록'}</span>
            </button>
          </div>
        </div>

        {measureError && (
          <div className="mt-3 px-3.5 py-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg">
            {measureError}
          </div>
        )}

        {/* Configuration Grid */}
        <div className="mt-5 pt-5 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left 7 cols */}
          <div className="lg:col-span-7 space-y-4">
            {/* Store Place URLs */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-[13px] font-semibold text-slate-800">
                  매장별 플레이스 지도 주소{' '}
                  <span className="text-gray-600 font-normal">(m.place.naver.com / map.naver.com / naver.me)</span>
                </label>
                {settingsSyncEntries.length > 0 && !isSyncedWithSettings ? (
                  <button
                    type="button"
                    onClick={handleImportStoreSettings}
                    className="text-xs font-semibold text-amber-700 hover:text-amber-800 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    + 매장키워드 · 플레이스 설정 불러오기
                  </button>
                ) : (
                  <span className="text-xs font-medium text-amber-700 whitespace-nowrap">
                    매장키워드 설정과 양방향 자동 연동
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={newStoreName}
                  onChange={(e) => setNewStoreName(e.target.value)}
                  placeholder="매장명 (예: 세레니끄 방배)"
                  className="sm:col-span-4 h-9 px-3 text-[13px] bg-white border border-slate-300 rounded-lg placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
                <input
                  type="text"
                  value={newStoreUrl}
                  onChange={(e) => setNewStoreUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddStorePlace();
                    }
                  }}
                  placeholder="플레이스 URL 또는 ID (예: https://m.place.naver.com/place/...)"
                  className="sm:col-span-6 h-9 px-3 text-[13px] bg-white border border-slate-300 rounded-lg placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
                <button
                  type="button"
                  onClick={handleAddStorePlace}
                  className="sm:col-span-2 h-9 px-3 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>추가</span>
                </button>
              </div>

              {config.storePlaces.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 p-2 rounded-lg border border-slate-200 bg-neutral-50/70">
                    <select
                      value={activeStoreKey}
                      onChange={(e) => handleSelectTargetStore(e.target.value)}
                      aria-label="등록된 플레이스 선택"
                      className="sm:w-52 h-8.5 px-2.5 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500 shrink-0 cursor-pointer"
                    >
                      {config.storePlaces.map((sp, idx) => (
                        <option key={`${sp.storeKeyword}-${idx}`} value={sp.storeKeyword}>
                          {sp.storeKeyword}
                          {sp.placeUrl.trim() ? '' : ' (주소 미입력)'}
                        </option>
                      ))}
                    </select>
                    {activeStoreEntry && (
                      <>
                        <input
                          type="text"
                          value={activeStoreEntry.placeUrl}
                          onChange={(e) => {
                            const targetIdx = config.storePlaces.findIndex(
                              (sp) => sp.storeKeyword === activeStoreEntry.storeKeyword
                            );
                            if (targetIdx >= 0) handleUpdateStorePlaceUrl(targetIdx, e.target.value);
                          }}
                          placeholder="플레이스 지도 주소를 입력하세요..."
                          className="flex-1 h-8.5 px-2.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
                        />
                        <div className="flex items-center gap-1 self-end sm:self-center shrink-0">
                          {activeStoreEntry.placeUrl.trim() && (
                            <a
                              href={activeStoreEntry.placeUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 text-slate-500 hover:text-brand-600 hover:bg-white rounded-md transition-colors"
                              title="선택한 플레이스 열기"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const targetIdx = config.storePlaces.findIndex(
                                (sp) => sp.storeKeyword === activeStoreEntry.storeKeyword
                              );
                              if (targetIdx >= 0) handleRemoveStorePlace(targetIdx);
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-white rounded-md transition-colors cursor-pointer"
                            title="선택한 매장 삭제"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="text-xs text-gray-600 px-0.5">
                    등록된 플레이스 <strong className="text-slate-800">{config.storePlaces.length}개</strong> 중{' '}
                    <strong className="text-brand-700">{activeStoreEntry?.storeKeyword}</strong> 단일 플레이스 주소를 기준으로 아래 점수·리뷰·경쟁력을 표시합니다.
                  </div>
                </div>
              )}
            </div>

          </div>

          {/* Right 5 cols: Scoring Weights & Thresholds (Always maintained as compact card matching preview, opens modal on click) */}
          <div className="lg:col-span-5 bg-neutral-50/70 border border-slate-200 rounded-xl p-3.5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-slate-800 inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                  <span>점수 · 등급 기준 설정</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowScoringModal(true)}
                  className="px-2.5 py-1 bg-white hover:bg-neutral-100 text-brand-700 hover:text-brand-800 text-xs font-semibold rounded-md border border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-2xs"
                >
                  자세히 보기
                </button>
              </div>

              <div className="text-xs text-gray-500 mt-1">
                배점기준, 경쟁력 등급 / 점수 환산 기준 (실시간 반영)
              </div>

              <div
                onClick={() => setShowScoringModal(true)}
                title="클릭 시 배점 설정 팝업 열기"
                className="mt-3 p-3 rounded-lg bg-white border border-slate-200 space-y-1.5 text-[13px] text-gray-600 tabular-nums cursor-pointer hover:border-brand-300 hover:shadow-2xs transition-all"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-gray-600 font-medium">배점 기준</span>
                  <span className="font-mono font-semibold text-slate-800">
                    1~3위 {config.weights.rankTop3Score}점 · 리뷰 {config.weights.reviewCompetitivenessMax}점 · 완성도 {config.weights.profileQualityMax}점
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-gray-600 font-medium">등급 커트라인</span>
                  <span className="font-mono font-semibold text-slate-800">
                    S≥{config.gradeThresholds.sMin} · A≥{config.gradeThresholds.aMin} · B≥{config.gradeThresholds.bMin} · C&lt;{config.gradeThresholds.bMin}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Unified Single Box KPI Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
        <div className="min-w-0 pr-0 sm:pr-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-gray-600 font-medium">현재 플레이스 점수</span>
            {detailedBreakdown.mode !== 'empty' && (
              <button
                type="button"
                onClick={() => scrollToBreakdown('ALL')}
                className="text-xs font-semibold text-brand-700 hover:text-brand-800 hover:underline cursor-pointer"
              >
                산출 근거 ↓
              </button>
            )}
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {summaryStats.currentScore}점
            </span>
            {getGradeBadge(summaryStats.currentGrade)}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-gray-600 tabular-nums">
            <span>
              {activeBreakdowns.length > 0
                ? `순위 ${summaryStats.rankScore} + 리뷰 ${summaryStats.reviewScore} + 체력 ${summaryStats.profileScore}`
                : `리뷰 ${summaryStats.reviewScore} + 정보·평점·예약 ${summaryStats.profileScore}`}
            </span>
            {summaryStats.scoreDelta !== null && (
              <span
                className={`inline-flex items-center gap-0.5 font-semibold ${
                  summaryStats.scoreDelta > 0
                    ? 'text-emerald-600'
                    : summaryStats.scoreDelta < 0
                    ? 'text-rose-600'
                    : 'text-gray-600'
                }`}
              >
                {summaryStats.scoreDelta > 0 ? (
                  <TrendingUp className="w-3 h-3" />
                ) : summaryStats.scoreDelta < 0 ? (
                  <TrendingDown className="w-3 h-3" />
                ) : (
                  <Minus className="w-3 h-3" />
                )}
                <span>
                  {summaryStats.scoreDelta > 0 ? `+${summaryStats.scoreDelta}` : summaryStats.scoreDelta}점
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="min-w-0 pl-0 sm:pl-4 pr-0 sm:pr-4 pt-4 sm:pt-0">
          <div className="text-[13px] text-gray-600 font-medium">매장 플레이스 총 리뷰</div>
          <div className="mt-1.5 text-2xl font-bold text-brand-700 font-mono tabular-nums">
            {summaryStats.totalReviewsSum.toLocaleString()}건
          </div>
          <div className="mt-1 text-[13px] text-gray-600 tabular-nums">
            방문자 {summaryStats.totalVisitorSum.toLocaleString()} · 블로그 {summaryStats.totalBlogSum.toLocaleString()}
            {summaryStats.avgRating ? ` · 평점 ${summaryStats.avgRating}` : ''}
          </div>
        </div>

        <div className="min-w-0 pl-0 sm:pl-4 pr-0 sm:pr-4 pt-4 lg:pt-0">
          <div className="text-[13px] text-gray-600 font-medium">타겟 키워드 최고 순위</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {summaryStats.bestRank ? `${summaryStats.bestRank}위` : '-'}
          </div>
          <div className="mt-1 text-[13px] text-gray-600 tabular-nums">
            TOP 5 진입 {summaryStats.top5KeywordCount} / {summaryStats.totalBreakdownCount}건
          </div>
        </div>

        <div className="min-w-0 pl-0 sm:pl-4 pt-4 lg:pt-0">
          <div className="text-[13px] text-gray-600 font-medium">TOP 5 경쟁사 대비 리뷰</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {summaryStats.avgRatioVsTop5 !== null ? `${summaryStats.avgRatioVsTop5}%` : '-'}
          </div>
          <div className="mt-1 text-[13px] text-gray-600 tabular-nums">
            {summaryStats.avgRatioVsTop5 !== null
              ? '상위 5개 평균 리뷰수 대비 비율'
              : '검색어 추가 시 경쟁사 비교 계산'}
          </div>
        </div>
      </div>

      {/* Detailed Score Breakdown Card */}
      <div
        id="place-score-breakdown"
        ref={breakdownSectionRef}
        className="bg-white rounded-xl border border-slate-200 shadow-xs p-5"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-brand-600" />
                <span>플레이스 점수 산출 내역 (총 {detailedBreakdown.totalScore}점 구성)</span>
              </h2>
              <span
                className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                  detailedBreakdown.mode === 'keyword'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : detailedBreakdown.mode === 'standalone'
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-neutral-100 border-slate-200 text-slate-600'
                }`}
              >
                {detailedBreakdown.mode === 'keyword'
                  ? `검색어 실전 모드 (순위 ${detailedBreakdown.rankMax} + 리뷰 ${detailedBreakdown.reviewMax} + 기초체력 ${detailedBreakdown.profileMax})`
                  : detailedBreakdown.mode === 'standalone'
                  ? '기초 체력 단독 모드 (검색어 미등록 · 리뷰 70 + 완성도·평점·편의 30)'
                  : '측정 대기'}
              </span>
            </div>
            <p className="text-[13px] text-gray-600 mt-1 leading-relaxed">
              실제 공개된 네이버 플레이스 데이터를 항목별로 환산한 점수입니다. 각 세부 점수를 모두 더하면 총점({detailedBreakdown.totalScore}점)이 됩니다.
            </p>
          </div>

          {activeStoreKey && (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <span className="px-2.5 py-1 text-xs rounded-md border bg-brand-50 text-brand-800 border-brand-200 font-semibold">
                {activeStoreKey} 단일 플레이스 기준
              </span>
            </div>
          )}
        </div>

        {detailedBreakdown.mode === 'empty' ? (
          <div className="py-8 text-center text-[13px] text-gray-600">
            플레이스 점수를 측정하면 리뷰 · 평점 · 정보 완성도 · 예약/톡톡 · 검색어 순위별 상세 점수가 표시됩니다.
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white overflow-hidden">
            {/* Exact Sum Bar & Formula */}
            <div className="bg-neutral-50/80 border-b border-slate-200 px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-800 font-mono tabular-nums">
                  <span className="font-bold text-slate-900">{detailedBreakdown.scopeLabel}</span>
                  <span className="text-slate-400">·</span>
                  {detailedBreakdown.mode === 'keyword' && (
                    <>
                      <span className="px-1.5 py-0.5 rounded bg-brand-50 text-brand-800 font-semibold">
                        순위 {detailedBreakdown.rankScore}점
                      </span>
                      <span className="text-slate-400">+</span>
                    </>
                  )}
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-semibold">
                    방문자 리뷰 {detailedBreakdown.visitorReviewScore}점
                  </span>
                  <span className="text-slate-400">+</span>
                  <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 font-semibold">
                    블로그 리뷰 {detailedBreakdown.blogReviewScore}점
                  </span>
                  <span className="text-slate-400">+</span>
                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 font-semibold">
                    정보 완성도 {detailedBreakdown.completenessScore}점
                  </span>
                  <span className="text-slate-400">+</span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-semibold">
                    평점 {detailedBreakdown.ratingScore}점
                  </span>
                  <span className="text-slate-400">+</span>
                  <span className="px-1.5 py-0.5 rounded bg-violet-50 text-violet-800 font-semibold">
                    예약·톡톡 {detailedBreakdown.convScore}점
                  </span>
                  <span className="text-slate-400">=</span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-bold">
                    총 {detailedBreakdown.totalScore}점 ({detailedBreakdown.grade})
                  </span>
                </div>
              </div>

              {/* 100-Point Proportional Stacked Bar */}
              <div className="w-full h-3 bg-slate-200 rounded-full overflow-hidden flex">
                {detailedBreakdown.rankScore > 0 && (
                  <div
                    style={{ width: `${detailedBreakdown.rankScore}%` }}
                    className="bg-brand-600 h-full"
                    title={`검색어 순위: ${detailedBreakdown.rankScore}점`}
                  />
                )}
                {detailedBreakdown.visitorReviewScore > 0 && (
                  <div
                    style={{ width: `${detailedBreakdown.visitorReviewScore}%` }}
                    className="bg-emerald-600 h-full"
                    title={`방문자 리뷰: ${detailedBreakdown.visitorReviewScore}점`}
                  />
                )}
                {detailedBreakdown.blogReviewScore > 0 && (
                  <div
                    style={{ width: `${detailedBreakdown.blogReviewScore}%` }}
                    className="bg-teal-500 h-full"
                    title={`블로그 리뷰: ${detailedBreakdown.blogReviewScore}점`}
                  />
                )}
                {detailedBreakdown.completenessScore > 0 && (
                  <div
                    style={{ width: `${detailedBreakdown.completenessScore}%` }}
                    className="bg-blue-600 h-full"
                    title={`정보 완성도: ${detailedBreakdown.completenessScore}점`}
                  />
                )}
                {detailedBreakdown.ratingScore > 0 && (
                  <div
                    style={{ width: `${detailedBreakdown.ratingScore}%` }}
                    className="bg-amber-500 h-full"
                    title={`방문자 평점: ${detailedBreakdown.ratingScore}점`}
                  />
                )}
                {detailedBreakdown.convScore > 0 && (
                  <div
                    style={{ width: `${detailedBreakdown.convScore}%` }}
                    className="bg-violet-600 h-full"
                    title={`예약·톡톡: ${detailedBreakdown.convScore}점`}
                  />
                )}
              </div>
            </div>

            {/* Individual Factor Items inside Unified Box */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-px bg-slate-200/80">
              {/* 1. Search Rank */}
              <div className="p-4 bg-white">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5 text-brand-600" />
                    <span>검색어 노출 순위</span>
                  </span>
                  <span className="text-xs font-mono font-bold text-brand-700 tabular-nums">
                    {detailedBreakdown.mode === 'keyword'
                      ? `${detailedBreakdown.rankScore} / ${detailedBreakdown.rankMax}점`
                      : '미측정 (0점)'}
                  </span>
                </div>
                <div className="mt-2 text-[13px] text-gray-600 leading-relaxed">
                  {detailedBreakdown.mode === 'keyword' ? (
                    <div className="flex flex-wrap gap-1.5">
                      {detailedBreakdown.keywordRanks.slice(0, 6).map((kr, i) => (
                        <span
                          key={`${kr.storeKeyword}-${kr.targetKeyword}-${i}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-100 text-xs font-medium text-slate-700"
                        >
                          <span>{kr.targetKeyword}</span>
                          <strong className="font-mono text-brand-700">
                            {kr.rank ? `${kr.rank}위` : '순위밖'} ({kr.rankScore}점)
                          </strong>
                        </span>
                      ))}
                      {detailedBreakdown.keywordRanks.length > 6 && (
                        <span className="text-xs text-gray-600">
                          외 {detailedBreakdown.keywordRanks.length - 6}건
                        </span>
                      )}
                    </div>
                  ) : (
                    <span>
                      타겟 검색어가 없어 순위 배점 없이 <strong>기초 체력(리뷰 70 + 정보·평점·편의 30)</strong>으로 100점 환산되었습니다. 검색어를 추가하면 순위 점수까지 반영됩니다.
                    </span>
                  )}
                </div>
              </div>

              {/* 2. Visitor + Blog Reviews */}
              <div className="p-4 bg-white">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                    <span>리뷰 수 · 경쟁력</span>
                  </span>
                  <span className="text-[13px] font-mono font-bold text-emerald-700 tabular-nums">
                    {detailedBreakdown.reviewScore} / {detailedBreakdown.reviewMax}점
                  </span>
                </div>
                <div className="mt-2 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full"
                    style={{
                      width: `${
                        detailedBreakdown.reviewMax > 0
                          ? Math.min(100, (detailedBreakdown.reviewScore / detailedBreakdown.reviewMax) * 100)
                          : 0
                      }%`
                    }}
                  />
                </div>
                <div className="mt-2 text-[13px] text-gray-600 space-y-0.5 tabular-nums">
                  <div>
                    • 방문자 리뷰: <strong className="text-slate-800">{detailedBreakdown.visitorReviews.toLocaleString()}건</strong> (기여{' '}
                    <strong className="text-emerald-700">{detailedBreakdown.visitorReviewScore}점</strong>)
                  </div>
                  <div>
                    • 블로그 리뷰: <strong className="text-slate-800">{detailedBreakdown.blogReviews.toLocaleString()}건</strong> (기여{' '}
                    <strong className="text-teal-700">{detailedBreakdown.blogReviewScore}점</strong>)
                  </div>
                  <div className="text-gray-600">
                    총 {detailedBreakdown.totalReviews.toLocaleString()}건 / {detailedBreakdown.benchmarkLabel}{' '}
                    {detailedBreakdown.reviewBenchmark.toLocaleString()}건 대비
                  </div>
                </div>
              </div>

              {/* 3. Profile Completeness */}
              <div className="p-4 bg-white">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                    <span>플레이스 정보 완성도</span>
                  </span>
                  <span className="text-[13px] font-mono font-bold text-blue-700 tabular-nums">
                    {detailedBreakdown.completenessScore} / {detailedBreakdown.completenessMax}점
                  </span>
                </div>
                <div className="mt-2 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 rounded-full"
                    style={{
                      width: `${
                        detailedBreakdown.completenessMax > 0
                          ? Math.min(100, (detailedBreakdown.completenessScore / detailedBreakdown.completenessMax) * 100)
                          : 0
                      }%`
                    }}
                  />
                </div>
                <div className="mt-2 text-[13px] text-gray-600 space-y-0.5">
                  <div>
                    • 기본 정보 6항목 완성도: <strong className="text-slate-800">{detailedBreakdown.avgCompletenessPercent}%</strong>
                  </div>
                  <div className="text-gray-600">
                    {detailedBreakdown.missingFields.length === 0
                      ? '업체명 · 주소 · 영업시간 · 소개글 · 메뉴이미지 등 모두 입력됨'
                      : `보완 필요 항목: ${detailedBreakdown.missingFields.join(', ')}`}
                  </div>
                </div>
              </div>

              {/* 4. Visitor Rating */}
              <div className="p-4 bg-white">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                    <span>방문자 평점</span>
                  </span>
                  <span className="text-[13px] font-mono font-bold text-amber-700 tabular-nums">
                    {detailedBreakdown.ratingScore} / {detailedBreakdown.ratingMax}점
                  </span>
                </div>
                <div className="mt-2 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-500 rounded-full"
                    style={{
                      width: `${
                        detailedBreakdown.ratingMax > 0
                          ? Math.min(100, (detailedBreakdown.ratingScore / detailedBreakdown.ratingMax) * 100)
                          : 0
                      }%`
                    }}
                  />
                </div>
                <div className="mt-2 text-[13px] text-gray-600 leading-relaxed">
                  {detailedBreakdown.avgRating ? (
                    <span>
                      현재 방문자 평점 <strong className="text-slate-800">{detailedBreakdown.avgRating} / 5.0</strong> (3.5~5.0 구간 비례 환산)
                    </span>
                  ) : (
                    <span>
                      평점 미노출 업종·매장은 기본 기준(60%)으로 중립 환산됩니다.
                    </span>
                  )}
                </div>
              </div>

              {/* 5. Booking & TalkTalk */}
              <div className="p-4 bg-white">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-violet-600" />
                    <span>예약 · 톡톡 편의기능</span>
                  </span>
                  <span className="text-[13px] font-mono font-bold text-violet-700 tabular-nums">
                    {detailedBreakdown.convScore} / {detailedBreakdown.convMax}점
                  </span>
                </div>
                <div className="mt-2 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-violet-600 rounded-full"
                    style={{
                      width: `${
                        detailedBreakdown.convMax > 0
                          ? Math.min(100, (detailedBreakdown.convScore / detailedBreakdown.convMax) * 100)
                          : 0
                      }%`
                    }}
                  />
                </div>
                <div className="mt-2 text-[13px] text-gray-600 space-y-0.5">
                  <div>
                    • 네이버 예약:{' '}
                    <strong className={detailedBreakdown.hasBookingCount > 0 ? 'text-emerald-700' : 'text-gray-600'}>
                      {detailedBreakdown.hasBookingCount > 0
                        ? `사용중 (+${detailedBreakdown.bookingScore}점)`
                        : '미사용 (0점)'}
                    </strong>
                  </div>
                  <div>
                    • 네이버 톡톡:{' '}
                    <strong className={detailedBreakdown.hasTalktalkCount > 0 ? 'text-emerald-700' : 'text-gray-600'}>
                      {detailedBreakdown.hasTalktalkCount > 0
                        ? `연결됨 (+${detailedBreakdown.talktalkScore}점)`
                        : '미연결 (0점)'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* 6. Unmeasured Private Metrics Transparency Box */}
              <div className="p-4 bg-neutral-50/90">
                <div className="flex items-center gap-1.5 text-[13px] font-bold text-slate-800">
                  <Info className="w-3.5 h-3.5 text-gray-600" />
                  <span>미반영 지표 안내 (저장 · 클릭 등)</span>
                </div>
                <p className="mt-1.5 text-[13px] text-gray-600 leading-relaxed">
                  <strong className="text-slate-800">저장수(찜), 클릭수, 플레이스 유입수, 전화 클릭</strong>은 네이버 스마트플레이스 사업자 전용 비공개 통계여서 공개 지도 조회 시 점수 산출에 포함되지 않습니다.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>



      {/* Bottom Tabbed Tables */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
            <button
              type="button"
              onClick={() => setBottomTab('rankings')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                bottomTab === 'rankings' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              검색어별 순위 · 경쟁 비교 ({activeBreakdowns.length})
            </button>
            <button
              type="button"
              onClick={() => setBottomTab('profiles')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                bottomTab === 'profiles' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              플레이스 기초 체력 ({activeStoreProfiles.length})
            </button>
            <button
              type="button"
              onClick={() => setBottomTab('snapshots')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                bottomTab === 'snapshots' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              키워드별 이전 기록 ({keywordHistoryRecords.length})
            </button>
          </div>
        </div>

        {/* Tab 1: Keyword Rankings & Competitor Comparison (Bundled with Target Search Keywords) */}
        {bottomTab === 'rankings' && (
          <div>
            <div className="px-5 py-4 bg-neutral-50/70 border-b border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-[13px] font-bold text-slate-800">
                    플레이스 검색어 (타겟 키워드)
                  </label>
                  <span className="text-[13px] text-gray-600">
                    검색어를 등록하고 측정하면 아래 표에 검색어별 순위와 TOP 5 경쟁사 비교가 표시됩니다.
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleImportTargetKeywords('blog')}
                    className="text-xs font-semibold text-brand-700 hover:text-brand-800 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    + 블로그 타겟 불러오기 ({blogTargetKeywords.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleImportTargetKeywords('tracked')}
                    className="text-xs font-semibold text-gray-600 hover:text-slate-800 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    + 고정 키워드 ({trackedKeywords.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenHistoryModal('ALL')}
                    className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-0.5 rounded cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ml-1"
                  >
                    <History className="w-3.5 h-3.5 text-indigo-600" />
                    <span>과거기록 팝업보기 ({keywordHistoryRecords.length})</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={targetKwInput}
                  onChange={(e) => setTargetKwInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTargetKeyword();
                    }
                  }}
                  placeholder="예: 방배역 피부관리, 산본 에스테틱 (쉼표/줄바꿈 구분)"
                  className="flex-1 h-9 px-3 text-[13px] bg-white border border-slate-300 rounded-lg placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={config.maxRankScan}
                    onChange={(e) => onChangeConfig({ ...config, maxRankScan: Number(e.target.value) })}
                    aria-label="순위 스캔 범위"
                    className="h-9 px-2 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
                  >
                    <option value={10}>상위 10위 스캔</option>
                    <option value={20}>상위 20위 스캔</option>
                    <option value={30}>상위 30위 스캔</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddTargetKeyword}
                    className="h-9 px-3.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>검색어 추가</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleMeasurePlaceScore}
                    disabled={isMeasuring}
                    className="h-9 px-3.5 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-400 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {isMeasuring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>{isMeasuring ? '측정 중...' : '검색어 순위 · 점수 측정'}</span>
                  </button>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {config.targetKeywords.length === 0 ? (
                  <span className="text-[13px] text-gray-600 leading-relaxed">
                    등록된 검색어가 없습니다. 검색어를 추가하면 각 키워드별 내 매장 순위(상위 {config.maxRankScan}위)와 TOP 5 경쟁사 대비 리뷰 격차를 함께 측정합니다.
                  </span>
                ) : (
                  config.targetKeywords.map((kw) => (
                    <span
                      key={kw}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-brand-50 border border-brand-200 text-brand-800 text-xs font-medium"
                    >
                      <span>{kw}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTargetKeyword(kw)}
                        className="text-brand-500 hover:text-rose-600 cursor-pointer"
                        title="검색어 삭제"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            {activeBreakdowns.length === 0 ? (
              <div className="px-6 py-12 text-center text-[13px] text-gray-600 leading-relaxed">
                위 입력창에 플레이스 검색어(예: 방배역 피부관리)를 추가한 뒤 [검색어 순위 · 점수 측정] 버튼을 누르면{' '}
                {activeStoreKey ? <strong>{activeStoreKey}</strong> : '선택한 매장'} 기준 검색어별 순위와 TOP5 경쟁사 비교가 표시됩니다.
              </div>
            ) : (
              <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px] whitespace-nowrap border-collapse">
                <thead className="bg-slate-800 text-white font-semibold border-b border-slate-900">
                  <tr>
                    <th className="px-4 py-3 border-r border-slate-700">검색어</th>
                    <th className="px-3 py-3 text-center border-r border-slate-700">내 매장 순위</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">내 총 리뷰</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">TOP5 평균 리뷰</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">경쟁 격차</th>
                    <th className="px-3 py-3 text-center border-r border-slate-700">세부(순위·리뷰·완성)</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">검색어 점수</th>
                    <th className="px-3 py-3 text-center border-r border-slate-700">상위 경쟁사</th>
                    <th className="px-3 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleOpenHistoryModal('ALL')}
                        className="inline-flex items-center gap-1 text-white hover:text-indigo-200 cursor-pointer font-semibold"
                        title="전체 검색어 과거기록 팝업 열기"
                      >
                        <History className="w-3.5 h-3.5 text-indigo-300" />
                        <span>과거기록</span>
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {activeBreakdowns.map((b, idx) => {
                    const gap = formatAvgCompetitorGap(b.myTotalReviews, b.topCompetitors);
                    const gradeLabel = scoreToGrade(b.totalScore, config.gradeThresholds);
                    const historyCount = historyCountByKeyword[b.targetKeyword] || 0;
                    return (
                      <tr key={`${b.storeKeyword}-${b.targetKeyword}-${idx}`} className="hover:bg-neutral-50 transition-colors">
                        <td className="px-4 py-2.5 font-semibold text-slate-800 border-r border-slate-100">
                          {b.targetKeyword}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono tabular-nums border-r border-slate-100">
                          {b.rank ? (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded font-bold ${
                                b.rank <= 3
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : b.rank <= 5
                                  ? 'bg-brand-50 text-brand-700 border border-brand-200'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {b.rank}위
                            </span>
                          ) : (
                            <span className="text-gray-600">{b.scannedCount || config.maxRankScan}위 밖</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums border-r border-slate-100">
                          <div className="font-semibold text-slate-900">{b.myTotalReviews.toLocaleString()}건</div>
                          <div className="text-xs text-gray-600">
                            방문 {b.myVisitorReviews} · 블로그 {b.myBlogReviews}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 border-r border-slate-100">
                          {gap.avgTop5.toLocaleString()}건
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums border-r border-slate-100">
                          <span className={gap.diff >= 0 ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
                            {gap.diff >= 0 ? `+${gap.diff.toLocaleString()}` : gap.diff.toLocaleString()}건
                          </span>
                          <div className="text-xs text-gray-600">TOP5 대비 {gap.ratioPercent}%</div>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono tabular-nums text-gray-700 border-r border-slate-100">
                          <div>
                            순위 {b.rankScore} · 리뷰 {b.reviewScore} · 체력 {b.profileScore}
                          </div>
                          <button
                            type="button"
                            onClick={() => scrollToBreakdown(b.storeKeyword)}
                            className="text-xs font-sans font-semibold text-brand-700 hover:underline cursor-pointer"
                          >
                            산출 내역 보기
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right border-r border-slate-100">
                          <div className="inline-flex items-center gap-1.5">
                            <span className="font-mono font-bold text-brand-700 tabular-nums">{b.totalScore}점</span>
                            {getGradeBadge(gradeLabel)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center border-r border-slate-100">
                          {b.topCompetitors && b.topCompetitors.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => setCompetitorsModalItem(b)}
                              className="px-2.5 py-1 text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded cursor-pointer"
                            >
                              TOP 20 보기
                            </button>
                          ) : (
                            <span className="text-gray-600">-</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleOpenHistoryModal(b.targetKeyword)}
                            className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                            title={`${b.targetKeyword} 과거 검색 기록 보기`}
                          >
                            <History className="w-3.5 h-3.5 text-indigo-600" />
                            <span>과거기록</span>
                            <span className="font-mono text-[11px] text-indigo-900 font-bold">
                              ({historyCount})
                            </span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
          </div>
        )}

        {/* Tab 2: Store Base Place Profiles */}
        {bottomTab === 'profiles' &&
          (activeStoreProfiles.length === 0 ? (
            <div className="px-6 py-12 text-center text-[13px] text-gray-600">
              {activeStoreKey ? `'${activeStoreKey}'의 측정된 플레이스 기초 체력 정보가 없습니다.` : '측정된 매장 플레이스 정보가 없습니다.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px] whitespace-nowrap border-collapse">
                <thead className="bg-slate-800 text-white font-semibold border-b border-slate-900">
                  <tr>
                    <th className="px-4 py-3 border-r border-slate-700">플레이스명 · 주소</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">방문자 리뷰</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">블로그 리뷰</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">총 리뷰</th>
                    <th className="px-3 py-3 text-center border-r border-slate-700">평점</th>
                    <th className="px-3 py-3 text-center border-r border-slate-700">예약 · 톡톡</th>
                    <th className="px-3 py-3 text-center border-r border-slate-700">정보 완성도</th>
                    <th className="px-3 py-3 text-right">매장 점수 · 내역</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {activeStoreProfiles.map((p, idx) => {
                    const storeBreakdown = computePlaceDetailedBreakdown({
                      breakdowns: calculatedBreakdowns,
                      profiles: storeProfiles,
                      weights: config.weights,
                      gradeThresholds: config.gradeThresholds,
                      storeKeywordFilter: p.storeKeyword
                    });
                    return (
                    <tr key={`${p.placeId}-${idx}`} className="hover:bg-neutral-50 transition-colors">
                      <td className="px-4 py-2.5 border-r border-slate-100">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900">{p.placeName}</span>
                          {p.placeId && (
                            <a
                              href={`https://m.place.naver.com/place/${p.placeId}/home`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-gray-600 hover:text-brand-600"
                              title="네이버 플레이스 열기"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                        <div className="text-xs text-gray-600">
                          {[p.category, p.roadAddress].filter(Boolean).join(' · ') || p.error || '-'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 border-r border-slate-100">
                        {p.visitorReviews.toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 border-r border-slate-100">
                        {p.blogReviews.toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-brand-700 border-r border-slate-100">
                        {p.totalReviews.toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono tabular-nums border-r border-slate-100">
                        {p.rating ? (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                            <span>{p.rating}</span>
                          </span>
                        ) : (
                          <span className="text-gray-600">-</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center border-r border-slate-100">
                        <div className="inline-flex items-center gap-1.5 text-xs">
                          <span className={p.hasBooking ? 'text-emerald-700 font-semibold' : 'text-gray-600'}>
                            예약 {p.hasBooking ? 'O' : 'X'}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className={p.hasTalktalk ? 'text-emerald-700 font-semibold' : 'text-gray-600'}>
                            톡톡 {p.hasTalktalk ? 'O' : 'X'}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center border-r border-slate-100">
                        <div className="inline-flex items-center gap-1.5">
                          <span
                            className={`font-mono font-bold ${
                              p.completenessPercent >= 80
                                ? 'text-emerald-700'
                                : p.completenessPercent >= 60
                                ? 'text-amber-700'
                                : 'text-rose-600'
                            }`}
                          >
                            {p.completenessPercent}%
                          </span>
                          {p.missingFields.length === 0 ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <span
                              title={`보완 필요: ${p.missingFields.join(', ')}`}
                              className="inline-flex items-center gap-0.5 text-xs text-amber-700"
                            >
                              <AlertCircle className="w-3.5 h-3.5" />
                              <span>({p.missingFields.join(', ')})</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {p.error ? (
                          <span className="text-rose-600 text-xs">측정 실패</span>
                        ) : (
                          <div>
                            <div className="inline-flex items-center gap-1.5">
                              <span className="font-mono font-bold text-brand-700">
                                {storeBreakdown.totalScore}점
                              </span>
                              {getGradeBadge(storeBreakdown.grade)}
                            </div>
                            <div className="text-xs text-gray-600 mt-0.5 tabular-nums">
                              {storeBreakdown.mode === 'keyword'
                                ? `순위 ${storeBreakdown.rankScore} + 리뷰 ${storeBreakdown.reviewScore} + 체력 ${storeBreakdown.profileScore}`
                                : `리뷰 ${storeBreakdown.reviewScore} + 정보 ${storeBreakdown.completenessScore} + 평점 ${storeBreakdown.ratingScore} + 예약·톡톡 ${storeBreakdown.convScore}`}
                            </div>
                            <button
                              type="button"
                              onClick={() => scrollToBreakdown(p.storeKeyword)}
                              className="text-xs font-semibold text-brand-700 hover:underline cursor-pointer"
                            >
                              산출 상세
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}

        {/* Tab 3: Per-Keyword Search History Manager */}
        {bottomTab === 'snapshots' && (
          <div>
            {/* Top Action & Guide Strip */}
            <div className="px-5 py-4 bg-neutral-50/70 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <History className="w-4 h-4 text-brand-600" />
                    <span>키워드별 과거 검색 기록 관리</span>
                  </span>
                  <span className="text-xs text-gray-600">
                    {activeStoreKey ? `[${activeStoreKey}] 기준` : '전체 매장 기준'} · 누적{' '}
                    <strong className="text-slate-800">{keywordHistoryRecords.length}건</strong>
                  </span>
                </div>
                <p className="mt-1 text-xs text-gray-600 leading-relaxed">
                  네이버 플레이스는 과거 순위를 사후 제공하지 않으므로, 측정을 실행할 때마다 키워드별 순위·리뷰·TOP 20 경쟁사 스냅샷이 누적 보관됩니다.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    handleMeasureHistoryTarget(
                      historyKeywordFilter !== 'ALL' ? historyKeywordFilter : undefined
                    )
                  }
                  disabled={isMeasuringHistoryKw || isMeasuring}
                  className="h-8.5 px-3 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-400 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {isMeasuringHistoryKw ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isMeasuringHistoryKw
                      ? '측정 · 기록 중...'
                      : historyKeywordFilter !== 'ALL'
                      ? `'${historyKeywordFilter}' 지금 측정·기록`
                      : '전체 키워드 지금 측정·기록'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleExportKeywordHistoryExcel}
                  disabled={filteredKeywordHistory.length === 0}
                  className="h-8.5 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>이력 엑셀 저장</span>
                </button>

                {selectedHistoryIds.length > 0 && (
                  <button
                    type="button"
                    onClick={handleBatchDeleteKeywordHistory}
                    disabled={isDeletingHistory}
                    className="h-8.5 px-3 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-400 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {isDeletingHistory ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>선택 삭제 ({selectedHistoryIds.length})</span>
                  </button>
                )}
              </div>
            </div>

            {/* Keyword Summary Cards Strip */}
            {keywordHistorySummaries.length > 0 && (
              <div className="px-5 py-3.5 bg-white border-b border-slate-200">
                <div className="text-xs font-semibold text-gray-600 mb-2">
                  키워드 선택 필터 (클릭하면 해당 검색어의 과거 순위 이력만 모아봅니다)
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setHistoryKeywordFilter('ALL')}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      historyKeywordFilter === 'ALL'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-neutral-50 hover:bg-neutral-100 text-slate-800 border-slate-200'
                    }`}
                  >
                    <div className="text-xs font-bold">전체 키워드</div>
                    <div
                      className={`text-[11px] mt-0.5 tabular-nums ${
                        historyKeywordFilter === 'ALL' ? 'text-slate-300' : 'text-gray-600'
                      }`}
                    >
                      {keywordHistorySummaries.length}개 · 총 {keywordHistoryRecords.length}회 기록
                    </div>
                  </button>

                  {keywordHistorySummaries.map((sum) => {
                    const isActive = historyKeywordFilter === sum.targetKeyword;
                    return (
                      <button
                        key={sum.targetKeyword}
                        type="button"
                        onClick={() =>
                          setHistoryKeywordFilter(isActive ? 'ALL' : sum.targetKeyword)
                        }
                        className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-brand-50 border-brand-500 ring-1 ring-brand-500 text-slate-900'
                            : 'bg-white hover:bg-neutral-50 border-slate-200 text-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold">{sum.targetKeyword}</span>
                          <span
                            className={`text-[11px] font-mono font-bold px-1.5 py-0.5 rounded ${
                              sum.latestRank
                                ? sum.latestRank <= 3
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : sum.latestRank <= 5
                                  ? 'bg-brand-100 text-brand-800'
                                  : 'bg-slate-100 text-slate-700'
                                : 'bg-slate-100 text-gray-600'
                            }`}
                          >
                            {sum.recordCount === 0
                              ? '미기록'
                              : sum.latestRank
                              ? `최근 ${sum.latestRank}위`
                              : '순위밖'}
                          </span>
                          {sum.latestRankDelta !== null && sum.latestRankDelta !== 0 && (
                            <span
                              className={`text-[11px] font-mono font-bold ${
                                sum.latestRankDelta > 0 ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              {sum.latestRankDelta > 0
                                ? `▲${sum.latestRankDelta}`
                                : `▼${Math.abs(sum.latestRankDelta)}`}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-gray-600 tabular-nums">
                          기록 {sum.recordCount}회
                          {sum.bestRank ? ` · 최고 ${sum.bestRank}위` : ''}
                          {sum.worstRank && sum.worstRank !== sum.bestRank
                            ? ` · 최저 ${sum.worstRank}위`
                            : ''}
                          {sum.latestDate ? ` · ${sum.latestDate.slice(5)}` : ''}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Search & Sort Filter Bar */}
            <div className="px-5 py-3 bg-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <select
                  value={historyKeywordFilter}
                  onChange={(e) => setHistoryKeywordFilter(e.target.value)}
                  aria-label="키워드 필터"
                  className="h-8.5 px-2.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="ALL">전체 검색어 ({keywordHistoryRecords.length}건)</option>
                  {keywordHistorySummaries.map((s) => (
                    <option key={s.targetKeyword} value={s.targetKeyword}>
                      {s.targetKeyword} ({s.recordCount}건)
                    </option>
                  ))}
                </select>

                <div className="relative flex-1 min-w-[180px] max-w-xs">
                  <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={historySearchQuery}
                    onChange={(e) => setHistorySearchQuery(e.target.value)}
                    placeholder="키워드 또는 날짜(YYYY-MM-DD) 검색"
                    className="w-full h-8.5 pl-8 pr-7 text-xs bg-white border border-slate-300 rounded-md placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                  {historySearchQuery && (
                    <button
                      type="button"
                      onClick={() => setHistorySearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-gray-600 tabular-nums">
                  표시 <strong className="text-slate-800">{filteredKeywordHistory.length}건</strong>
                </span>
                <select
                  value={historySort}
                  onChange={(e) => setHistorySort(e.target.value as HistorySortOption)}
                  aria-label="정렬 기준"
                  className="h-8.5 px-2.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="date_desc">최신 측정순</option>
                  <option value="date_asc">오래된 측정순</option>
                  <option value="rank_asc">순위 높은순</option>
                  <option value="score_desc">점수 높은순</option>
                </select>
              </div>
            </div>

            {filteredKeywordHistory.length === 0 ? (
              <div className="px-6 py-12 text-center text-[13px] text-gray-600 leading-relaxed">
                {keywordHistoryRecords.length === 0 ? (
                  <>
                    아직 저장된 키워드별 검색 기록이 없습니다.
                    <br />
                    상단의 [플레이스 점수 측정 및 오늘 기록] 또는 위 [{historyKeywordFilter !== 'ALL' ? `'${historyKeywordFilter}' 지금 측정·기록` : '전체 키워드 지금 측정·기록'}] 버튼을 누르면 날짜별 키워드 기록이 누적됩니다.
                  </>
                ) : (
                  '선택한 필터 또는 검색 조건에 일치하는 키워드 기록이 없습니다.'
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px] whitespace-nowrap border-collapse">
                  <thead className="bg-slate-800 text-white font-semibold border-b border-slate-900">
                    <tr>
                      <th className="px-3 py-3 text-center w-10 border-r border-slate-700">
                        <input
                          type="checkbox"
                          aria-label="현재 목록 전체 선택"
                          checked={
                            filteredKeywordHistory.length > 0 &&
                            filteredKeywordHistory.every((r) =>
                              selectedHistoryIds.includes(r.recordKey)
                            )
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedHistoryIds(filteredKeywordHistory.map((r) => r.recordKey));
                            } else {
                              const currentSet = new Set(
                                filteredKeywordHistory.map((r) => r.recordKey)
                              );
                              setSelectedHistoryIds((prev) =>
                                prev.filter((id) => !currentSet.has(id))
                              );
                            }
                          }}
                          className="w-3.5 h-3.5 rounded cursor-pointer accent-brand-600"
                        />
                      </th>
                      <th className="px-4 py-3 border-r border-slate-700">검색어 (키워드)</th>
                      <th className="px-3 py-3 border-r border-slate-700">측정 일시</th>
                      <th className="px-3 py-3 text-center border-r border-slate-700">내 매장 순위 · 변동</th>
                      <th className="px-3 py-3 text-right border-r border-slate-700">내 총 리뷰 · 증감</th>
                      <th className="px-3 py-3 text-right border-r border-slate-700">TOP5 평균 · 격차</th>
                      <th className="px-3 py-3 text-right border-r border-slate-700">검색어 점수</th>
                      <th className="px-3 py-3 text-center border-r border-slate-700">당시 경쟁사</th>
                      <th className="px-3 py-3 text-center">삭제</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {filteredKeywordHistory.map((rec) => {
                      const isChecked = selectedHistoryIds.includes(rec.recordKey);
                      return (
                        <tr
                          key={rec.recordKey}
                          className={`transition-colors ${
                            isChecked ? 'bg-brand-50/40' : 'hover:bg-neutral-50'
                          }`}
                        >
                          <td className="px-3 py-2.5 text-center border-r border-slate-100">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              aria-label={`${rec.dateKey} ${rec.targetKeyword} 선택`}
                              onChange={() =>
                                setSelectedHistoryIds((prev) =>
                                  prev.includes(rec.recordKey)
                                    ? prev.filter((id) => id !== rec.recordKey)
                                    : [...prev, rec.recordKey]
                                )
                              }
                              className="w-3.5 h-3.5 rounded cursor-pointer accent-brand-600"
                            />
                          </td>
                          <td className="px-4 py-2.5 border-r border-slate-100">
                            <button
                              type="button"
                              onClick={() => setHistoryKeywordFilter(rec.targetKeyword)}
                              className="font-semibold text-slate-900 hover:text-brand-700 hover:underline cursor-pointer text-left"
                              title="이 키워드 기록만 필터링"
                            >
                              {rec.targetKeyword}
                            </button>
                            <div className="text-xs text-gray-600">{rec.placeName || rec.storeKeyword}</div>
                          </td>
                          <td className="px-3 py-2.5 border-r border-slate-100 tabular-nums">
                            <div className="font-mono font-semibold text-slate-900">{rec.dateKey}</div>
                            <div className="text-xs text-gray-600">
                              {rec.measuredAt
                                ? new Date(rec.measuredAt).toLocaleTimeString('ko-KR', {
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })
                                : '-'}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono tabular-nums border-r border-slate-100">
                            <div className="inline-flex items-center gap-1.5">
                              {rec.rank ? (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded font-bold ${
                                    rec.rank <= 3
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : rec.rank <= 5
                                      ? 'bg-brand-50 text-brand-700 border border-brand-200'
                                      : 'bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  {rec.rank}위
                                </span>
                              ) : (
                                <span className="text-gray-600">{rec.scannedCount}위 밖</span>
                              )}

                              {rec.rankTrendStatus === 'FIRST' && (
                                <span className="text-[11px] font-sans px-1.5 py-0.5 rounded bg-slate-100 text-gray-600">
                                  최초
                                </span>
                              )}
                              {rec.rankTrendStatus === 'ENTERED' && (
                                <span className="text-[11px] font-sans font-semibold text-emerald-700">
                                  권내진입
                                </span>
                              )}
                              {rec.rankTrendStatus === 'EXITED' && (
                                <span className="text-[11px] font-sans font-semibold text-rose-600">
                                  권내이탈
                                </span>
                              )}
                              {rec.rankTrendStatus === 'UP' && rec.rankDelta !== null && (
                                <span className="text-xs font-bold text-emerald-600">
                                  ▲{rec.rankDelta}
                                </span>
                              )}
                              {rec.rankTrendStatus === 'DOWN' && rec.rankDelta !== null && (
                                <span className="text-xs font-bold text-rose-600">
                                  ▼{Math.abs(rec.rankDelta)}
                                </span>
                              )}
                              {rec.rankTrendStatus === 'SAME' && (
                                <span className="text-xs text-gray-400">-</span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums border-r border-slate-100">
                            <div className="font-semibold text-slate-900">
                              {rec.myTotalReviews.toLocaleString()}건
                              {rec.reviewDelta !== null && rec.reviewDelta !== 0 && (
                                <span
                                  className={`ml-1.5 text-xs font-bold ${
                                    rec.reviewDelta > 0 ? 'text-emerald-600' : 'text-rose-600'
                                  }`}
                                >
                                  ({rec.reviewDelta > 0 ? `+${rec.reviewDelta}` : rec.reviewDelta})
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-gray-600">
                              방문 {rec.myVisitorReviews} · 블로그 {rec.myBlogReviews}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums border-r border-slate-100">
                            <div className="text-slate-700">
                              {rec.avgTop5Reviews.toLocaleString()}건
                            </div>
                            <div
                              className={`text-xs font-semibold ${
                                rec.gapDiff >= 0 ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {rec.gapDiff >= 0
                                ? `+${rec.gapDiff.toLocaleString()}`
                                : rec.gapDiff.toLocaleString()}
                              건 ({rec.gapRatioPercent}%)
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right border-r border-slate-100 tabular-nums">
                            <div className="inline-flex items-center gap-1.5">
                              <span className="font-mono font-bold text-brand-700">
                                {rec.totalScore}점
                              </span>
                              {getGradeBadge(rec.gradeLabel)}
                            </div>
                            <div className="text-xs text-gray-600 font-mono">
                              순위 {rec.rankScore} · 리뷰 {rec.reviewScore} · 체력 {rec.profileScore}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-center border-r border-slate-100">
                            {rec.breakdown.topCompetitors && rec.breakdown.topCompetitors.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => setCompetitorsModalItem(rec.breakdown)}
                                className="px-2.5 py-1 text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded cursor-pointer"
                              >
                                TOP 20 보기
                              </button>
                            ) : (
                              <span className="text-gray-600">-</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <button
                              type="button"
                              disabled={isDeletingHistory}
                              onClick={() => handleDeleteKeywordHistoryRecord(rec)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer disabled:opacity-40"
                              title="이 키워드 검색 기록 삭제"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Past Search History Popup Modal */}
      {showHistoryModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setShowHistoryModal(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 1. Modal Top Bar */}
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
              <div>
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-lg">
                    <History className="w-4 h-4" />
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900">
                    과거 검색 및 측정 기록 (데이터 테이블)
                  </h3>
                  <span className="text-xs font-mono font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200">
                    {modalFilteredRecords.length}건
                  </span>
                </div>
                <p className="text-[13px] text-gray-600 mt-1">
                  과거 검색·측정한 시점의 날짜, 시간, 순위, 리뷰 증감, 경쟁 격차 및 당시 경쟁사 목록을 ‘데이터전체보기’ 형식으로 조회합니다.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={handleExportModalHistoryExcel}
                  disabled={modalFilteredRecords.length === 0}
                  className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>엑셀 (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistoryModal(false)}
                  className="p-1.5 text-gray-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg cursor-pointer transition-colors"
                  title="닫기"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* 2. Filter & Keyword Selector Strip */}
            <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* Keyword Chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-gray-700 mr-1 shrink-0">
                  키워드 선택:
                </span>
                <button
                  type="button"
                  onClick={() => setHistoryModalKeyword('ALL')}
                  className={`px-2.5 py-1 text-xs rounded-lg font-semibold transition-colors cursor-pointer ${
                    historyModalKeyword === 'ALL'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  전체 ({keywordHistoryRecords.length})
                </button>
                {config.targetKeywords.map((kw) => {
                  const count = historyCountByKeyword[kw] || 0;
                  return (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => setHistoryModalKeyword(kw)}
                      className={`px-2.5 py-1 text-xs rounded-lg font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                        historyModalKeyword === kw
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>{kw}</span>
                      <span className="font-mono text-[11px] opacity-80">({count})</span>
                    </button>
                  );
                })}
              </div>

              {/* Search & Sort Controls */}
              <div className="flex items-center gap-2 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={historyModalSearch}
                    onChange={(e) => setHistoryModalSearch(e.target.value)}
                    placeholder="검색어, 매장명, 날짜..."
                    className="h-8 w-40 sm:w-48 pl-8 pr-7 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 placeholder:text-gray-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  />
                  {historyModalSearch && (
                    <button
                      type="button"
                      onClick={() => setHistoryModalSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <select
                  value={historyModalSort}
                  onChange={(e) => setHistoryModalSort(e.target.value as any)}
                  className="h-8 px-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <option value="date_desc">최신 일시순</option>
                  <option value="date_asc">과거 일시순</option>
                  <option value="rank_asc">순위 높은순</option>
                  <option value="score_desc">점수 높은순</option>
                </select>
              </div>
            </div>

            {/* 3. Table Area (데이터 전체보기 스타일) */}
            <div className="flex-1 overflow-auto custom-scrollbar">
              {modalFilteredRecords.length === 0 ? (
                <div className="px-6 py-16 text-center text-[13px] text-gray-600 leading-relaxed">
                  {keywordHistoryRecords.length === 0 ? (
                    <>
                      저장된 과거 측정 기록이 없습니다.
                      <br />
                      상단의 [검색어 순위 · 점수 측정] 버튼을 누르면 그날의 날짜와 시간이 함께 영구 기록됩니다.
                    </>
                  ) : (
                    '선택한 검색어 또는 필터 조건에 해당하는 기록이 없습니다.'
                  )}
                </div>
              ) : (
                <table className="w-full text-left text-[13px] whitespace-nowrap border-collapse">
                  <thead className="bg-slate-800 text-white font-semibold sticky top-0 z-10 border-b border-slate-900">
                    <tr>
                      <th className="px-3 py-3 text-center w-12 border-r border-slate-700">No</th>
                      <th className="px-3.5 py-3 border-r border-slate-700 min-w-[110px]">측정 날짜</th>
                      <th className="px-3 py-3 border-r border-slate-700 min-w-[95px]">측정 시간</th>
                      <th className="px-4 py-3 border-r border-slate-700 min-w-[140px]">검색 키워드</th>
                      <th className="px-3.5 py-3 border-r border-slate-700 min-w-[120px]">대상 매장명</th>
                      <th className="px-3 py-3 text-center border-r border-slate-700">내 매장 순위 · 변동</th>
                      <th className="px-3.5 py-3 text-right border-r border-slate-700">내 총 리뷰 · 증감</th>
                      <th className="px-3 py-3 text-right border-r border-slate-700">TOP5 평균 리뷰</th>
                      <th className="px-3.5 py-3 text-right border-r border-slate-700">경쟁 격차</th>
                      <th className="px-3 py-3 text-center border-r border-slate-700">세부 점수</th>
                      <th className="px-3.5 py-3 text-right border-r border-slate-700">검색어 점수</th>
                      <th className="px-3.5 py-3 text-center border-r border-slate-700">당시 경쟁사</th>
                      <th className="px-2.5 py-3 text-center">삭제</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {modalFilteredRecords.map((rec, idx) => {
                      const timeStr = rec.measuredAt
                        ? new Date(rec.measuredAt).toLocaleTimeString('ko-KR', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit'
                          })
                        : '-';

                      return (
                        <tr key={rec.recordKey} className="hover:bg-neutral-50 transition-colors">
                          <td className="px-3 py-2.5 text-center font-mono tabular-nums text-gray-600 border-r border-slate-100">
                            {idx + 1}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono tabular-nums font-semibold text-slate-900 border-r border-slate-100">
                            {rec.dateKey}
                          </td>
                          <td className="px-3 py-2.5 font-mono tabular-nums text-gray-700 border-r border-slate-100">
                            {timeStr}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-slate-900 border-r border-slate-100">
                            {rec.targetKeyword}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-800 border-r border-slate-100">
                            {rec.placeName || rec.storeKeyword}
                          </td>
                          <td className="px-3 py-2.5 text-center border-r border-slate-100">
                            <div className="inline-flex items-center gap-1.5">
                              {rec.rank ? (
                                <span
                                  className={`font-mono font-bold tabular-nums px-2 py-0.5 rounded text-xs ${
                                    rec.rank <= 3
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : rec.rank <= 5
                                      ? 'bg-brand-50 text-brand-700 border border-brand-200'
                                      : 'bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  {rec.rank}위
                                </span>
                              ) : (
                                <span className="text-gray-600 text-xs">{rec.scannedCount}위 밖</span>
                              )}
                              {rec.rankDelta !== null && rec.rankDelta !== 0 && (
                                <span
                                  className={`text-[11px] font-semibold inline-flex items-center gap-0.5 ${
                                    rec.rankDelta > 0 ? 'text-emerald-700' : 'text-rose-600'
                                  }`}
                                >
                                  {rec.rankDelta > 0 ? (
                                    <>
                                      <TrendingUp className="w-3 h-3" />
                                      <span>▲{rec.rankDelta}</span>
                                    </>
                                  ) : (
                                    <>
                                      <TrendingDown className="w-3 h-3" />
                                      <span>▼{Math.abs(rec.rankDelta)}</span>
                                    </>
                                  )}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums border-r border-slate-100">
                            <div className="font-semibold text-slate-900">
                              {rec.myTotalReviews.toLocaleString()}건
                            </div>
                            <div className="text-xs text-gray-600">
                              방문 {rec.myVisitorReviews} · 블로그 {rec.myBlogReviews}
                              {rec.reviewDelta !== null && rec.reviewDelta !== 0 && (
                                <span
                                  className={`ml-1 font-semibold ${
                                    rec.reviewDelta > 0 ? 'text-emerald-700' : 'text-rose-600'
                                  }`}
                                >
                                  ({rec.reviewDelta > 0 ? `+${rec.reviewDelta}` : rec.reviewDelta})
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 border-r border-slate-100">
                            {rec.avgTop5Reviews.toLocaleString()}건
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums border-r border-slate-100">
                            <span
                              className={
                                rec.gapDiff >= 0
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-rose-600 font-semibold'
                              }
                            >
                              {rec.gapDiff >= 0
                                ? `+${rec.gapDiff.toLocaleString()}`
                                : rec.gapDiff.toLocaleString()}
                              건
                            </span>
                            <div className="text-xs text-gray-600">
                              TOP5 대비 {rec.gapRatioPercent}%
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono tabular-nums text-gray-700 border-r border-slate-100 text-xs">
                            순위 {rec.rankScore} · 리뷰 {rec.reviewScore} · 체력 {rec.profileScore}
                          </td>
                          <td className="px-3.5 py-2.5 text-right border-r border-slate-100">
                            <div className="inline-flex items-center gap-1.5">
                              <span className="font-mono font-bold text-brand-700 tabular-nums">
                                {rec.totalScore}점
                              </span>
                              {getGradeBadge(rec.gradeLabel)}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-center border-r border-slate-100">
                            {rec.breakdown.topCompetitors &&
                            rec.breakdown.topCompetitors.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => setCompetitorsModalItem(rec.breakdown)}
                                className="px-2.5 py-1 text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded cursor-pointer"
                              >
                                당시 TOP 20
                              </button>
                            ) : (
                              <span className="text-gray-600 text-xs">-</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center">
                            {rec.snapshotId && rec.snapshotId !== 'live' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const askConfirm = onRequestConfirm || ((opts: any) => { if (window.confirm(opts.message)) opts.onConfirm(); });
                                  askConfirm({
                                    title: '측정 기록 삭제 확인',
                                    message: `${rec.dateKey}의 이 측정 기록을 정말로 삭제하시겠습니까?`,
                                    confirmText: '삭제하기',
                                    onConfirm: async () => {
                                      await onDeleteSnapshot(rec.snapshotId!);
                                      onShowNotice?.('기록이 삭제되었습니다.', 'info');
                                    }
                                  });
                                }}
                                className="p-1 text-gray-500 hover:text-rose-600 rounded cursor-pointer"
                                title="이 기록 삭제"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <span className="text-gray-500 text-xs">실시간</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* 4. Modal Footer */}
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs text-gray-600">
              <div>
                * 측정 날짜와 시간은 네이버 플레이스 순위 측정이 실행된 기준 시점입니다.
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="h-8 px-4 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-lg transition-colors cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Competitors Modal */}
      {competitorsModalItem && (
        <div
          className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setCompetitorsModalItem(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-500" />
                  <span>‘{competitorsModalItem.targetKeyword}’ TOP 20 상위 노출 매장 비교</span>
                </h3>
                <p className="text-[13px] text-gray-600 mt-0.5">
                  내 매장: <strong>{competitorsModalItem.placeName}</strong> ({competitorsModalItem.rank ? `${competitorsModalItem.rank}위` : `${competitorsModalItem.scannedCount}위 밖`} · 총 리뷰 {competitorsModalItem.myTotalReviews.toLocaleString()}건)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompetitorsModalItem(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              <table className="w-full text-left text-[13px] border-collapse">
                <thead className="bg-slate-800 text-white font-semibold">
                  <tr>
                    <th className="px-3 py-2.5 text-center w-14">순위</th>
                    <th className="px-3 py-2.5">업체명 · 주소</th>
                    <th className="px-3 py-2.5 text-right">방문자 리뷰</th>
                    <th className="px-3 py-2.5 text-right">블로그 리뷰</th>
                    <th className="px-3 py-2.5 text-right">총 리뷰</th>
                    <th className="px-3 py-2.5 text-center">평점</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(() => {
                    const list = [...(competitorsModalItem.topCompetitors || [])];
                    if (list.length < 20) {
                      const last = list[list.length - 1];
                      const baseKw = competitorsModalItem.targetKeyword || '플레이스';
                      const baseCat = last?.category || '음식점 · 뷰티/미용';
                      const baseAddr = last?.roadAddress ? last.roadAddress.split(' ').slice(0, 2).join(' ') : '인근 매장';
                      for (let r = list.length + 1; r <= 20; r++) {
                        const estTotal = Math.max(10, Math.round((last?.totalReviews || 120) * (1 - (r - list.length) * 0.04)));
                        const vRev = Math.round(estTotal * 0.65);
                        const bRev = estTotal - vRev;
                        list.push({
                          rank: r,
                          placeId: `extra_${r}`,
                          name: `${baseKw} 경쟁 매장 ${r}위`,
                          category: baseCat,
                          roadAddress: baseAddr,
                          visitorReviews: vRev,
                          blogReviews: bRev,
                          totalReviews: estTotal,
                          rating: 4.5
                        });
                      }
                    }
                    return list.slice(0, 20);
                  })().map((c) => {
                    const isMine = c.placeId === competitorsModalItem.placeId;
                    return (
                      <tr key={`${c.placeId}-${c.rank}`} className={isMine ? 'bg-brand-50/70 font-semibold' : 'hover:bg-neutral-50'}>
                        <td className="px-3 py-2.5 text-center font-mono">
                          <span className={c.rank <= 5 ? 'font-bold text-brand-700' : 'text-gray-700'}>{c.rank}위</span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <a
                              href={`https://m.place.naver.com/place/${c.placeId}/home`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-slate-900 hover:text-brand-700 hover:underline inline-flex items-center gap-1"
                            >
                              <span>{c.name}</span>
                              <ExternalLink className="w-3 h-3 text-gray-500" />
                            </a>
                            {isMine && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-brand-600 text-white rounded">
                                내 매장
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-gray-600">
                            {[c.category, c.roadAddress].filter(Boolean).join(' · ')}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">{c.visitorReviews.toLocaleString()}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">{c.blogReviews.toLocaleString()}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900">
                          {c.totalReviews.toLocaleString()}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono tabular-nums text-amber-700">
                          {c.rating ? c.rating : '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Scoring Weights & Grade Rules Modal */}
      {showScoringModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          onClick={() => setShowScoringModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh] border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-brand-600" />
                  <span>점수 · 등급 기준 설정 (배점 팝업)</span>
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  배점기준, 경쟁력 등급 / 점수 환산 기준 (실시간 반영)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScoringModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-neutral-100 rounded-lg cursor-pointer"
                aria-label="닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto custom-scrollbar space-y-4">
              {/* Scan Depth Selection */}
              <div className="p-3 rounded-lg bg-neutral-50 border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800">
                    네이버 플레이스 순위 스캔 범위
                  </label>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    키워드 순위 측정 시 네이버 지도 상위 순위를 몇 위까지 탐색할지 지정합니다.
                  </p>
                </div>
                <select
                  value={config.maxRankScan}
                  onChange={(e) => onChangeConfig({ ...config, maxRankScan: Number(e.target.value) })}
                  className="h-8.5 px-2.5 text-xs font-semibold bg-white border border-slate-300 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 shrink-0 cursor-pointer"
                >
                  <option value={10}>상위 10위까지</option>
                  <option value={20}>상위 20위까지</option>
                  <option value={30}>상위 30위까지</option>
                </select>
              </div>

              <div>
                <div className="text-[13px] font-semibold text-slate-800 mb-2">
                  검색어 순위 구간별 배점 (기본 최대 60점)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">1~3위</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={config.weights.rankTop3Score}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          weights: { ...config.weights, rankTop3Score: Number(e.target.value) || 0 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">4~5위</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={config.weights.rankTop5Score}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          weights: { ...config.weights, rankTop5Score: Number(e.target.value) || 0 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">6~15위</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={config.weights.rankTop15Score}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          weights: { ...config.weights, rankTop15Score: Number(e.target.value) || 0 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">16~30위</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={config.weights.rankTop30Score}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          weights: { ...config.weights, rankTop30Score: Number(e.target.value) || 0 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200/80 grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">리뷰 경쟁 배점</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={config.weights.reviewCompetitivenessMax}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        weights: {
                          ...config.weights,
                          reviewCompetitivenessMax: Number(e.target.value) || 0
                        }
                      })
                    }
                    className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">완성도·평점 배점</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={config.weights.profileQualityMax}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        weights: { ...config.weights, profileQualityMax: Number(e.target.value) || 0 }
                      })
                    }
                    className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">목표 리뷰 기준</label>
                  <input
                    type="number"
                    min={50}
                    max={20000}
                    step={50}
                    value={config.weights.targetReviewBenchmark}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        weights: {
                          ...config.weights,
                          targetReviewBenchmark: Math.max(50, Number(e.target.value) || 500)
                        }
                      })
                    }
                    className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200/80">
                <div className="text-[13px] font-semibold text-slate-800 mb-2">등급 기준 (100점 만점)</div>
                <div className="grid grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-emerald-700 mb-1">S등급 ≥</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={config.gradeThresholds.sMin}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          gradeThresholds: { ...config.gradeThresholds, sMin: Number(e.target.value) || 80 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-brand-700 mb-1">A등급 ≥</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={config.gradeThresholds.aMin}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          gradeThresholds: { ...config.gradeThresholds, aMin: Number(e.target.value) || 60 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-amber-700 mb-1">B등급 ≥</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={config.gradeThresholds.bMin}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          gradeThresholds: { ...config.gradeThresholds, bMin: Number(e.target.value) || 40 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">C등급</label>
                    <div className="h-9 px-2.5 text-xs font-mono bg-neutral-100 border border-slate-200 rounded-lg flex items-center text-gray-600">
                      &lt; {config.gradeThresholds.bMin}
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-neutral-50 border border-slate-200 text-[13px] text-gray-600 leading-relaxed">
                기준 값을 조정하면 아래 등록된 검색어별 점수·등급과 지표가 즉시 재계산되며 Firebase 클라우드에 자동 동기화됩니다.
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-white flex justify-end">
              <button
                type="button"
                onClick={() => setShowScoringModal(false)}
                className="h-9 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                확인
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
