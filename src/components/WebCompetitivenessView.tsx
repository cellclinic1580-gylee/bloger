import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import * as XLSX from 'xlsx';
import type { User } from 'firebase/auth';
import {
  Activity,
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
  FileText,
  Cloud,
  CloudOff
} from 'lucide-react';
import {
  CompetitivenessKeywordBreakdown,
  CompetitivenessScoreConfig,
  DailyExposurePoint,
  WebCompetitivenessSnapshot
} from '../types';
import {
  buildDailyTrendSeries,
  buildStoreKeywordDailyTrendSeries,
  buildTargetKeywordDailyTrendSeries,
  computeActivityScore,
  computeOverallPageScore,
  formatDateKst,
  recalculateBreakdownScores,
  scoreToGrade
} from '../utils/competitiveness';

const KEYWORD_CHART_COLORS = [
  '#cf390f', // brand-600 (Coral Vermilion)
  '#059669', // emerald-600
  '#d97706', // amber-600
  '#7c3aed', // violet-600
  '#e11d48', // rose-600
  '#0f766e', // teal-700
  '#b45309', // amber-700
  '#475569'  // slate-600
];

interface WebCompetitivenessViewProps {
  user: User | null;
  isAutoSyncing?: boolean;
  config: CompetitivenessScoreConfig;
  snapshots: WebCompetitivenessSnapshot[];
  storeKeywordSetting: string;
  trackedKeywords: string[];
  getGradeBadge: (grade?: string) => React.ReactNode;
  onChangeConfig: (next: CompetitivenessScoreConfig) => void;
  onSaveConfig: (config: CompetitivenessScoreConfig) => Promise<void>;
  onSaveSnapshot: (snapshot: Omit<WebCompetitivenessSnapshot, 'id' | 'userId'>) => Promise<void>;
  onDeleteSnapshot: (id: string) => Promise<void>;
  onFirebaseLogin: () => Promise<unknown>;
  onShowNotice: (title: string, message: string, type?: 'info' | 'success' | 'error') => void;
}

type ChartMetric = 'score' | 'dailyCount' | 'cumulativeCount';
type BottomTab = 'keywords' | 'daily' | 'snapshots';

export const WebCompetitivenessView: React.FC<WebCompetitivenessViewProps> = ({
  user,
  isAutoSyncing = false,
  config,
  snapshots,
  storeKeywordSetting,
  trackedKeywords,
  getGradeBadge,
  onChangeConfig,
  onSaveConfig,
  onSaveSnapshot,
  onDeleteSnapshot,
  onFirebaseLogin,
  onShowNotice
}) => {
  const [storeKwInput, setStoreKwInput] = useState('');
  const [targetKwInput, setTargetKwInput] = useState('');
  const [showScoringModal, setShowScoringModal] = useState(false);

  const [isMeasuring, setIsMeasuring] = useState(false);
  const [isSavingCfg, setIsSavingCfg] = useState(false);
  const [measureError, setMeasureError] = useState('');

  const [chartMetric, setChartMetric] = useState<ChartMetric>('score');
  const [chartMode, setChartMode] = useState<'ALL' | 'TARGETS'>('ALL');
  const [checkedStoreKeywords, setCheckedStoreKeywords] = useState<string[]>([]);
  const [showCombinedInAll, setShowCombinedInAll] = useState<boolean>(false);
  const [checkedTargetKeywords, setCheckedTargetKeywords] = useState<string[]>([]);
  const [dailyTableScope, setDailyTableScope] = useState<string>('AUTO'); // 'AUTO' | '__ALL__' | 'store:<kw>' | 'target:<kw>'
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);
  const [bottomTab, setBottomTab] = useState<BottomTab>('keywords');

  const knownStoreKwsRef = useRef<Set<string>>(new Set());
  const knownTargetKwsRef = useRef<Set<string>>(new Set());

  // Latest live run data (falls back to latest saved snapshot in Firestore)
  const [liveMeasurement, setLiveMeasurement] = useState<Omit<WebCompetitivenessSnapshot, 'id' | 'userId'> | null>(null);

  // Popups for inspecting posts
  const [keywordPostsModal, setKeywordPostsModal] = useState<CompetitivenessKeywordBreakdown | null>(null);
  const [dayPostsModal, setDayPostsModal] = useState<DailyExposurePoint | null>(null);

  const activeSourceSnapshot = useMemo(() => {
    if (liveMeasurement) return liveMeasurement;
    if (snapshots.length > 0) return snapshots[0];
    return null;
  }, [liveMeasurement, snapshots]);

  const snapshotsByDate = useMemo(() => {
    const map: Record<string, WebCompetitivenessSnapshot> = {};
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

  // Recalculate keyword breakdowns dynamically whenever weights change
  const calculatedBreakdowns = useMemo(() => {
    if (!activeSourceSnapshot?.keywordBreakdown) return [];
    return recalculateBreakdownScores(activeSourceSnapshot.keywordBreakdown, config.weights);
  }, [activeSourceSnapshot, config.weights]);

  // Merge dailyPostsRaw from saved snapshots + live measurement so date ranges stay rich
  const mergedDailyPostsRaw = useMemo(() => {
    const merged: Record<
      string,
      {
        count: number;
        byKeyword?: Record<string, number>;
        posts: Array<{ title: string; url: string; blogName: string; keyword: string }>;
      }
    > = {};
    // Apply older snapshots first, then newer, then liveMeasurement
    const chronological = [...snapshots].reverse();
    for (const snap of chronological) {
      if (snap.dailyPostsRaw) {
        Object.keys(snap.dailyPostsRaw).forEach((dKey) => {
          const entry = snap.dailyPostsRaw[dKey];
          if (entry) merged[dKey] = entry;
        });
      }
    }
    if (liveMeasurement?.dailyPostsRaw) {
      const liveRaw = liveMeasurement.dailyPostsRaw;
      Object.keys(liveRaw).forEach((dKey) => {
        const entry = liveRaw[dKey];
        if (entry) merged[dKey] = entry;
      });
    }
    return merged;
  }, [snapshots, liveMeasurement]);

  const availableTargetKeywords = useMemo(
    () => Array.from(new Set([...config.targetKeywords, ...calculatedBreakdowns.map((b) => b.keyword)])),
    [config.targetKeywords, calculatedBreakdowns]
  );

  const availableStoreKeywords = useMemo(
    () => Array.from(new Set([...config.storeKeywords, ...(activeSourceSnapshot?.storeKeywords || [])])),
    [config.storeKeywords, activeSourceSnapshot]
  );

  // Auto-check newly discovered/added store keywords while preserving manual unchecks
  useEffect(() => {
    setCheckedStoreKeywords((prev) => {
      const nextSet = new Set(prev.filter((k) => availableStoreKeywords.includes(k)));
      for (const kw of availableStoreKeywords) {
        if (!knownStoreKwsRef.current.has(kw)) {
          nextSet.add(kw);
        }
      }
      knownStoreKwsRef.current = new Set(availableStoreKeywords);
      const next = availableStoreKeywords.filter((k) => nextSet.has(k));
      if (next.length === prev.length && next.every((v, i) => v === prev[i])) return prev;
      return next;
    });
  }, [availableStoreKeywords]);

  // Auto-check newly discovered/added target keywords while preserving manual unchecks
  useEffect(() => {
    setCheckedTargetKeywords((prev) => {
      const nextSet = new Set(prev.filter((k) => availableTargetKeywords.includes(k)));
      for (const kw of availableTargetKeywords) {
        if (!knownTargetKwsRef.current.has(kw)) {
          nextSet.add(kw);
        }
      }
      knownTargetKwsRef.current = new Set(availableTargetKeywords);
      const next = availableTargetKeywords.filter((k) => nextSet.has(k));
      if (next.length === prev.length && next.every((v, i) => v === prev[i])) return prev;
      return next;
    });
  }, [availableTargetKeywords]);

  useEffect(() => {
    if (chartMode === 'TARGETS' && availableTargetKeywords.length === 0) {
      setChartMode('ALL');
    }
  }, [chartMode, availableTargetKeywords.length]);

  const hasTargetKeywords = calculatedBreakdowns.length > 0 || config.targetKeywords.length > 0;
  const fallbackPageScore = useMemo(
    () => computeOverallPageScore(calculatedBreakdowns, config.weights),
    [calculatedBreakdowns, config.weights]
  );

  // Build full combined daily series for [exposureStartDate ~ exposureEndDate]
  const dailySeries = useMemo(() => {
    if (!activeSourceSnapshot && Object.keys(mergedDailyPostsRaw).length === 0) {
      return [];
    }
    return buildDailyTrendSeries({
      startDate: config.exposureStartDate,
      endDate: config.exposureEndDate,
      scoringPeriodDays: config.scoringPeriodDays,
      weights: config.weights,
      gradeThresholds: config.gradeThresholds,
      dailyPostsRaw: mergedDailyPostsRaw,
      snapshotsByDate,
      fallbackPageScore,
      hasTargetKeywords
    });
  }, [
    activeSourceSnapshot,
    mergedDailyPostsRaw,
    config.exposureStartDate,
    config.exposureEndDate,
    config.scoringPeriodDays,
    config.weights,
    config.gradeThresholds,
    snapshotsByDate,
    fallbackPageScore,
    hasTargetKeywords
  ]);

  // Per-target-keyword daily trend series
  const targetSeriesMap = useMemo(() => {
    const map: Record<string, DailyExposurePoint[]> = {};
    if (!activeSourceSnapshot && Object.keys(mergedDailyPostsRaw).length === 0) {
      return map;
    }
    const breakdownByKw: Record<string, CompetitivenessKeywordBreakdown> = {};
    calculatedBreakdowns.forEach((b) => {
      breakdownByKw[b.keyword] = b;
    });

    availableTargetKeywords.forEach((kw) => {
      map[kw] = buildTargetKeywordDailyTrendSeries({
        targetKeyword: kw,
        startDate: config.exposureStartDate,
        endDate: config.exposureEndDate,
        scoringPeriodDays: config.scoringPeriodDays,
        weights: config.weights,
        gradeThresholds: config.gradeThresholds,
        snapshotsByDate,
        fallbackBreakdown: breakdownByKw[kw]
      });
    });
    return map;
  }, [
    activeSourceSnapshot,
    mergedDailyPostsRaw,
    availableTargetKeywords,
    calculatedBreakdowns,
    config.exposureStartDate,
    config.exposureEndDate,
    config.scoringPeriodDays,
    config.weights,
    config.gradeThresholds,
    snapshotsByDate
  ]);

  // Per-store-keyword daily trend series (each store keyword scored independently)
  const storeSeriesMap = useMemo(() => {
    const map: Record<string, DailyExposurePoint[]> = {};
    if (!activeSourceSnapshot && Object.keys(mergedDailyPostsRaw).length === 0) return map;

    availableStoreKeywords.forEach((skw) => {
      map[skw] = buildStoreKeywordDailyTrendSeries({
        storeKeyword: skw,
        startDate: config.exposureStartDate,
        endDate: config.exposureEndDate,
        scoringPeriodDays: config.scoringPeriodDays,
        weights: config.weights,
        gradeThresholds: config.gradeThresholds,
        dailyPostsRaw: mergedDailyPostsRaw,
        snapshotsByDate,
        fallbackBreakdowns: calculatedBreakdowns,
        hasTargetKeywords
      });
    });
    return map;
  }, [
    availableStoreKeywords,
    activeSourceSnapshot,
    mergedDailyPostsRaw,
    config.exposureStartDate,
    config.exposureEndDate,
    config.scoringPeriodDays,
    config.weights,
    config.gradeThresholds,
    snapshotsByDate,
    calculatedBreakdowns,
    hasTargetKeywords
  ]);

  const storeColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    availableStoreKeywords.forEach((kw, idx) => {
      map[kw] = KEYWORD_CHART_COLORS[idx % KEYWORD_CHART_COLORS.length];
    });
    return map;
  }, [availableStoreKeywords]);

  const targetColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    availableTargetKeywords.forEach((kw, idx) => {
      map[kw] = KEYWORD_CHART_COLORS[idx % KEYWORD_CHART_COLORS.length];
    });
    return map;
  }, [availableTargetKeywords]);

  const visibleSeriesList = useMemo(() => {
    const list: Array<{
      id: string;
      label: string;
      color: string;
      dashed?: boolean;
      points: DailyExposurePoint[];
    }> = [];

    if (chartMode === 'TARGETS') {
      availableTargetKeywords.forEach((kw) => {
        if (!checkedTargetKeywords.includes(kw)) return;
        const pts = targetSeriesMap[kw] || [];
        if (pts.length > 0) {
          list.push({
            id: `target:${kw}`,
            label: kw,
            color: targetColorMap[kw] || '#cf390f',
            points: pts
          });
        }
      });
      return list;
    }

    // chartMode === 'ALL' (종합: 매장연관성 키워드별 점수 그래프)
    if (availableStoreKeywords.length === 0) {
      if (dailySeries.length > 0) {
        list.push({
          id: '__ALL__',
          label: '종합 (전체)',
          color: '#cf390f',
          points: dailySeries
        });
      }
      return list;
    }

    availableStoreKeywords.forEach((skw) => {
      if (!checkedStoreKeywords.includes(skw)) return;
      const pts = storeSeriesMap[skw] || [];
      if (pts.length > 0) {
        list.push({
          id: `store:${skw}`,
          label: skw,
          color: storeColorMap[skw] || '#cf390f',
          points: pts
        });
      }
    });

    if (availableStoreKeywords.length >= 2 && showCombinedInAll && dailySeries.length > 0) {
      list.push({
        id: '__ALL__',
        label: '전체 통합',
        color: '#475569',
        dashed: true,
        points: dailySeries
      });
    }

    return list;
  }, [
    chartMode,
    availableTargetKeywords,
    checkedTargetKeywords,
    targetSeriesMap,
    targetColorMap,
    availableStoreKeywords,
    checkedStoreKeywords,
    storeSeriesMap,
    storeColorMap,
    showCombinedInAll,
    dailySeries
  ]);

  // Daily breakdown table series (auto-tracks when 1 line is visible, or lets user pick)
  const activeDailyTableInfo = useMemo(() => {
    if (dailyTableScope === '__ALL__') {
      return { id: '__ALL__', label: '전체 통합', color: '#cf390f', points: dailySeries };
    }
    if (dailyTableScope.startsWith('store:')) {
      const skw = dailyTableScope.slice(6);
      if (storeSeriesMap[skw]) {
        return { id: dailyTableScope, label: `매장: ${skw}`, color: storeColorMap[skw] || '#cf390f', points: storeSeriesMap[skw] };
      }
    }
    if (dailyTableScope.startsWith('target:')) {
      const kw = dailyTableScope.slice(7);
      if (targetSeriesMap[kw]) {
        return { id: dailyTableScope, label: `검색: ${kw}`, color: targetColorMap[kw] || '#cf390f', points: targetSeriesMap[kw] };
      }
    }
    if (visibleSeriesList.length === 1) {
      return {
        id: visibleSeriesList[0].id,
        label: visibleSeriesList[0].label,
        color: visibleSeriesList[0].color,
        points: visibleSeriesList[0].points
      };
    }
    return { id: '__ALL__', label: '전체 통합', color: '#cf390f', points: dailySeries };
  }, [dailyTableScope, visibleSeriesList, dailySeries, storeSeriesMap, storeColorMap, targetSeriesMap, targetColorMap]);

  const toggleStoreCheckbox = (skw: string) => {
    setHoveredPointIdx(null);
    setCheckedStoreKeywords((prev) =>
      prev.includes(skw) ? prev.filter((k) => k !== skw) : [...prev, skw]
    );
  };

  const toggleTargetCheckbox = (kw: string) => {
    setHoveredPointIdx(null);
    setCheckedTargetKeywords((prev) =>
      prev.includes(kw) ? prev.filter((k) => k !== kw) : [...prev, kw]
    );
  };

  // Current summary KPIs computed live from series & breakdown
  const summaryStats = useMemo(() => {
    const lastPoint = dailySeries.length > 0 ? dailySeries[dailySeries.length - 1] : null;
    const prevPoint = dailySeries.length > 1 ? dailySeries[dailySeries.length - 2] : null;

    const currentScore = lastPoint
      ? lastPoint.dailyScore
      : activeSourceSnapshot
      ? Math.min(
          100,
          fallbackPageScore +
            computeActivityScore(activeSourceSnapshot.scoringWindowExposure || 0, config.weights.dailyPostWeight, hasTargetKeywords)
        )
      : 0;
    const currentGrade = scoreToGrade(currentScore, config.gradeThresholds);
    const scoreDelta = lastPoint && prevPoint ? lastPoint.dailyScore - prevPoint.dailyScore : null;

    const periodTotalExposure = dailySeries.reduce((sum, p) => sum + p.postCount, 0);
    const windowExposure = lastPoint
      ? lastPoint.windowExposureCount
      : activeSourceSnapshot?.scoringWindowExposure || 0;
    const effectiveWindowDays =
      config.scoringPeriodDays <= 0 ? Math.max(1, dailySeries.length) : config.scoringPeriodDays;
    const dailyAvgInWindow = Math.round((windowExposure / effectiveWindowDays) * 10) / 10;

    const page1TotalCount = calculatedBreakdowns.reduce((sum, b) => sum + (b.pageCounts?.[0] || 0), 0);
    const totalTargetMatched = calculatedBreakdowns.reduce((sum, b) => sum + (b.totalMatched || 0), 0);
    const totalTargetScanned = calculatedBreakdowns.reduce((sum, b) => sum + (b.totalScanned || 0), 0);
    const bestOverallRank =
      calculatedBreakdowns.filter((b) => typeof b.bestRank === 'number').length > 0
        ? Math.min(
            ...calculatedBreakdowns
              .map((b) => b.bestRank)
              .filter((r): r is number => typeof r === 'number')
          )
        : null;

    return {
      currentScore,
      currentGrade,
      scoreDelta,
      totalAllTimeExposure: activeSourceSnapshot?.totalAllTimeExposure || 0,
      periodTotalExposure,
      windowExposure,
      dailyAvgInWindow,
      page1TotalCount,
      totalTargetMatched,
      totalTargetScanned,
      bestOverallRank,
      pageScore: lastPoint ? lastPoint.pageScore : fallbackPageScore,
      activityScore: lastPoint
        ? lastPoint.activityScore
        : computeActivityScore(windowExposure, config.weights.dailyPostWeight, hasTargetKeywords)
    };
  }, [
    dailySeries,
    activeSourceSnapshot,
    fallbackPageScore,
    config.weights.dailyPostWeight,
    config.gradeThresholds,
    config.scoringPeriodDays,
    hasTargetKeywords,
    calculatedBreakdowns
  ]);

  const handleAddStoreKeyword = () => {
    const tokens = storeKwInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;
    const merged = Array.from(new Set([...config.storeKeywords, ...tokens])).slice(0, 30);
    onChangeConfig({ ...config, storeKeywords: merged });
    setStoreKwInput('');
  };

  const handleRemoveStoreKeyword = (kw: string) => {
    onChangeConfig({
      ...config,
      storeKeywords: config.storeKeywords.filter((k) => k !== kw)
    });
  };

  const handleImportStoreKeywords = () => {
    const tokens = storeKeywordSetting
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) {
      onShowNotice('매장연관성 키워드 없음', '좌측 [매장키워드 설정]에 저장된 키워드가 없습니다.', 'info');
      return;
    }
    const merged = Array.from(new Set([...config.storeKeywords, ...tokens])).slice(0, 30);
    onChangeConfig({ ...config, storeKeywords: merged });
  };

  const isStoreSyncedWithSetting = useMemo(() => {
    const settingTokens = Array.from(
      new Set(
        (storeKeywordSetting || '')
          .split(/[\n,;]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    if (settingTokens.length !== config.storeKeywords.length) return false;
    return settingTokens.every((t, idx) => t === config.storeKeywords[idx]);
  }, [storeKeywordSetting, config.storeKeywords]);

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

  const handleImportTrackedKeywords = () => {
    if (!trackedKeywords || trackedKeywords.length === 0) {
      onShowNotice('고정 키워드 없음', '대시보드에 등록된 고정 키워드가 없습니다.', 'info');
      return;
    }
    const merged = Array.from(new Set([...config.targetKeywords, ...trackedKeywords])).slice(0, 20);
    onChangeConfig({ ...config, targetKeywords: merged });
  };


  const commitPendingInputs = (): CompetitivenessScoreConfig => {
    let nextCfg = { ...config };
    let changed = false;

    const storeTokens = storeKwInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (storeTokens.length > 0) {
      nextCfg = {
        ...nextCfg,
        storeKeywords: Array.from(new Set([...nextCfg.storeKeywords, ...storeTokens])).slice(0, 30)
      };
      setStoreKwInput('');
      changed = true;
    }

    const targetTokens = targetKwInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (targetTokens.length > 0) {
      nextCfg = {
        ...nextCfg,
        targetKeywords: Array.from(new Set([...nextCfg.targetKeywords, ...targetTokens])).slice(0, 20)
      };
      setTargetKwInput('');
      changed = true;
    }

    if (changed) {
      onChangeConfig(nextCfg);
    }
    return nextCfg;
  };

  const handleSaveConfigClick = async () => {
    if (!user) {
      const loginRes = await onFirebaseLogin();
      if (!loginRes) return;
    }
    const effectiveConfig = commitPendingInputs();
    setIsSavingCfg(true);
    try {
      await onSaveConfig({ ...effectiveConfig, updatedAt: new Date().toISOString() });
      onShowNotice(
        'Firebase 설정 저장 완료',
        '블로그 지수순위 설정과 매장키워드 설정이 Firebase Firestore에 함께 저장·연동되었습니다.',
        'success'
      );
    } catch (err: any) {
      onShowNotice('저장 실패', err?.message || '설정 저장 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsSavingCfg(false);
    }
  };

  const handleMeasureCompetitiveness = async () => {
    const effectiveConfig = commitPendingInputs();
    if (effectiveConfig.storeKeywords.length === 0) {
      onShowNotice('키워드 필요', '매장연관성 키워드를 최소 1개 이상 입력해주세요.', 'info');
      return;
    }
    if (
      !effectiveConfig.exposureStartDate ||
      !effectiveConfig.exposureEndDate ||
      effectiveConfig.exposureStartDate > effectiveConfig.exposureEndDate
    ) {
      onShowNotice('기간 오류', '총노출 기간의 시작일이 종료일보다 빠르거나 같아야 합니다.', 'info');
      return;
    }
    if (!user) {
      const loginRes = await onFirebaseLogin();
      if (!loginRes) return;
    }

    setIsMeasuring(true);
    setMeasureError('');
    try {
      const res = await axios.post('/api/web-competitiveness', {
        storeKeywords: effectiveConfig.storeKeywords,
        targetKeywords: effectiveConfig.targetKeywords,
        exposureStartDate: effectiveConfig.exposureStartDate,
        exposureEndDate: effectiveConfig.exposureEndDate,
        scoringPeriodDays: effectiveConfig.scoringPeriodDays,
        pageSize: effectiveConfig.pageSize,
        maxPages: effectiveConfig.maxPages
      });

      const data = res.data;
      const rawBreakdowns: CompetitivenessKeywordBreakdown[] = Array.isArray(data.keywordBreakdown)
        ? recalculateBreakdownScores(data.keywordBreakdown, config.weights)
        : [];
      const dailyRaw = data.dailyPostsRaw || {};

      const series = buildDailyTrendSeries({
        startDate: data.exposureStartDate,
        endDate: data.exposureEndDate,
        scoringPeriodDays: config.scoringPeriodDays,
        weights: config.weights,
        gradeThresholds: config.gradeThresholds,
        dailyPostsRaw: dailyRaw,
        snapshotsByDate: {},
        fallbackPageScore: computeOverallPageScore(rawBreakdowns, effectiveConfig.weights),
        hasTargetKeywords: effectiveConfig.targetKeywords.length > 0
      });

      const lastPt = series.length > 0 ? series[series.length - 1] : null;
      const periodTotal = series.reduce((sum, p) => sum + p.postCount, 0);
      const pageScore = computeOverallPageScore(rawBreakdowns, effectiveConfig.weights);
      const windowExposure = lastPt ? lastPt.windowExposureCount : 0;
      const activityScore = computeActivityScore(
        windowExposure,
        effectiveConfig.weights.dailyPostWeight,
        effectiveConfig.targetKeywords.length > 0
      );
      const overallScore = Math.min(100, Math.max(0, pageScore + activityScore));
      const grade = scoreToGrade(overallScore, config.gradeThresholds);

      const snapshotPayload: Omit<WebCompetitivenessSnapshot, 'id' | 'userId'> = {
        dateKey: data.dateKey || formatDateKst(),
        measuredAt: data.measuredAt || new Date().toISOString(),
        storeKeywords: data.storeKeywords || effectiveConfig.storeKeywords,
        targetKeywords: data.targetKeywords || effectiveConfig.targetKeywords,
        exposureStartDate: data.exposureStartDate,
        exposureEndDate: data.exposureEndDate,
        scoringPeriodDays: effectiveConfig.scoringPeriodDays,
        pageSize: effectiveConfig.pageSize,
        maxPages: effectiveConfig.maxPages,
        totalAllTimeExposure: Number(data.totalAllTimeExposure) || 0,
        ...(data.allTimeByKeyword && typeof data.allTimeByKeyword === 'object'
          ? { allTimeByKeyword: data.allTimeByKeyword }
          : {}),
        periodTotalExposure: periodTotal,
        scoringWindowExposure: windowExposure,
        totalTargetMatched: rawBreakdowns.reduce((s, b) => s + (b.totalMatched || 0), 0),
        page1TotalCount: rawBreakdowns.reduce((s, b) => s + (b.pageCounts?.[0] || 0), 0),
        pageScore,
        activityScore,
        overallScore,
        grade,
        keywordBreakdown: rawBreakdowns,
        dailyPostsRaw: dailyRaw
      };

      setLiveMeasurement(snapshotPayload);
      await onSaveConfig({ ...effectiveConfig, updatedAt: new Date().toISOString() });
      await onSaveSnapshot(snapshotPayload);
      onShowNotice(
        '블로그 지수 측정 및 Firebase 저장 완료',
        `오늘(${snapshotPayload.dateKey}) 블로그 지수 ${overallScore}점 (${grade})이 측정되어 Firebase Firestore에 저장되었습니다.`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || '측정 중 오류가 발생했습니다.';
      setMeasureError(msg);
      onShowNotice('측정 실패', msg, 'error');
    } finally {
      setIsMeasuring(false);
    }
  };

  const handleExportExcel = () => {
    if (dailySeries.length === 0 && calculatedBreakdowns.length === 0) {
      onShowNotice('알림', '내보낼 웹경쟁력 데이터가 없습니다. 먼저 측정을 실행해주세요.', 'info');
      return;
    }

    const dailyRows = dailySeries.map((pt) => ({
      날짜: pt.date,
      '당일 노출 건수': pt.postCount,
      '기간 누적 노출': pt.cumulativeCount,
      [`환산기간(${config.scoringPeriodDays === 0 ? '전체' : `${config.scoringPeriodDays}일`}) 노출`]: pt.windowExposureCount,
      '웹경쟁력 점수': pt.dailyScore,
      '전일 대비 변화': pt.scoreDelta === null ? '-' : pt.scoreDelta > 0 ? `+${pt.scoreDelta}` : `${pt.scoreDelta}`,
      '경쟁력 등급': pt.grade,
      '키워드 페이지 점수': pt.pageScore,
      '매장 노출 점수': pt.activityScore,
      구분: pt.isMeasuredSnapshot ? '실측 스냅샷' : '발행량 기반 환산'
    }));

    const kwRows = calculatedBreakdowns.map((b) => {
      const row: Record<string, any> = {
        '타겟 키워드': b.keyword,
        '네이버 총 문서수': b.totalSearchResults,
        '스캔 건수': b.totalScanned,
        '총 매칭 건수': b.totalMatched,
        '점유율(%)': b.sharePercent,
        '최고 순위': b.bestRank ? `${b.bestRank}위 (${b.bestPage}P)` : '미노출'
      };
      b.pageCounts.forEach((cnt, idx) => {
        row[`${idx + 1}페이지 노출`] = cnt;
      });
      row['키워드 점수'] = b.keywordScore;
      return row;
    });

    const wb = XLSX.utils.book_new();
    if (dailyRows.length > 0) {
      const wsDaily = XLSX.utils.json_to_sheet(dailyRows);
      XLSX.utils.book_append_sheet(wb, wsDaily, 'Daily_Competitiveness');
    }
    if (kwRows.length > 0) {
      const wsKw = XLSX.utils.json_to_sheet(kwRows);
      XLSX.utils.book_append_sheet(wb, wsKw, 'Keyword_Page_Exposure');
    }

    const nowStr = formatDateKst();
    XLSX.writeFile(wb, `web_competitiveness_${nowStr}.xlsx`);
  };

  // SVG Line Chart geometry (supports 0, 1, or N checked series seamlessly)
  const chartGeometry = useMemo(() => {
    const width = 880;
    const height = 270;
    const padLeft = 46;
    const padRight = 24;
    const padTop = 24;
    const padBottom = 34;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const getVal = (pt: DailyExposurePoint) =>
      chartMetric === 'score'
        ? pt.dailyScore
        : chartMetric === 'dailyCount'
        ? pt.postCount
        : pt.cumulativeCount;

    if (visibleSeriesList.length === 0) {
      return {
        mode: 'empty' as const,
        width,
        height,
        padLeft,
        padRight,
        padTop,
        padBottom,
        plotW,
        plotH,
        maxY: 100,
        coords: [] as Array<{ x: number; y: number; val: number; pt: DailyExposurePoint; idx: number }>,
        polyline: '',
        areaPath: '',
        singleColor: '#cf390f',
        seriesCoords: [] as Array<{
          id: string;
          label: string;
          color: string;
          dashed?: boolean;
          coords: Array<{ x: number; y: number; val: number; pt: DailyExposurePoint; idx: number }>;
          polyline: string;
        }>,
        xSlots: [] as Array<{ x: number; date: string; idx: number }>
      };
    }

    if (visibleSeriesList.length === 1) {
      const onlySeries = visibleSeriesList[0];
      const values = onlySeries.points.map(getVal);
      const rawMax = Math.max(...values, 1);
      const maxY = chartMetric === 'score' ? 100 : Math.max(4, Math.ceil(rawMax * 1.2));

      const coords = onlySeries.points.map((pt, idx) => {
        const val = values[idx];
        const x =
          onlySeries.points.length === 1
            ? padLeft + plotW / 2
            : padLeft + (idx / (onlySeries.points.length - 1)) * plotW;
        const y = padTop + plotH - (val / maxY) * plotH;
        return { x, y, val, pt, idx };
      });

      const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
      const areaPath =
        coords.length > 0
          ? `M ${coords[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} ` +
            coords.map((c) => `L ${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ') +
            ` L ${coords[coords.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`
          : '';

      return {
        mode: 'single' as const,
        width,
        height,
        padLeft,
        padRight,
        padTop,
        padBottom,
        plotW,
        plotH,
        maxY,
        coords,
        polyline,
        areaPath,
        singleColor: onlySeries.color,
        seriesCoords: [],
        xSlots: []
      };
    }

    // Multi-series mode (2+ checked keywords)
    const basePoints = visibleSeriesList[0].points;
    const allVals = visibleSeriesList.flatMap((s) => s.points.map(getVal));
    const rawMax = Math.max(...allVals, 1);
    const maxY = chartMetric === 'score' ? 100 : Math.max(4, Math.ceil(rawMax * 1.2));

    const seriesCoords = visibleSeriesList.map((s) => {
      const coords = s.points.map((pt, idx) => {
        const val = getVal(pt);
        const x =
          s.points.length === 1
            ? padLeft + plotW / 2
            : padLeft + (idx / (s.points.length - 1)) * plotW;
        const y = padTop + plotH - (val / maxY) * plotH;
        return { x, y, val, pt, idx };
      });
      const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
      return {
        id: s.id,
        label: s.label,
        color: s.color,
        dashed: s.dashed,
        coords,
        polyline
      };
    });

    const xSlots = basePoints.map((pt, idx) => {
      const x =
        basePoints.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (basePoints.length - 1)) * plotW;
      return { x, date: pt.date, idx };
    });

    return {
      mode: 'multi' as const,
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      maxY,
      coords: [] as Array<{ x: number; y: number; val: number; pt: DailyExposurePoint; idx: number }>,
      polyline: '',
      areaPath: '',
      singleColor: '#cf390f',
      seriesCoords,
      xSlots
    };
  }, [visibleSeriesList, chartMetric]);

  const activeHoverCoord =
    chartGeometry.mode === 'single' && hoveredPointIdx !== null && chartGeometry.coords[hoveredPointIdx]
      ? chartGeometry.coords[hoveredPointIdx]
      : null;

  const activeMultiHoverSlot =
    chartGeometry.mode === 'multi' && hoveredPointIdx !== null && chartGeometry.xSlots[hoveredPointIdx]
      ? chartGeometry.xSlots[hoveredPointIdx]
      : null;

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Activity className="w-5 h-5 text-brand-600" />
                <span>블로그 지수순위</span>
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
              매장연관성 키워드와 타겟 검색 키워드의 페이지별 노출 점유율·기간별 일일 노출량을 측정하여 Firebase에 일별 기록합니다.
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
              disabled={dailySeries.length === 0 && calculatedBreakdowns.length === 0}
              className="h-9 px-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>엑셀 다운로드</span>
            </button>

            <button
              type="button"
              onClick={handleMeasureCompetitiveness}
              disabled={isMeasuring}
              className="h-9 px-4 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-400 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {isMeasuring ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>{isMeasuring ? '경쟁력 측정 중...' : '경쟁력 지수 측정 및 오늘 기록'}</span>
            </button>
          </div>
        </div>

        {measureError && (
          <div className="mt-3 px-3.5 py-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg">
            {measureError}
          </div>
        )}

        {/* Configuration Area */}
        <div className="mt-5 pt-5 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left 7 cols: Keywords & Date Ranges */}
          <div className="lg:col-span-7 space-y-4">
            {/* Store Keywords */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-[13px] font-semibold text-slate-800">
                  매장연관성 키워드 <span className="text-gray-600 font-normal">(우리 매장/브랜드 식별 기준)</span>
                </label>
                {storeKeywordSetting.trim() && !isStoreSyncedWithSetting ? (
                  <button
                    type="button"
                    onClick={handleImportStoreKeywords}
                    className="text-xs font-semibold text-amber-700 hover:text-amber-800 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    + 매장키워드 설정에서 불러오기
                  </button>
                ) : (
                  <span className="text-xs font-medium text-amber-700 whitespace-nowrap">
                    매장키워드 설정과 양방향 자동 연동
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={storeKwInput}
                  onChange={(e) => setStoreKwInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddStoreKeyword();
                    }
                  }}
                  placeholder="예: 세레니끄산본점, 세레니끄 산본 (쉼표/엔터 추가)"
                  className="flex-1 h-9 px-3 text-[13px] border border-slate-300 rounded-lg placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
                <button
                  type="button"
                  onClick={handleAddStoreKeyword}
                  className="h-9 px-3 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>추가</span>
                </button>
              </div>
              {config.storeKeywords.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {config.storeKeywords.map((kw) => (
                    <span
                      key={kw}
                      className="inline-flex items-center gap-1 px-2 py-1 bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium rounded-md"
                    >
                      <span>{kw}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveStoreKeyword(kw)}
                        className="text-amber-600 hover:text-rose-600 cursor-pointer"
                        aria-label={`${kw} 삭제`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-1.5 text-[13px] text-gray-600">
                  등록된 매장연관성 키워드가 없습니다. 위 입력창에 매장명을 추가해주세요.
                </p>
              )}
            </div>

          </div>

          {/* Right 5 cols: Score & Grade Conversion Rules (Collapsed by default, opens modal) */}
          <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-slate-900 flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                  <span>경쟁력 등급 / 점수 환산 기준 (실시간 반영)</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowScoringModal(true)}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-md border border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  자세히 보기
                </button>
              </div>

              <div className="mt-3 p-3 rounded-lg bg-neutral-50 border border-slate-200/80 space-y-1.5 text-[13px] text-gray-600 tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-gray-600 font-medium">노출 배점</span>
                  <span className="font-mono font-semibold text-slate-800">
                    1P {config.weights.page1Weight}점 · 2P {config.weights.page2Weight}점 · 3P+ {config.weights.page3PlusWeight}점 · 글 {config.weights.dailyPostWeight}점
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

            <div className="mt-3 pt-2.5 border-t border-slate-200/80 text-[13px] text-gray-600 leading-relaxed">
              설정 값을 바꾸면 아래 선도표의 일별 점수와 등급이 즉시 재계산됩니다.
            </div>
          </div>
        </div>
      </div>

      {/* Unified Single Box KPI Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
        <div className="min-w-0 pr-0 sm:pr-4">
          <div className="text-[13px] text-gray-600 font-medium">현재 블로그 지수</div>
          <div className="mt-1.5 flex items-center gap-2">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {summaryStats.currentScore}점
            </span>
            {getGradeBadge(summaryStats.currentGrade)}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[13px] text-gray-600 tabular-nums">
            <span>페이지 {summaryStats.pageScore} · 노출 {summaryStats.activityScore}</span>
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
                  전일대비 {summaryStats.scoreDelta > 0 ? `+${summaryStats.scoreDelta}` : summaryStats.scoreDelta}점
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="min-w-0 pl-0 sm:pl-4 pr-0 sm:pr-4 pt-4 sm:pt-0">
          <div className="text-[13px] text-gray-600 font-medium">기간 내 총 노출 건수</div>
          <div className="mt-1.5 text-2xl font-bold text-brand-700 font-mono tabular-nums">
            {summaryStats.periodTotalExposure.toLocaleString()}건
          </div>
          <div className="mt-1 text-[13px] text-gray-600 tabular-nums">
            네이버 전체 누적 {summaryStats.totalAllTimeExposure.toLocaleString()}건
          </div>
        </div>

        <div className="min-w-0 pl-0 sm:pl-4 pr-0 sm:pr-4 pt-4 lg:pt-0">
          <div className="text-[13px] text-gray-600 font-medium">
            환산기간({config.scoringPeriodDays === 0 ? '전체' : `${config.scoringPeriodDays}일`}) 노출
          </div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {summaryStats.windowExposure.toLocaleString()}건
          </div>
          <div className="mt-1 text-[13px] text-gray-600 tabular-nums">
            일평균 {summaryStats.dailyAvgInWindow}건 발행
          </div>
        </div>

        <div className="min-w-0 pl-0 sm:pl-4 pt-4 lg:pt-0">
          <div className="text-[13px] text-gray-600 font-medium">타겟 키워드 1페이지 점유</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {summaryStats.page1TotalCount}건
          </div>
          <div className="mt-1 text-[13px] text-gray-600 tabular-nums">
            전체 {summaryStats.totalTargetMatched}건 매칭
            {summaryStats.bestOverallRank ? ` · 최고 ${summaryStats.bestOverallRank}위` : ''}
          </div>
        </div>
      </div>

      {/* Daily Trend Line Chart (선도표) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                일별 블로그 지수 변화 추이 선도표
              </h2>
              <span className="px-2 py-0.5 rounded bg-neutral-100 border border-slate-200 text-xs font-semibold text-slate-700">
                {chartMode === 'ALL'
                  ? `종합 · 매장연관성 키워드 기준 (${visibleSeriesList.length}개 표시)`
                  : `타겟 검색 키워드 기준 (${visibleSeriesList.length}개 표시)`}
              </span>
            </div>
            <p className="text-[13px] text-gray-600 mt-1 tabular-nums leading-relaxed">
              조회 기간: {config.exposureStartDate} ~ {config.exposureEndDate} ({dailySeries.length}일) · 체크박스로 각 키워드 그래프를 켜고 끌 수 있습니다.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setChartMetric('score')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                chartMetric === 'score' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              블로그 지수 점수
            </button>
            <button
              type="button"
              onClick={() => setChartMetric('dailyCount')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                chartMetric === 'dailyCount' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              일일 노출 건수
            </button>
            <button
              type="button"
              onClick={() => setChartMetric('cumulativeCount')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                chartMetric === 'cumulativeCount' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              기간 누적 노출
            </button>
          </div>
        </div>

        {/* Period & Scan Controls (Inside Trend Chart Box) */}
        <div className="mb-4 grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start bg-neutral-50/70 rounded-lg p-3.5 border border-slate-200">
          <div className="lg:col-span-6">
            <label className="block text-xs font-semibold text-slate-800 mb-1.5 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span>총노출 기간 (언제부터 ~ 언제까지)</span>
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={config.exposureStartDate}
                onChange={(e) => onChangeConfig({ ...config, exposureStartDate: e.target.value })}
                className="flex-1 h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
              <span className="text-slate-400 text-xs">~</span>
              <input
                type="date"
                value={config.exposureEndDate}
                onChange={(e) => onChangeConfig({ ...config, exposureEndDate: e.target.value })}
                className="flex-1 h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-[13px] font-semibold text-slate-800 mb-1.5">
              점수 환산 기간
            </label>
            <select
              value={config.scoringPeriodDays}
              onChange={(e) => onChangeConfig({ ...config, scoringPeriodDays: Number(e.target.value) })}
              className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
            >
              <option value={1}>당일 기준 (1일)</option>
              <option value={3}>최근 3일 누적</option>
              <option value={7}>최근 7일 누적</option>
              <option value={14}>최근 14일 누적</option>
              <option value={30}>최근 30일 누적</option>
              <option value={0}>선택 기간 전체</option>
            </select>
            <p className="mt-1.5 text-[13px] text-gray-600">일별 점수 산출 윈도우</p>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-[13px] font-semibold text-slate-800 mb-1.5">
              페이지 스캔 기준
            </label>
            <div className="flex gap-1.5">
              <select
                value={config.pageSize}
                onChange={(e) => onChangeConfig({ ...config, pageSize: Number(e.target.value) })}
                className="flex-1 h-9 px-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
                title="1페이지당 게시물 수"
              >
                <option value={10}>10건/P</option>
                <option value={15}>15건/P</option>
                <option value={30}>30건/P</option>
              </select>
              <select
                value={config.maxPages}
                onChange={(e) => onChangeConfig({ ...config, maxPages: Number(e.target.value) })}
                className="flex-1 h-9 px-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
                title="스캔할 최대 페이지"
              >
                <option value={3}>3P까지</option>
                <option value={5}>5P까지</option>
                <option value={10}>10P까지</option>
              </select>
            </div>
            <p className="mt-1.5 text-[13px] text-gray-600 tabular-nums">
              상위 {Math.min(150, config.pageSize * config.maxPages)}위 스캔
            </p>
          </div>
        </div>

        {/* Mode Switch + Checkbox Bar */}
        <div className="mb-4 pb-3 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switch */}
            <div className="inline-flex items-center p-0.5 bg-neutral-100 rounded-lg border border-slate-200/70 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setChartMode('ALL');
                  setHoveredPointIdx(null);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  chartMode === 'ALL' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                종합 (매장키워드별)
              </button>
              {availableTargetKeywords.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setChartMode('TARGETS');
                    setHoveredPointIdx(null);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    chartMode === 'TARGETS' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  타겟 키워드별 ({availableTargetKeywords.length})
                </button>
              )}
            </div>

            <span className="h-4 w-px bg-slate-200 hidden sm:inline-block" />

            {/* Checkboxes for Store Keywords in 종합 mode */}
            {chartMode === 'ALL' && availableStoreKeywords.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {availableStoreKeywords.map((skw) => {
                  const isChecked = checkedStoreKeywords.includes(skw);
                  const skwColor = storeColorMap[skw] || '#cf390f';
                  const skwSeries = storeSeriesMap[skw];
                  const latestScore = skwSeries && skwSeries.length > 0 ? skwSeries[skwSeries.length - 1].dailyScore : null;
                  return (
                    <label
                      key={`chk-store-${skw}`}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs select-none cursor-pointer transition-colors ${
                        isChecked
                          ? 'bg-white text-slate-900 font-semibold border-slate-300 shadow-2xs'
                          : 'bg-white text-gray-600 border-slate-200 hover:text-slate-800'
                      }`}
                      style={isChecked ? { borderColor: skwColor } : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleStoreCheckbox(skw)}
                        className="w-3.5 h-3.5 rounded cursor-pointer accent-brand-600"
                        style={{ accentColor: skwColor }}
                      />
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: isChecked ? skwColor : '#cbd5e1' }}
                      />
                      <span>{skw}</span>
                      {latestScore !== null && (
                        <span className={`font-mono text-xs tabular-nums ${isChecked ? 'text-gray-700' : 'text-gray-600'}`}>
                          {latestScore}점
                        </span>
                      )}
                    </label>
                  );
                })}

                {availableStoreKeywords.length >= 2 && (
                  <label
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs select-none cursor-pointer transition-colors ${
                      showCombinedInAll
                        ? 'bg-neutral-100 text-slate-900 font-semibold border-slate-400'
                        : 'bg-white text-gray-600 border-slate-200 hover:text-slate-800'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={showCombinedInAll}
                      onChange={(e) => {
                        setShowCombinedInAll(e.target.checked);
                        setHoveredPointIdx(null);
                      }}
                      className="w-3.5 h-3.5 rounded cursor-pointer accent-slate-700"
                    />
                    <span className="w-3 border-t-2 border-dashed border-slate-600 inline-block" />
                    <span>전체 통합</span>
                  </label>
                )}
              </div>
            )}

            {/* Checkboxes for Target Keywords in 타겟 키워드별 mode */}
            {chartMode === 'TARGETS' && availableTargetKeywords.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {availableTargetKeywords.map((kw) => {
                  const isChecked = checkedTargetKeywords.includes(kw);
                  const kwColor = targetColorMap[kw] || '#cf390f';
                  const kwSeries = targetSeriesMap[kw];
                  const latestScore = kwSeries && kwSeries.length > 0 ? kwSeries[kwSeries.length - 1].dailyScore : null;
                  return (
                    <label
                      key={`chk-target-${kw}`}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs select-none cursor-pointer transition-colors ${
                        isChecked
                          ? 'bg-white text-slate-900 font-semibold border-slate-300 shadow-2xs'
                          : 'bg-white text-gray-600 border-slate-200 hover:text-slate-800'
                      }`}
                      style={isChecked ? { borderColor: kwColor } : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleTargetCheckbox(kw)}
                        className="w-3.5 h-3.5 rounded cursor-pointer"
                        style={{ accentColor: kwColor }}
                      />
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: isChecked ? kwColor : '#cbd5e1' }}
                      />
                      <span>{kw}</span>
                      {latestScore !== null && (
                        <span className={`font-mono text-xs tabular-nums ${isChecked ? 'text-gray-700' : 'text-gray-600'}`}>
                          {latestScore}점
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quick Select All / Clear */}
          {((chartMode === 'ALL' && availableStoreKeywords.length >= 2) ||
            (chartMode === 'TARGETS' && availableTargetKeywords.length >= 2)) && (
            <div className="flex items-center gap-2 text-xs text-gray-600 shrink-0 self-end lg:self-auto">
              <button
                type="button"
                onClick={() => {
                  setHoveredPointIdx(null);
                  if (chartMode === 'ALL') setCheckedStoreKeywords([...availableStoreKeywords]);
                  else setCheckedTargetKeywords([...availableTargetKeywords]);
                }}
                className="hover:text-brand-600 hover:underline cursor-pointer"
              >
                전체 선택
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => {
                  setHoveredPointIdx(null);
                  if (chartMode === 'ALL') {
                    setCheckedStoreKeywords([]);
                    setShowCombinedInAll(false);
                  } else {
                    setCheckedTargetKeywords([]);
                  }
                }}
                className="hover:text-rose-600 hover:underline cursor-pointer"
              >
                전체 해제
              </button>
            </div>
          )}
        </div>

        {dailySeries.length === 0 ? (
          <div className="py-14 text-center border border-dashed border-slate-200 rounded-xl bg-white">
            <Activity className="w-9 h-9 text-slate-300 mx-auto stroke-1" />
            <div className="mt-2.5 text-sm font-semibold text-slate-700">
              아직 측정된 웹경쟁력 데이터가 없습니다.
            </div>
            <p className="mt-1.5 text-[13px] text-gray-600 leading-relaxed">
              상단에서 매장연관성 키워드를, 선도표 위에서 기간·스캔 기준을 설정하고(필요 시 아래 [타겟 키워드별 페이지 노출]에서 검색 키워드 추가), [경쟁력 지수 측정 및 오늘 기록] 버튼을 눌러주세요.
            </p>
          </div>
        ) : chartGeometry.mode === 'empty' ? (
          <div className="py-14 text-center border border-dashed border-slate-200 rounded-xl bg-white">
            <Activity className="w-8 h-8 text-slate-300 mx-auto stroke-1" />
            <div className="mt-2 text-sm font-semibold text-slate-700">
              표시할 키워드가 선택되지 않았습니다.
            </div>
            <p className="mt-1.5 text-[13px] text-gray-600">
              위 체크박스에서 그래프에 표시할 키워드를 1개 이상 선택해주세요.
            </p>
            <button
              type="button"
              onClick={() => {
                if (chartMode === 'ALL') setCheckedStoreKeywords([...availableStoreKeywords]);
                else setCheckedTargetKeywords([...availableTargetKeywords]);
              }}
              className="mt-3 px-3 py-1.5 text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded-lg cursor-pointer"
            >
              모든 키워드 다시 표시
            </button>
          </div>
        ) : (
          <div className="relative">
            <svg
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              className="w-full h-64 sm:h-72 overflow-visible select-none"
              onMouseLeave={() => setHoveredPointIdx(null)}
            >
              <defs>
                <linearGradient id="wcAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={chartGeometry.singleColor} stopOpacity="0.18" />
                  <stop offset="100%" stopColor={chartGeometry.singleColor} stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Horizontal Grid Lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const yVal = Math.round(chartGeometry.maxY * ratio);
                const yPos = chartGeometry.padTop + chartGeometry.plotH * (1 - ratio);
                return (
                  <g key={ratio}>
                    <line
                      x1={chartGeometry.padLeft}
                      x2={chartGeometry.width - chartGeometry.padRight}
                      y1={yPos}
                      y2={yPos}
                      stroke="#e5e7eb"
                      strokeDasharray={ratio === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={chartGeometry.padLeft - 8}
                      y={yPos + 4}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-mono"
                    >
                      {yVal}
                    </text>
                  </g>
                );
              })}

              {/* Grade Threshold Dashed Lines when viewing score */}
              {chartMetric === 'score' && (
                <>
                  {[
                    { val: config.gradeThresholds.sMin, label: 'S', color: '#059669' },
                    { val: config.gradeThresholds.aMin, label: 'A', color: '#cf390f' },
                    { val: config.gradeThresholds.bMin, label: 'B', color: '#d97706' }
                  ].map((th) => {
                    const yPos = chartGeometry.padTop + chartGeometry.plotH - (th.val / 100) * chartGeometry.plotH;
                    return (
                      <g key={th.label}>
                        <line
                          x1={chartGeometry.padLeft}
                          x2={chartGeometry.width - chartGeometry.padRight}
                          y1={yPos}
                          y2={yPos}
                          stroke={th.color}
                          strokeOpacity={0.35}
                          strokeDasharray="5 4"
                        />
                        <text
                          x={chartGeometry.width - chartGeometry.padRight + 4}
                          y={yPos + 3}
                          className="text-[10px] font-bold font-mono"
                          fill={th.color}
                        >
                          {th.label}
                        </text>
                      </g>
                    );
                  })}
                </>
              )}

              {/* Multi-Series Mode (2+ checked lines) */}
              {chartGeometry.mode === 'multi' ? (
                <>
                  {chartGeometry.seriesCoords.map((sc) => (
                    <polyline
                      key={`line-${sc.id}`}
                      fill="none"
                      stroke={sc.color}
                      strokeWidth={sc.dashed ? 2 : 2.5}
                      strokeDasharray={sc.dashed ? '6 4' : undefined}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={sc.polyline}
                    />
                  ))}

                  {/* X-axis Labels */}
                  {chartGeometry.xSlots.map((slot, idx) => {
                    const step = Math.max(1, Math.ceil(chartGeometry.xSlots.length / 8));
                    const showLabel = idx === 0 || idx === chartGeometry.xSlots.length - 1 || idx % step === 0;
                    if (!showLabel) return null;
                    return (
                      <text
                        key={`xlabel-${slot.date}`}
                        x={slot.x}
                        y={chartGeometry.height - 10}
                        textAnchor="middle"
                        className="fill-slate-500 text-[10px] font-mono"
                      >
                        {slot.date.slice(5)}
                      </text>
                    );
                  })}

                  {/* Crosshair + Hover Dots */}
                  {activeMultiHoverSlot && (
                    <>
                      <line
                        x1={activeMultiHoverSlot.x}
                        x2={activeMultiHoverSlot.x}
                        y1={chartGeometry.padTop}
                        y2={chartGeometry.padTop + chartGeometry.plotH}
                        stroke="#94a3b8"
                        strokeDasharray="3 3"
                      />
                      {chartGeometry.seriesCoords.map((sc) => {
                        const c = sc.coords[activeMultiHoverSlot.idx];
                        if (!c) return null;
                        return (
                          <circle
                            key={`hover-dot-${sc.id}`}
                            cx={c.x}
                            cy={c.y}
                            r={4.8}
                            fill={sc.color}
                            stroke="#ffffff"
                            strokeWidth={1.8}
                          />
                        );
                      })}
                    </>
                  )}

                  {/* Active/Measured/Endpoint Dots */}
                  {chartGeometry.seriesCoords.map((sc) =>
                    sc.coords.map((c) => {
                      if (hoveredPointIdx === c.idx) return null;
                      const showDot =
                        chartGeometry.xSlots.length <= 45 ||
                        c.pt.isMeasuredSnapshot ||
                        c.pt.postCount > 0 ||
                        c.idx === sc.coords.length - 1;
                      if (!showDot) return null;
                      return (
                        <circle
                          key={`dot-${sc.id}-${c.pt.date}`}
                          cx={c.x}
                          cy={c.y}
                          r={c.pt.isMeasuredSnapshot ? 3.8 : 2.6}
                          fill={sc.color}
                          stroke="#ffffff"
                          strokeWidth={1.3}
                        />
                      );
                    })
                  )}

                  {/* Full-height hit columns */}
                  {chartGeometry.xSlots.map((slot) => {
                    const basePt = dailySeries[slot.idx];
                    const combinedPosts = chartGeometry.seriesCoords.flatMap(
                      (sc) => sc.coords[slot.idx]?.pt.posts || []
                    );
                    const hasPosts = (basePt?.posts.length || 0) > 0 || combinedPosts.length > 0;
                    return (
                      <rect
                        key={`hit-${slot.date}`}
                        x={slot.x - Math.max(6, chartGeometry.plotW / Math.max(1, chartGeometry.xSlots.length) / 2)}
                        y={chartGeometry.padTop}
                        width={Math.max(12, chartGeometry.plotW / Math.max(1, chartGeometry.xSlots.length))}
                        height={chartGeometry.plotH}
                        fill="transparent"
                        className={hasPosts ? 'cursor-pointer' : ''}
                        onMouseEnter={() => setHoveredPointIdx(slot.idx)}
                        onClick={() => {
                          if (!hasPosts) return;
                          const seen = new Set<string>();
                          const mergedPosts = [...combinedPosts, ...(basePt?.posts || [])].filter((p) => {
                            const k = p.url || `${p.keyword}_${p.title}`;
                            if (seen.has(k)) return false;
                            seen.add(k);
                            return true;
                          });
                          if (basePt) {
                            setDayPostsModal({ ...basePt, posts: mergedPosts });
                          }
                        }}
                      />
                    );
                  })}
                </>
              ) : (
                <>
                  {/* Single Series Mode: Area + Line */}
                  {chartGeometry.areaPath && <path d={chartGeometry.areaPath} fill="url(#wcAreaGrad)" />}
                  {chartGeometry.polyline && (
                    <polyline
                      fill="none"
                      stroke={chartGeometry.singleColor}
                      strokeWidth={2.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={chartGeometry.polyline}
                    />
                  )}

                  {/* X-axis Labels */}
                  {chartGeometry.coords.map((c, idx) => {
                    const step = Math.max(1, Math.ceil(chartGeometry.coords.length / 8));
                    const showLabel = idx === 0 || idx === chartGeometry.coords.length - 1 || idx % step === 0;
                    if (!showLabel) return null;
                    return (
                      <text
                        key={`xlabel-${c.pt.date}`}
                        x={c.x}
                        y={chartGeometry.height - 10}
                        textAnchor="middle"
                        className="fill-slate-500 text-[10px] font-mono"
                      >
                        {c.pt.date.slice(5)}
                      </text>
                    );
                  })}

                  {/* Crosshair */}
                  {activeHoverCoord && (
                    <line
                      x1={activeHoverCoord.x}
                      x2={activeHoverCoord.x}
                      y1={chartGeometry.padTop}
                      y2={chartGeometry.padTop + chartGeometry.plotH}
                      stroke="#94a3b8"
                      strokeDasharray="3 3"
                    />
                  )}

                  {/* Data Points + Hit Targets */}
                  {chartGeometry.coords.map((c) => {
                    const isHovered = hoveredPointIdx === c.idx;
                    const showDot = chartGeometry.coords.length <= 45 || c.pt.isMeasuredSnapshot || isHovered || c.pt.postCount > 0;
                    return (
                      <g
                        key={c.pt.date}
                        onMouseEnter={() => setHoveredPointIdx(c.idx)}
                        onClick={() => c.pt.posts.length > 0 && setDayPostsModal(c.pt)}
                        className={c.pt.posts.length > 0 ? 'cursor-pointer' : ''}
                      >
                        <rect
                          x={c.x - Math.max(6, chartGeometry.plotW / Math.max(1, chartGeometry.coords.length) / 2)}
                          y={chartGeometry.padTop}
                          width={Math.max(12, chartGeometry.plotW / Math.max(1, chartGeometry.coords.length))}
                          height={chartGeometry.plotH}
                          fill="transparent"
                        />
                        {showDot && (
                          <circle
                            cx={c.x}
                            cy={c.y}
                            r={isHovered ? 5.5 : c.pt.isMeasuredSnapshot ? 4.5 : 3}
                            fill={c.pt.isMeasuredSnapshot ? '#f59e0b' : chartGeometry.singleColor}
                            stroke="#ffffff"
                            strokeWidth={1.8}
                          />
                        )}
                      </g>
                    );
                  })}
                </>
              )}
            </svg>

            {/* Chart Legend & Hover Tooltip Bar */}
            <div className="mt-2 pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-2 text-[13px]">
              {chartGeometry.mode === 'multi' && activeMultiHoverSlot ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700 tabular-nums">
                  <span className="font-mono font-bold text-slate-900">{activeMultiHoverSlot.date}</span>
                  {chartGeometry.seriesCoords.map((sc) => {
                    const pt = sc.coords[activeMultiHoverSlot.idx]?.pt;
                    if (!pt) return null;
                    return (
                      <span key={`tip-${sc.id}`} className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: sc.color }} />
                        <span className="font-medium text-slate-700">{sc.label}:</span>
                        <strong className="font-mono text-slate-900">
                          {chartMetric === 'score'
                            ? `${pt.dailyScore}점 (${pt.grade})`
                            : chartMetric === 'dailyCount'
                            ? `${pt.postCount}건`
                            : `${pt.cumulativeCount}건`}
                        </strong>
                        {chartMetric === 'score' && pt.scoreDelta !== null && pt.scoreDelta !== 0 && (
                          <span className={`font-mono text-xs ${pt.scoreDelta > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                            ({pt.scoreDelta > 0 ? `+${pt.scoreDelta}` : pt.scoreDelta})
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              ) : activeHoverCoord ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700 tabular-nums">
                  <span className="font-mono font-bold text-slate-900">{activeHoverCoord.pt.date}</span>
                  <span>
                    지수: <strong className="text-brand-700 font-mono">{activeHoverCoord.pt.dailyScore}점</strong> ({activeHoverCoord.pt.grade})
                  </span>
                  {activeHoverCoord.pt.scoreDelta !== null && (
                    <span
                      className={`font-semibold font-mono ${
                        activeHoverCoord.pt.scoreDelta > 0
                          ? 'text-emerald-600'
                          : activeHoverCoord.pt.scoreDelta < 0
                          ? 'text-rose-600'
                          : 'text-gray-600'
                      }`}
                    >
                      전일대비 {activeHoverCoord.pt.scoreDelta > 0 ? `+${activeHoverCoord.pt.scoreDelta}` : activeHoverCoord.pt.scoreDelta}점
                    </span>
                  )}
                  <span>당일 노출: <strong className="font-mono">{activeHoverCoord.pt.postCount}건</strong></span>
                  <span>환산기간 누적: <strong className="font-mono">{activeHoverCoord.pt.windowExposureCount}건</strong></span>
                  <span className="text-gray-600">
                    {activeHoverCoord.pt.isMeasuredSnapshot ? '실측 스냅샷 저장일' : '일일 발행량 환산'}
                  </span>
                </div>
              ) : (
                <div className="text-gray-600">
                  그래프의 날짜에 마우스를 올리면 각 키워드별 점수와 노출량을 비교하고, 점을 클릭하면 노출 글을 확인할 수 있습니다.
                </div>
              )}

              {chartGeometry.mode === 'multi' ? (
                <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600 shrink-0">
                  {visibleSeriesList.map((s) => (
                    <span key={`legend-${s.id}`} className="inline-flex items-center gap-1.5">
                      {s.dashed ? (
                        <span className="w-3 border-t-2 border-dashed inline-block" style={{ borderColor: s.color }} />
                      ) : (
                        <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: s.color }} />
                      )}
                      <span>{s.label}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-4 text-xs text-gray-600 shrink-0">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                    <span>실측 스냅샷 저장일</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block"
                      style={{ backgroundColor: chartGeometry.singleColor }}
                    />
                    <span>{visibleSeriesList[0]?.label || '일별 노출 추이'}</span>
                  </span>
                </div>
              )}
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
              onClick={() => setBottomTab('keywords')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                bottomTab === 'keywords' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              타겟 키워드별 페이지 노출 ({calculatedBreakdowns.length})
            </button>
            <button
              type="button"
              onClick={() => setBottomTab('daily')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                bottomTab === 'daily' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              일별 점수 · 노출 변화 내역 ({activeDailyTableInfo.points.length})
            </button>
            <button
              type="button"
              onClick={() => setBottomTab('snapshots')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                bottomTab === 'snapshots' ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              저장된 일일 스냅샷 ({snapshots.length})
            </button>
          </div>

          {bottomTab === 'daily' && (availableStoreKeywords.length > 0 || availableTargetKeywords.length > 0) && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 font-medium">내역 기준:</span>
              <select
                value={dailyTableScope}
                onChange={(e) => setDailyTableScope(e.target.value)}
                className="h-8 px-2.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
              >
                <option value="AUTO">
                  자동 ({visibleSeriesList.length === 1 ? visibleSeriesList[0].label : '전체 통합'})
                </option>
                <option value="__ALL__">전체 통합 (모든 매장 키워드 합산)</option>
                {availableStoreKeywords.map((skw) => (
                  <option key={`tbl-store-${skw}`} value={`store:${skw}`}>
                    매장: {skw}
                  </option>
                ))}
                {availableTargetKeywords.map((kw) => (
                  <option key={`tbl-target-${kw}`} value={`target:${kw}`}>
                    타겟: {kw}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Tab 1: Target Keyword Page Breakdown (Bundled with Target Search Keywords) */}
        {bottomTab === 'keywords' && (
          <div>
            <div className="px-5 py-4 bg-neutral-50/70 border-b border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-[13px] font-bold text-slate-800">
                    관리할 검색 키워드{' '}
                    <span className="text-gray-600 font-normal">(페이지별 노출 점유율 측정 대상)</span>
                  </label>
                  <span className="text-[13px] text-gray-600">
                    검색 키워드를 등록하고 측정하면 아래 표에 페이지별 노출 개수와 점유율이 표시됩니다.
                  </span>
                </div>
                {trackedKeywords.length > 0 && (
                  <button
                    type="button"
                    onClick={handleImportTrackedKeywords}
                    className="text-xs font-semibold text-brand-600 hover:text-brand-700 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    + 고정 키워드({trackedKeywords.length}) 불러오기
                  </button>
                )}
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
                  placeholder="예: 산본피부관리, 산본 웨딩케어, 군포 에스테틱 (쉼표/줄바꿈 구분)"
                  className="flex-1 h-9 px-3 text-[13px] bg-white border border-slate-300 rounded-lg placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
                <div className="flex items-center gap-2 shrink-0">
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
                    onClick={handleMeasureCompetitiveness}
                    disabled={isMeasuring}
                    className="h-9 px-3.5 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-400 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {isMeasuring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>{isMeasuring ? '측정 중...' : '검색어 노출 · 지수 측정'}</span>
                  </button>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {config.targetKeywords.length > 0 ? (
                  config.targetKeywords.map((kw) => (
                    <span
                      key={kw}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-brand-50 border border-brand-200 text-brand-900 text-xs font-medium rounded-md"
                    >
                      <span>{kw}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTargetKeyword(kw)}
                        className="text-brand-500 hover:text-rose-600 cursor-pointer"
                        aria-label={`${kw} 삭제`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                ) : (
                  <span className="text-[13px] text-gray-600 leading-relaxed">
                    등록된 검색 키워드가 없습니다. 타겟 검색 키워드를 추가하면 각 키워드의 1~{config.maxPages}페이지 내 매장 노출 개수를 함께 측정합니다.
                  </span>
                )}
              </div>
            </div>

            {calculatedBreakdowns.length === 0 ? (
              <div className="px-6 py-12 text-center text-[13px] text-gray-600 leading-relaxed">
                위 입력창에 관리할 검색 키워드를 추가한 뒤 [검색어 노출 · 지수 측정] 버튼을 누르면 몇 페이지에 몇 개가 노출되는지 표시됩니다.
              </div>
            ) : (
              <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px] whitespace-nowrap border-collapse">
                <thead className="bg-slate-800 text-white font-semibold border-b border-slate-900">
                  <tr>
                    <th className="px-4 py-3 border-r border-slate-700">검색 키워드</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">네이버 총 문서수</th>
                    <th className="px-3 py-3 text-center border-r border-slate-700">최고 순위 (페이지)</th>
                    {Array.from({ length: calculatedBreakdowns[0]?.pageCounts?.length || config.maxPages }).map((_, pIdx) => (
                      <th key={pIdx} className="px-3 py-3 text-center border-r border-slate-700">
                        {pIdx + 1}페이지
                      </th>
                    ))}
                    <th className="px-3 py-3 text-right border-r border-slate-700">총 노출 / 점유율</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">키워드 점수</th>
                    <th className="px-3 py-3 text-center">노출 글</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {calculatedBreakdowns.map((b) => {
                    const isIsolatedInTargets =
                      chartMode === 'TARGETS' &&
                      checkedTargetKeywords.length === 1 &&
                      checkedTargetKeywords[0] === b.keyword;
                    const kwColor = targetColorMap[b.keyword] || '#cf390f';
                    return (
                      <tr
                        key={b.keyword}
                        className={`transition-colors ${isIsolatedInTargets ? 'bg-brand-50/50' : 'hover:bg-neutral-50'}`}
                      >
                        <td className="px-4 py-2.5 font-semibold text-slate-900 border-r border-slate-100">
                          <button
                            type="button"
                            onClick={() => {
                              setHoveredPointIdx(null);
                              if (isIsolatedInTargets) {
                                setChartMode('ALL');
                              } else {
                                setChartMode('TARGETS');
                                setCheckedTargetKeywords([b.keyword]);
                              }
                            }}
                            title={isIsolatedInTargets ? '종합 선도표로 돌아가기' : `${b.keyword} 추이 선도표 보기`}
                            className="inline-flex items-center gap-2 text-left hover:text-brand-700 cursor-pointer group"
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: kwColor }}
                            />
                            <span className="group-hover:underline">{b.keyword}</span>
                            {isIsolatedInTargets && (
                              <span className="text-[10px] font-semibold text-brand-700 bg-brand-100 px-1.5 py-0.5 rounded">
                                차트 표시 중
                              </span>
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 border-r border-slate-100">
                          {b.totalSearchResults.toLocaleString()}건
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono tabular-nums border-r border-slate-100">
                          {b.bestRank ? (
                            <span className="font-semibold text-brand-700">
                              {b.bestRank}위 ({b.bestPage}P)
                            </span>
                          ) : (
                            <span className="text-gray-600">미노출</span>
                          )}
                        </td>
                        {b.pageCounts.map((cnt, idx) => (
                          <td
                            key={idx}
                            className={`px-3 py-2.5 text-center font-mono tabular-nums border-r border-slate-100 ${
                              cnt > 0 ? 'font-bold text-emerald-700 bg-emerald-50/40' : 'text-gray-500'
                            }`}
                          >
                            {cnt}
                          </td>
                        ))}
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums border-r border-slate-100">
                          <span className="font-semibold text-slate-900">{b.totalMatched}건</span>
                          <span className="text-gray-600 ml-1">({b.sharePercent}%)</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-brand-700 border-r border-slate-100">
                          {b.keywordScore}점
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          {b.matchedPosts && b.matchedPosts.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => setKeywordPostsModal(b)}
                              className="px-2 py-1 text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded cursor-pointer"
                            >
                              상세 ({b.matchedPosts.length})
                            </button>
                          ) : (
                            <span className="text-gray-600">-</span>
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
        )}

        {/* Tab 2: Daily Score & Exposure History Table */}
        {bottomTab === 'daily' && (
          activeDailyTableInfo.points.length === 0 ? (
            <div className="px-6 py-12 text-center text-[13px] text-gray-600">
              표시할 일별 데이터가 없습니다. 먼저 [경쟁력 지수 측정 및 오늘 기록]을 실행해주세요.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[420px] custom-scrollbar">
              <table className="w-full text-left text-[13px] whitespace-nowrap border-collapse">
                <thead className="bg-slate-800 text-white font-semibold sticky top-0 z-10 border-b border-slate-900">
                  <tr>
                    <th className="px-4 py-3 border-r border-slate-700">날짜</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">당일 노출(건)</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">기간 누적 노출</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">
                      환산기간({config.scoringPeriodDays === 0 ? '전체' : `${config.scoringPeriodDays}일`}) 노출
                    </th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">페이지 점수</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">노출 점수</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">웹경쟁력 점수</th>
                    <th className="px-3 py-3 text-center border-r border-slate-700">전일 대비</th>
                    <th className="px-3 py-3 text-center border-r border-slate-700">등급</th>
                    <th className="px-3 py-3 text-center">당일 노출 글</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {[...activeDailyTableInfo.points].reverse().map((pt) => (
                    <tr key={pt.date} className="hover:bg-neutral-50 transition-colors">
                      <td className="px-4 py-2.5 font-mono tabular-nums font-semibold text-slate-900 border-r border-slate-100">
                        <span>{pt.date}</span>
                        {pt.isMeasuredSnapshot && (
                          <span className="ml-1.5 text-[10px] font-sans font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1 py-0.5 rounded">
                            실측
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums border-r border-slate-100">
                        <span className={pt.postCount > 0 ? 'font-bold text-slate-900' : 'text-gray-600'}>
                          {pt.postCount}건
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-gray-700 border-r border-slate-100">
                        {pt.cumulativeCount}건
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-gray-700 border-r border-slate-100">
                        {pt.windowExposureCount}건
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-gray-700 border-r border-slate-100">
                        {pt.pageScore}점
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-gray-700 border-r border-slate-100">
                        {pt.activityScore}점
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-brand-700 border-r border-slate-100">
                        {pt.dailyScore}점
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono tabular-nums border-r border-slate-100">
                        {pt.scoreDelta === null ? (
                          <span className="text-gray-500">-</span>
                        ) : pt.scoreDelta > 0 ? (
                          <span className="font-semibold text-emerald-600">+{pt.scoreDelta}점</span>
                        ) : pt.scoreDelta < 0 ? (
                          <span className="font-semibold text-rose-600">{pt.scoreDelta}점</span>
                        ) : (
                          <span className="text-gray-600">0점</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center border-r border-slate-100">
                        {getGradeBadge(pt.grade)}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {pt.posts.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setDayPostsModal(pt)}
                            className="px-2 py-1 text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded cursor-pointer"
                          >
                            글 보기 ({pt.posts.length})
                          </button>
                        ) : (
                          <span className="text-gray-500">-</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* Tab 3: Saved Daily Snapshots */}
        {bottomTab === 'snapshots' && (
          snapshots.length === 0 ? (
            <div className="px-6 py-12 text-center text-[13px] text-gray-600">
              저장된 일일 스냅샷 기록이 없습니다. [경쟁력 지수 측정 및 오늘 기록] 실행 시 일자별로 누적 저장됩니다.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs whitespace-nowrap border-collapse">
                <thead className="bg-slate-800 text-white font-semibold border-b border-slate-900">
                  <tr>
                    <th className="px-4 py-3 border-r border-slate-700">측정 기준일</th>
                    <th className="px-3 py-3 border-r border-slate-700">매장 키워드</th>
                    <th className="px-3 py-3 border-r border-slate-700">타겟 키워드</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">총 누적 노출</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">1P 매칭</th>
                    <th className="px-3 py-3 text-right border-r border-slate-700">측정 지수</th>
                    <th className="px-3 py-3 text-center border-r border-slate-700">등급</th>
                    <th className="px-3 py-3 text-center">관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {snapshots.map((s) => (
                    <tr key={s.id || s.dateKey} className="hover:bg-neutral-50">
                      <td className="px-4 py-2.5 font-mono tabular-nums font-semibold text-slate-900 border-r border-slate-100">
                        {s.dateKey}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 border-r border-slate-100 max-w-[180px] truncate" title={s.storeKeywords.join(', ')}>
                        {s.storeKeywords.join(', ') || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 border-r border-slate-100 max-w-[200px] truncate" title={s.targetKeywords.join(', ')}>
                        {s.targetKeywords.join(', ') || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 border-r border-slate-100">
                        {s.totalAllTimeExposure.toLocaleString()}건
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 font-semibold border-r border-slate-100">
                        {s.page1TotalCount}건
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-brand-700 border-r border-slate-100">
                        {s.overallScore}점
                      </td>
                      <td className="px-3 py-2.5 text-center border-r border-slate-100">
                        {getGradeBadge(s.grade)}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setLiveMeasurement(s);
                              onShowNotice('불러오기 완료', `${s.dateKey} 측정 스냅샷을 화면에 불러왔습니다.`, 'info');
                            }}
                            className="px-2 py-1 text-[11px] font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 rounded cursor-pointer"
                          >
                            보기
                          </button>
                          {s.id && (
                            <button
                              type="button"
                              onClick={() => s.id && onDeleteSnapshot(s.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                              title="스냅샷 삭제"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      {/* Keyword Matched Posts Modal */}
      {keywordPostsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          onClick={() => setKeywordPostsModal(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-xl overflow-hidden flex flex-col max-h-[82vh] border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-brand-600" />
                  <span>[{keywordPostsModal.keyword}] 매장 연관 노출 글</span>
                </h2>
                <p className="mt-1 text-[13px] text-gray-600 tabular-nums">
                  스캔 {keywordPostsModal.totalScanned}건 중 {keywordPostsModal.totalMatched}건 노출 · 최고{' '}
                  {keywordPostsModal.bestRank ? `${keywordPostsModal.bestRank}위 (${keywordPostsModal.bestPage}P)` : '미노출'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setKeywordPostsModal(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-neutral-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto custom-scrollbar divide-y divide-slate-100">
              {keywordPostsModal.matchedPosts.map((mp, idx) => (
                <a
                  key={`${mp.url}-${idx}`}
                  href={mp.url}
                  target="_blank"
                  rel="noreferrer"
                  className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3 group"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-gray-600">
                      <span className="font-bold text-brand-700">{mp.rank}위 ({mp.page}P)</span>
                      <span>·</span>
                      <span>{mp.blogName}</span>
                      {mp.publishDate && (
                        <>
                          <span>·</span>
                          <span>{mp.publishDate}</span>
                        </>
                      )}
                      {mp.matchedStoreKeywords && mp.matchedStoreKeywords.length > 0 && (
                        <span className="font-sans font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded text-[10px]">
                          {mp.matchedStoreKeywords.join(', ')}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[13px] font-semibold text-slate-800 group-hover:text-brand-600 group-hover:underline break-words">
                      {mp.title}
                    </div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-gray-500 group-hover:text-brand-600 shrink-0 mt-1" />
                </a>
              ))}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-white flex justify-end">
              <button
                type="button"
                onClick={() => setKeywordPostsModal(null)}
                className="h-8 px-4 bg-white hover:bg-neutral-100 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Daily Posts Modal */}
      {dayPostsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          onClick={() => setDayPostsModal(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-xl overflow-hidden flex flex-col max-h-[82vh] border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-amber-600" />
                  <span className="font-mono">{dayPostsModal.date}</span>
                  <span>매장연관성 노출 글</span>
                </h2>
                <p className="mt-1 text-[13px] text-gray-600 tabular-nums">
                  당일 노출 {dayPostsModal.postCount}건 · 웹경쟁력 {dayPostsModal.dailyScore}점 ({dayPostsModal.grade})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDayPostsModal(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-neutral-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto custom-scrollbar divide-y divide-slate-100">
              {dayPostsModal.posts.map((post, idx) => (
                <a
                  key={`${post.url}-${idx}`}
                  href={post.url}
                  target="_blank"
                  rel="noreferrer"
                  className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3 group"
                >
                  <div className="min-w-0">
                    <div className="text-xs text-gray-600">
                      <span className="font-semibold text-amber-800">{post.keyword}</span>
                      <span> · {post.blogName}</span>
                    </div>
                    <div className="mt-0.5 text-[13px] font-semibold text-slate-800 group-hover:text-brand-600 group-hover:underline break-words">
                      {post.title}
                    </div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-gray-500 group-hover:text-brand-600 shrink-0 mt-1" />
                </a>
              ))}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-white flex justify-end">
              <button
                type="button"
                onClick={() => setDayPostsModal(null)}
                className="h-8 px-4 bg-white hover:bg-neutral-100 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scoring & Grade Rules Modal */}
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
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-brand-600" />
                <span>경쟁력 등급 / 점수 환산 기준 (실시간 반영)</span>
              </h2>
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
              <div>
                <div className="text-[13px] font-semibold text-slate-800 mb-2">
                  점수 환산 배점 ({hasTargetKeywords ? '페이지 점수 60점 + 기간 노출 40점 = 100점' : '기간 노출 100점'})
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">1P 노출(점)</label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={config.weights.page1Weight}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          weights: { ...config.weights, page1Weight: Number(e.target.value) || 0 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">2P 노출(점)</label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={config.weights.page2Weight}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          weights: { ...config.weights, page2Weight: Number(e.target.value) || 0 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">3P+ 노출(점)</label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={config.weights.page3PlusWeight}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          weights: { ...config.weights, page3PlusWeight: Number(e.target.value) || 0 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">기간 글 1건(점)</label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={config.weights.dailyPostWeight}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          weights: { ...config.weights, dailyPostWeight: Number(e.target.value) || 0 }
                        })
                      }
                      className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200/80">
                <div className="text-[13px] font-semibold text-slate-800 mb-2">등급 환산 커트라인 (이상)</div>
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
                      className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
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
                      className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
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
                      className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">C등급</label>
                    <div className="h-9 px-2.5 text-xs font-mono tabular-nums bg-neutral-100 border border-slate-200 rounded-lg flex items-center text-gray-600">
                      &lt; {config.gradeThresholds.bMin}
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-neutral-50 border border-slate-200 text-[13px] text-gray-600 leading-relaxed">
                설정 값을 바꾸면 아래 선도표의 일별 점수와 등급이 즉시 재계산되며 Firebase 클라우드에 자동 동기화됩니다.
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
