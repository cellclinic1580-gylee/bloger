import React, { useEffect, useMemo, useState, useCallback } from 'react';
import axios from 'axios';
import {
  Search,
  Loader2,
  History,
  FileSpreadsheet,
  Store,
  Mail,
  ArrowRight,
  RotateCcw,
  FolderOpen,
  Download,
  Plus,
  Pin,
  PinOff,
  SlidersHorizontal,
  Send,
  Activity,
  AlertCircle,
  CheckCircle2,
  X,
  TrendingUp,
  ExternalLink,
  RefreshCw,
  Reply,
  ShieldCheck,
  MapPin
} from 'lucide-react';
import {
  BlogResult,
  CompetitivenessScoreConfig,
  DbExcelRow,
  EmailTemplate,
  KeywordSummary,
  SearchHistoryItem,
  WebCompetitivenessSnapshot,
  WorkspaceView
} from '../types';
import { SavedSearch } from '../db';
import type { User } from 'firebase/auth';
import {
  fetchGmailOutreachStats,
  GmailOutreachAuthError,
  GmailOutreachStats,
  OutreachThreadSummary
} from '../gmailOutreach';
import blogInspectorMascot from '../assets/images/blog_inspector_mascot_1795351287207.jpg';

interface HomeDashboardProps {
  keyword: string;
  setKeyword: (val: string) => void;
  device: 'PC' | 'Mobile';
  setDevice: (val: 'PC' | 'Mobile') => void;
  searchTab: 'VIEW' | '통합검색';
  setSearchTab: (val: 'VIEW' | '통합검색') => void;
  limit: number;
  setLimit: (val: number) => void;
  useAiAnalysis: boolean;
  setUseAiAnalysis: (val: boolean) => void;
  loading: boolean;
  currentResults: BlogResult[];
  searchHistory: SearchHistoryItem[];
  savedSearchesList: SavedSearch[];
  allDbRows: DbExcelRow[];
  contactHistorySet: Set<string>;
  contactHistoryThreadIds?: Set<string>;
  storeKeyword: string;
  storePlaceUrls?: Record<string, string>;
  activeTemplateName: string;
  emailTemplates?: EmailTemplate[];
  user: User | null;
  token: string | null;
  isConnectingGmail?: boolean;
  gmailSyncNonce?: number;
  cachedGmailOutreachStats?: GmailOutreachStats | null;
  trackedKeywords: string[];
  latestCompetitivenessScore?: number | null;
  latestCompetitivenessGrade?: string | null;
  competitivenessConfig?: CompetitivenessScoreConfig;
  competitivenessSnapshots?: WebCompetitivenessSnapshot[];
  latestPlaceScore?: number | null;
  latestPlaceGrade?: string | null;
  onAddTrackedKeyword: (kw: string) => void;
  onRemoveTrackedKeyword: (kw: string) => void;
  onStartNewSearch: (
    targetKeyword: string,
    targetDevice: 'PC' | 'Mobile',
    targetTab: 'VIEW' | '통합검색',
    targetLimit: number,
    targetAi: boolean
  ) => void;
  onLoadHistoryResults: (item: SearchHistoryItem) => void;
  onNavigateView: (view: WorkspaceView) => void;
  onOpenEmailSettings: () => void;
  onConnectGmail?: () => Promise<any> | void;
  onGmailTokenExpired?: () => Promise<string | null> | void;
  onSaveGmailOutreachCache?: (stats: GmailOutreachStats) => void;
  onOpenStoreRelevance: () => void;
  onExportDbExcel: () => void;
  userReadEmailSet?: Set<string>;
  onToggleReadStatus?: (key: string) => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  keyword,
  setKeyword,
  device,
  setDevice,
  searchTab,
  setSearchTab,
  limit,
  setLimit,
  useAiAnalysis,
  setUseAiAnalysis,
  loading,
  currentResults,
  searchHistory,
  savedSearchesList,
  allDbRows,
  contactHistorySet,
  contactHistoryThreadIds = new Set<string>(),
  storeKeyword,
  storePlaceUrls = {},
  activeTemplateName,
  emailTemplates = [],
  user,
  token,
  isConnectingGmail = false,
  gmailSyncNonce = 0,
  cachedGmailOutreachStats = null,
  trackedKeywords,
  latestCompetitivenessScore,
  latestCompetitivenessGrade,
  competitivenessConfig,
  competitivenessSnapshots = [],
  latestPlaceScore,
  latestPlaceGrade,
  onAddTrackedKeyword,
  onRemoveTrackedKeyword,
  onStartNewSearch,
  onLoadHistoryResults,
  onNavigateView,
  onOpenEmailSettings,
  onConnectGmail,
  onGmailTokenExpired,
  onSaveGmailOutreachCache,
  onOpenStoreRelevance,
  onExportDbExcel,
  userReadEmailSet = new Set<string>(),
  onToggleReadStatus
}) => {
  const [newTrackedInput, setNewTrackedInput] = useState('');
  const [keywordTableFilter, setKeywordTableFilter] = useState('');
  const [gmailOutreachStats, setGmailOutreachStats] = useState<GmailOutreachStats | null>(
    cachedGmailOutreachStats
  );
  const [isSyncingGmail, setIsSyncingGmail] = useState(false);
  const [gmailSyncError, setGmailSyncError] = useState<string>('');
  const [gmailNeedsScopeRefresh, setGmailNeedsScopeRefresh] = useState(false);
  const [manualGmailRefreshCount, setManualGmailRefreshCount] = useState(0);
  const [showOutreachModal, setShowOutreachModal] = useState(false);
  const [outreachModalTab, setOutreachModalTab] = useState<'ALL' | 'REPLIED' | 'READ' | 'UNREAD' | 'WAITING'>('ALL');
  const [strictBloggerOnly, setStrictBloggerOnly] = useState(false);
  const authRecoveryTokenRef = React.useRef<string>('');

  const handleLauncherSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyword.trim()) return;
    onStartNewSearch(keyword.trim(), device, searchTab, limit, useAiAnalysis);
  };

  const handleAddTrackedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTrackedInput.trim();
    if (!trimmed) return;
    onAddTrackedKeyword(trimmed);
    setNewTrackedInput('');
  };

  const formatShortDate = (ts?: string) => {
    if (!ts) return '-';
    try {
      const d = new Date(ts);
      if (isNaN(d.getTime())) return ts;
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${mm}.${dd} ${hh}:${min}`;
    } catch {
      return ts;
    }
  };

  const formatFullDateTime = (ts?: string) => {
    if (!ts) return '-';
    try {
      const d = new Date(ts);
      if (isNaN(d.getTime())) return ts;
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
    } catch {
      return ts;
    }
  };

  const formatCriteriaText = (item: Pick<SearchHistoryItem, 'searchTab' | 'device'>) => {
    if (item.searchTab === 'VIEW') return 'VIEW 탭';
    if (item.device === 'Mobile') return '모바일 기준';
    return 'PC 기준';
  };

  // Aggregate real KPI figures from history & DB
  const kpiStats = useMemo(() => {
    const sCountDb = allDbRows.filter((r) => (r.grade || '').startsWith('S')).length;
    const aCountDb = allDbRows.filter((r) => (r.grade || '').startsWith('A')).length;

    // Also count unique blogs discovered across history if DB is empty
    const uniqueBlogMap = new Map<string, BlogResult>();
    allDbRows.forEach((r) => {
      if (r.username) uniqueBlogMap.set(r.username, r);
    });
    searchHistory.forEach((h) => {
      (h.results || []).forEach((r) => {
        if (r.username && !uniqueBlogMap.has(r.username)) {
          uniqueBlogMap.set(r.username, r);
        }
      });
    });

    const uniqueBlogs = Array.from(uniqueBlogMap.values());
    const uniqueS = uniqueBlogs.filter((r) => (r.grade || '').startsWith('S')).length;
    const uniqueA = uniqueBlogs.filter((r) => (r.grade || '').startsWith('A')).length;

    const latestRun = searchHistory[0];
    const uniqueKeywordsCount = new Set([
      ...trackedKeywords,
      ...searchHistory.map((h) => h.keyword),
      ...savedSearchesList.map((s) => s.keyword)
    ]).size;

    return {
      totalRuns: searchHistory.length,
      latestRun,
      latestRunText: latestRun ? `최근: ${latestRun.keyword} (${formatShortDate(latestRun.timestamp)})` : '아직 실행 기록 없음',
      totalDbRows: allDbRows.length,
      totalDbSessions: savedSearchesList.length,
      uniqueS,
      uniqueA,
      dbGradeSummary: `DB 내 S ${sCountDb} · A ${aCountDb}`,
      emailedCount: contactHistorySet.size,
      uniqueKeywordsCount
    };
  }, [allDbRows, savedSearchesList, searchHistory, contactHistorySet, trackedKeywords]);

  // Known blogger emails & outreach keywords for accurate Gmail thread filtering
  const knownOutreachEmails = useMemo(() => {
    const emails = new Set<string>();
    contactHistorySet.forEach((v) => {
      if (v && v.includes('@')) emails.add(v.trim().toLowerCase());
    });
    allDbRows.forEach((r) => {
      if (r.sent_email && r.sent_email.includes('@')) emails.add(r.sent_email.trim().toLowerCase());
      if (r.is_sent && r.contact && r.contact.includes('@')) emails.add(r.contact.trim().toLowerCase());
    });
    searchHistory.forEach((h) => {
      (h.results || []).forEach((r) => {
        if (r.sent_email && r.sent_email.includes('@')) emails.add(r.sent_email.trim().toLowerCase());
        if (r.is_sent && r.contact && r.contact.includes('@')) emails.add(r.contact.trim().toLowerCase());
      });
    });
    return emails;
  }, [contactHistorySet, allDbRows, searchHistory]);

  const extraOutreachKeywords = useMemo(() => {
    const words = new Set<string>();
    storeKeyword
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .forEach((s) => words.add(s));
    emailTemplates.forEach((t) => {
      const cleanedSubject = (t.subject || '').replace(/\{[^}]+\}/g, ' ');
      cleanedSubject
        .split(/[\s,.\[\]()!?:;]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 2 && w !== '안녕하세요' && w !== '감사합니다' && w !== '연락드립니다')
        .forEach((w) => words.add(w));
    });
    return Array.from(words).slice(0, 30);
  }, [storeKeyword, emailTemplates]);

  const cachedGmailOutreachRef = React.useRef<GmailOutreachStats | null>(cachedGmailOutreachStats);
  cachedGmailOutreachRef.current = cachedGmailOutreachStats;

  // Hydrate outreach stats from Firestore cache immediately in new tabs/windows
  useEffect(() => {
    if (!user?.email || !cachedGmailOutreachStats) return;
    setGmailOutreachStats((prev) => {
      if (!prev) return cachedGmailOutreachStats;
      if ((prev.threads?.length ?? 0) === 0 && (cachedGmailOutreachStats.threads?.length ?? 0) > 0) {
        return cachedGmailOutreachStats;
      }
      const prevMs = Date.parse(prev.lastSyncedAt || '') || 0;
      const cacheMs = Date.parse(cachedGmailOutreachStats.lastSyncedAt || '') || 0;
      return cacheMs > prevMs ? cachedGmailOutreachStats : prev;
    });
  }, [user?.email, cachedGmailOutreachStats]);

  useEffect(() => {
    if (!user?.email) {
      setGmailOutreachStats(null);
      setGmailSyncError('');
      setGmailNeedsScopeRefresh(false);
      authRecoveryTokenRef.current = '';
      return;
    }

    if (!token) {
      // Preserve live/cached stats across new tabs until OAuth token is synced
      setGmailOutreachStats((prev) => {
        if (prev && (prev.threads?.length ?? 0) > 0) return prev;
        if (cachedGmailOutreachRef.current) return cachedGmailOutreachRef.current;
        return (
          prev || {
            sentCount: kpiStats.emailedCount,
            repliedCount: 0,
            threads: [],
            filteredOutCount: 0,
            lastSyncedAt: new Date().toISOString()
          }
        );
      });
      setGmailSyncError('');
      setGmailNeedsScopeRefresh(false);
      return;
    }

    let cancelled = false;
    setIsSyncingGmail(true);
    setGmailSyncError('');
    setGmailNeedsScopeRefresh(false);

    fetchGmailOutreachStats({
      accessToken: token,
      userEmail: user.email,
      knownRecipientEmails: knownOutreachEmails,
      knownThreadIds: contactHistoryThreadIds,
      extraOutreachKeywords
    })
      .then((stats) => {
        if (cancelled) return;
        authRecoveryTokenRef.current = '';
        setGmailOutreachStats(stats);
        onSaveGmailOutreachCache?.(stats);
      })
      .catch(async (err: unknown) => {
        if (cancelled) return;
        console.warn('Gmail outreach stats fetch notice:', err);

        if (
          err instanceof GmailOutreachAuthError &&
          onGmailTokenExpired &&
          authRecoveryTokenRef.current !== token
        ) {
          authRecoveryTokenRef.current = token;
          const recovered = await onGmailTokenExpired();
          if (!cancelled && recovered) {
            // Parent updating `token` will re-trigger this effect automatically
            return;
          }
        }

        if (cancelled) return;
        // Never wipe previously fetched or Firestore-cached threads when a sync error occurs
        setGmailOutreachStats((prev) => {
          if (prev && ((prev.threads?.length ?? 0) > 0 || prev.sentCount > 0)) return prev;
          if (cachedGmailOutreachRef.current) return cachedGmailOutreachRef.current;
          return {
            sentCount: kpiStats.emailedCount,
            repliedCount: 0,
            threads: [],
            filteredOutCount: 0,
            lastSyncedAt: new Date().toISOString()
          };
        });
        if (err instanceof GmailOutreachAuthError) {
          setGmailNeedsScopeRefresh(true);
          setGmailSyncError(err.message);
        } else {
          setGmailSyncError(err instanceof Error ? err.message : 'Gmail 응답 내역 조회에 실패했습니다.');
        }
      })
      .finally(() => {
        if (!cancelled) setIsSyncingGmail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    token,
    user?.email,
    knownOutreachEmails,
    contactHistoryThreadIds,
    extraOutreachKeywords,
    gmailSyncNonce,
    manualGmailRefreshCount,
    kpiStats.emailedCount
  ]);

  const modalScopedThreads = useMemo(() => {
    const all = gmailOutreachStats?.threads || [];
    if (!strictBloggerOnly) return all;
    return all.filter((t) => t.matchReason === 'app-thread' || t.matchReason === 'known-blogger');
  }, [gmailOutreachStats, strictBloggerOnly]);

  const isThreadRead = useCallback(
    (t: OutreachThreadSummary) => {
      if (t.hasReply) return true;
      const cleanEmail = (t.recipientEmail || '').trim().toLowerCase();
      const match = cleanEmail.match(/^([^@]+)@naver\.com$/);
      const uKey = match ? match[1] : '';
      return Boolean(
        (cleanEmail && userReadEmailSet?.has(cleanEmail)) ||
        (uKey && userReadEmailSet?.has(uKey))
      );
    },
    [userReadEmailSet]
  );

  const outreachCounts = useMemo(() => {
    const sentCount = gmailOutreachStats ? gmailOutreachStats.sentCount : kpiStats.emailedCount;
    const receivedCount = gmailOutreachStats?.repliedCount ?? 0;
    const threads = gmailOutreachStats?.threads || [];

    let readCount = 0;
    if (threads.length > 0) {
      readCount = threads.filter((t) => isThreadRead(t)).length;
    } else {
      const checkedKeys = new Set<string>();
      allDbRows.forEach((r) => {
        const uKey = (r.username || '').trim().toLowerCase();
        const cKey = (r.contact && r.contact.includes('@') ? r.contact : '').trim().toLowerCase();
        if ((uKey && userReadEmailSet?.has(uKey)) || (cKey && userReadEmailSet?.has(cKey))) {
          const key = uKey || cKey;
          if (!checkedKeys.has(key)) {
            checkedKeys.add(key);
            readCount++;
          }
        }
      });
      readCount = Math.max(readCount, receivedCount);
    }

    readCount = Math.min(sentCount, Math.max(receivedCount, readCount));
    const unreadCount = Math.max(0, sentCount - readCount);

    return {
      sentCount,
      receivedCount,
      readCount,
      unreadCount
    };
  }, [gmailOutreachStats, kpiStats.emailedCount, userReadEmailSet, allDbRows, isThreadRead]);

  const modalVisibleThreads = useMemo(() => {
    if (outreachModalTab === 'REPLIED') return modalScopedThreads.filter((t) => t.hasReply);
    if (outreachModalTab === 'READ') return modalScopedThreads.filter((t) => isThreadRead(t));
    if (outreachModalTab === 'UNREAD') return modalScopedThreads.filter((t) => !isThreadRead(t));
    if (outreachModalTab === 'WAITING') return modalScopedThreads.filter((t) => !t.hasReply);
    return modalScopedThreads;
  }, [modalScopedThreads, outreachModalTab, isThreadRead]);

  // Live all-time Naver blog post counts & Place review counts per store keyword
  const [liveAllTimeCounts, setLiveAllTimeCounts] = useState<Record<string, number>>({});
  const [livePlaceStats, setLivePlaceStats] = useState<
    Record<
      string,
      {
        placeId: string;
        placeName: string;
        visitorReviews: number;
        blogReviews: number;
        totalReviews: number;
      }
    >
  >({});
  const [isLoadingStoreExposure, setIsLoadingStoreExposure] = useState(false);

  const storeKeywordsList = useMemo(() => {
    const parsedFromSetting = storeKeyword
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const latestSnapshot = competitivenessSnapshots[0] || null;
    return Array.from(
      new Set([
        ...(competitivenessConfig?.storeKeywords || []),
        ...parsedFromSetting,
        ...(latestSnapshot?.storeKeywords || [])
      ])
    );
  }, [storeKeyword, competitivenessConfig?.storeKeywords, competitivenessSnapshots]);

  const storeLookupKey = useMemo(
    () =>
      JSON.stringify({
        kws: storeKeywordsList,
        urls: storeKeywordsList.map((k) => [k, (storePlaceUrls[k] || '').trim()])
      }),
    [storeKeywordsList, storePlaceUrls]
  );

  useEffect(() => {
    if (storeKeywordsList.length === 0) {
      setLiveAllTimeCounts({});
      setLivePlaceStats({});
      setIsLoadingStoreExposure(false);
      return;
    }

    let cancelled = false;
    setIsLoadingStoreExposure(true);

    axios
      .post('/api/store-keyword-exposure', {
        storeKeywords: storeKeywordsList,
        storePlaceUrls
      })
      .then((res) => {
        if (cancelled) return;
        const counts = res.data?.counts;
        if (counts && typeof counts === 'object') {
          setLiveAllTimeCounts(counts);
        }
        const pStats = res.data?.placeStats;
        if (pStats && typeof pStats === 'object') {
          setLivePlaceStats(pStats);
        }
      })
      .catch((err) => {
        console.warn('Failed fetching all-time store keyword exposure:', err?.message || err);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingStoreExposure(false);
      });

    return () => {
      cancelled = true;
    };
  }, [storeLookupKey]);

  const storeKeywordStats = useMemo(() => {
    const latestSnapshot = competitivenessSnapshots[0] || null;
    const savedMap = latestSnapshot?.allTimeByKeyword || {};

    const items = storeKeywordsList.map((skw) => {
      const liveVal = liveAllTimeCounts[skw];
      const savedVal = savedMap[skw];
      const blogCount =
        typeof liveVal === 'number'
          ? liveVal
          : typeof savedVal === 'number'
          ? savedVal
          : null;
      const placeUrl = (storePlaceUrls[skw] || '').trim();
      const placeStats = placeUrl ? livePlaceStats[skw] || null : null;
      return { keyword: skw, blogCount, placeUrl, placeStats };
    });

    const knownBlogCounts = items.filter((it) => it.blogCount !== null);
    const totalBlog = knownBlogCounts.reduce((sum, it) => sum + (it.blogCount || 0), 0);
    const knownPlaceStats = items.filter((it) => it.placeStats !== null);
    const totalReviews = knownPlaceStats.reduce((sum, it) => sum + (it.placeStats?.totalReviews || 0), 0);
    const hasAnyPlaceUrl = items.some((it) => Boolean(it.placeUrl));

    return {
      items,
      totalBlog,
      totalReviews,
      hasAnyBlogCount: knownBlogCounts.length > 0,
      hasAnyPlaceUrl,
      hasAnyPlaceStats: knownPlaceStats.length > 0,
      isLoading: isLoadingStoreExposure && knownBlogCounts.length === 0
    };
  }, [
    storeKeywordsList,
    storePlaceUrls,
    liveAllTimeCounts,
    livePlaceStats,
    competitivenessSnapshots,
    isLoadingStoreExposure
  ]);

  // Aggregate keyword intelligence combining trackedKeywords + searchHistory + savedSearchesList
  const keywordSummaries: KeywordSummary[] = useMemo(() => {
    const map = new Map<string, KeywordSummary>();

    const ensureEntry = (kw: string): KeywordSummary => {
      const existing = map.get(kw);
      if (existing) return existing;
      const created: KeywordSummary = {
        keyword: kw,
        isPinned: trackedKeywords.includes(kw),
        runCount: 0,
        lastDevice: 'PC',
        lastSearchTab: 'VIEW',
        lastLimit: 50,
        lastUseAi: true,
        totalDiscovered: 0,
        sGradeCount: 0,
        aGradeCount: 0,
        avgScore: null,
        emailedCount: 0,
        isSavedInDb: false
      };
      map.set(kw, created);
      return created;
    };

    trackedKeywords.forEach((kw) => {
      if (kw.trim()) ensureEntry(kw.trim());
    });

    // History is ordered most recent first
    searchHistory.forEach((item) => {
      const kw = item.keyword?.trim();
      if (!kw) return;
      const entry = ensureEntry(kw);
      entry.runCount += 1;

      if (!entry.lastTimestamp || new Date(item.timestamp) > new Date(entry.lastTimestamp)) {
        entry.lastTimestamp = item.timestamp;
        entry.lastDevice = item.device;
        entry.lastSearchTab = item.searchTab;
        entry.lastLimit = item.limit;
        entry.lastUseAi = item.useAiAnalysis;
        entry.latestHistoryItem = item;
      }
    });

    // Compute metrics from the latest history results or saved DB results per keyword
    map.forEach((entry, kw) => {
      const dbBatchesForKw = savedSearchesList.filter((s) => s.keyword?.trim() === kw);
      if (dbBatchesForKw.length > 0) {
        entry.isSavedInDb = true;
      }

      const sourceResults =
        entry.latestHistoryItem?.results && entry.latestHistoryItem.results.length > 0
          ? entry.latestHistoryItem.results
          : dbBatchesForKw[0]?.results || [];

      if (sourceResults.length > 0) {
        entry.totalDiscovered = sourceResults.length;
        entry.sGradeCount = sourceResults.filter((r) => (r.grade || '').startsWith('S')).length;
        entry.aGradeCount = sourceResults.filter((r) => (r.grade || '').startsWith('A')).length;
        const scores = sourceResults.map((r) => r.total_score || 0).filter((s) => s > 0);
        entry.avgScore = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
        entry.emailedCount = sourceResults.filter(
          (r) =>
            r.is_sent ||
            (r.username && contactHistorySet.has(r.username)) ||
            (r.contact && r.contact !== '정보 없음' && contactHistorySet.has(r.contact))
        ).length;
      } else if (entry.latestHistoryItem) {
        entry.totalDiscovered = entry.latestHistoryItem.resultsCount || 0;
      }
    });

    const list = Array.from(map.values());
    list.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      const tA = a.lastTimestamp ? new Date(a.lastTimestamp).getTime() : 0;
      const tB = b.lastTimestamp ? new Date(b.lastTimestamp).getTime() : 0;
      return tB - tA;
    });

    const q = keywordTableFilter.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) => item.keyword.toLowerCase().includes(q));
  }, [trackedKeywords, searchHistory, savedSearchesList, contactHistorySet, keywordTableFilter]);

  const parsedStoreKeywords = useMemo(
    () =>
      storeKeyword
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    [storeKeyword]
  );

  return (
    <div className="space-y-6">
      {/* 1. Hero Focal Anchor: New Inspection Launcher */}
      <section className="bg-white border border-blue-600 shadow-xs rounded-xl p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center gap-5 lg:gap-7">
          {/* Cute Mascot Character Introducing New Blog Index Inspection */}
          <div className="shrink-0 flex flex-col items-center justify-center md:w-44 lg:w-48 select-none">
            <div className="relative mb-1.5 px-3 py-1.5 bg-brand-50 border border-brand-200 rounded-xl text-xs font-semibold text-brand-800 text-center shadow-2xs whitespace-nowrap">
              <span>지수 검사, 여기서 시작해요!</span>
              <span
                aria-hidden="true"
                className="absolute left-1/2 -bottom-1.5 -translate-x-1/2 w-2.5 h-2.5 bg-brand-50 border-r border-b border-brand-200 rotate-45"
              />
            </div>
            <img
              src={blogInspectorMascot}
              alt="새 블로그 지수 검사 시작을 소개하는 귀여운 캐릭터"
              referrerPolicy="no-referrer"
              className="w-32 h-32 sm:w-36 sm:h-36 lg:w-40 lg:h-40 object-contain mix-blend-multiply"
            />
          </div>

          <div className="flex-1 min-w-0 w-full">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight" style={{ textWrap: 'balance' }}>
                  새 블로그 지수 검사 시작
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  네이버 검색 상위 블로그를 수집해 상위노출(50) · 적합도(30) · 퀄리티(20) 100점 지수와 연락처를 즉시 분석합니다.
                </p>
              </div>
              {currentResults.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigateView('workspace')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>현재 분석 결과 {currentResults.length}건 열기</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <form onSubmit={handleLauncherSubmit} className="space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="분석할 키워드를 입력하세요 (예: 강남역 피부관리, 성수동 카페)"
                    className="w-full h-11 pl-10 pr-4 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600 transition-colors"
                    required
                  />
                </div>

                {/* 수집 수량 (키워드 입력칸과 분석 및 진단 시작 버튼 사이) */}
                <label className="inline-flex items-center gap-1.5 px-3 h-11 bg-slate-50 border border-slate-300 rounded-lg text-slate-700 font-medium whitespace-nowrap shrink-0 text-xs sm:text-sm">
                  <span className="font-semibold text-slate-700">수집 수량:</span>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={limit}
                    onChange={(e) => setLimit(Number(e.target.value))}
                    className="w-16 sm:w-20 h-8 px-2 bg-white border border-slate-300 rounded-md text-xs sm:text-sm font-semibold text-slate-800 text-center tabular-nums focus:outline-none focus:border-brand-600"
                  />
                </label>

                <button
                  type="submit"
                  disabled={loading || !keyword.trim()}
                  className="h-11 px-6 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-600 disabled:text-white disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>분석 진행 중...</span>
                    </>
                  ) : (
                    <>
                      <Search className="w-4 h-4" />
                      <span>분석 및 진단 시작</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4 text-[13px] sm:text-sm text-slate-700">
                  <label className="inline-flex items-center gap-2">
                    <span className="font-medium text-gray-700">검색 기준</span>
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
                      className="h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-[13px] sm:text-sm font-medium text-slate-800 focus:outline-none focus:border-brand-600 cursor-pointer"
                    >
                      <option value="PC">PC 기준</option>
                      <option value="VIEW">VIEW 탭</option>
                      <option value="Mobile">모바일 기준</option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={useAiAnalysis}
                      onChange={(e) => setUseAiAnalysis(e.target.checked)}
                      className="w-4 h-4 accent-brand-600 rounded border-slate-300 focus:ring-brand-500"
                    />
                    <span className="font-medium text-slate-700">AI 심층분석</span>
                  </label>
                </div>

                {trackedKeywords.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
                    <span className="text-gray-600 font-medium mr-1">고정 키워드:</span>
                    {trackedKeywords.slice(0, 5).map((tk) => (
                      <button
                        key={tk}
                        type="button"
                        onClick={() => setKeyword(tk)}
                        className="px-2.5 py-1 bg-neutral-100 hover:bg-brand-50 hover:text-brand-700 text-slate-700 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {tk}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </form>
          </div>
        </div>
      </section>

      {/* 2. Unified Workspace KPI Box (Merged Runs+Latest | Wide Store Blog & Review | Email) */}
      <section className="bg-white border border-blue-600 shadow-xs rounded-xl overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-12">
          {/* 1. 총 검사 횟수 · 최신 검색 통합 */}
          <button
            type="button"
            onClick={() =>
              kpiStats.latestRun && kpiStats.latestRun.results && kpiStats.latestRun.results.length > 0
                ? onLoadHistoryResults(kpiStats.latestRun)
                : onNavigateView('history')
            }
            className="order-1 col-span-1 lg:col-span-3 text-left p-4 sm:px-5 sm:py-4 border-b border-r lg:border-b-0 border-slate-200 hover:bg-neutral-50 transition-colors cursor-pointer min-w-0 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-gray-600 truncate">
                총 검사 횟수 · 최신 검색
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 min-w-0">
              <span className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums shrink-0">
                {kpiStats.totalRuns}
                <span className="text-[13px] sm:text-sm font-medium text-gray-600 ml-0.5">회</span>
              </span>
              <span className="text-slate-300 text-sm shrink-0" aria-hidden="true">
                |
              </span>
              <span
                className={`text-sm sm:text-base font-bold truncate ${
                  kpiStats.latestRun ? 'text-slate-800' : 'text-gray-600'
                }`}
                title={kpiStats.latestRun?.keyword || undefined}
              >
                {kpiStats.latestRun ? kpiStats.latestRun.keyword : '기록 없음'}
              </span>
            </div>
            <div className="mt-1.5 text-[13px] text-gray-600 tabular-nums truncate">
              {kpiStats.latestRun
                ? `최신 검사일 ${formatFullDateTime(kpiStats.latestRun.timestamp)}`
                : '아직 검사 기록 없음'}
            </div>
          </button>

          {/* 2. 매장별 네이버 블로그 글 수 / 플레이스 리뷰 수 (좌우폭 확대: 6/12열) */}
          <button
            type="button"
            onClick={() =>
              storeKeywordStats.items.length === 0 || !storeKeywordStats.hasAnyPlaceUrl
                ? onOpenStoreRelevance()
                : onNavigateView('web-competitiveness')
            }
            className="order-3 lg:order-2 col-span-2 lg:col-span-6 text-left p-4 sm:px-5 sm:py-4 lg:border-r border-slate-200 hover:bg-neutral-50 transition-colors cursor-pointer min-w-0 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-gray-600 truncate">
                매장별 블로그 · 리뷰
              </span>
              {storeKeywordStats.items.length > 1 && storeKeywordStats.hasAnyBlogCount && (
                <span className="text-[13px] font-semibold text-brand-700 tabular-nums shrink-0">
                  전체 글 {storeKeywordStats.totalBlog.toLocaleString()}건
                  {storeKeywordStats.hasAnyPlaceStats
                    ? ` · 리뷰 ${storeKeywordStats.totalReviews.toLocaleString()}건`
                    : ''}
                </span>
              )}
            </div>

            {storeKeywordStats.items.length === 0 ? (
              <>
                <div className="mt-1.5 text-xl sm:text-2xl font-bold text-gray-600 tabular-nums">-</div>
                <div className="mt-1.5 text-[13px] text-gray-600 truncate">매장키워드 · 플레이스 설정하기</div>
              </>
            ) : storeKeywordStats.items.length === 1 ? (
              <>
                <div className="mt-1.5 grid grid-cols-2 sm:grid-cols-3 gap-4 items-baseline">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-gray-600">블로그 전체 글</div>
                    <div className="text-lg sm:text-xl font-bold text-slate-900 tabular-nums truncate">
                      {storeKeywordStats.items[0].blogCount !== null ? (
                        <>
                          {storeKeywordStats.items[0].blogCount.toLocaleString()}
                          <span className="text-[13px] font-medium text-gray-600 ml-0.5">건</span>
                        </>
                      ) : (
                        <span className="text-sm font-medium text-gray-600">조회 중</span>
                      )}
                    </div>
                  </div>
                  <div className="min-w-0 border-l border-slate-200 pl-4">
                    <div className="text-[13px] font-medium text-gray-600">지도 총 리뷰</div>
                    <div className="text-lg sm:text-xl font-bold text-brand-700 tabular-nums truncate">
                      {storeKeywordStats.items[0].placeStats ? (
                        <>
                          {storeKeywordStats.items[0].placeStats.totalReviews.toLocaleString()}
                          <span className="text-[13px] font-medium text-gray-600 ml-0.5">건</span>
                        </>
                      ) : storeKeywordStats.items[0].placeUrl ? (
                        <span className="text-sm font-medium text-gray-600">조회 중</span>
                      ) : (
                        <span className="text-[13px] font-medium text-gray-600">미연결</span>
                      )}
                    </div>
                  </div>
                  {storeKeywordStats.items[0].placeStats && (
                    <div className="hidden sm:block min-w-0 border-l border-slate-200 pl-4">
                      <div className="text-[13px] font-medium text-gray-600">리뷰 세부 구성</div>
                      <div className="text-[13px] font-semibold text-gray-700 tabular-nums truncate mt-1">
                        방문자 {storeKeywordStats.items[0].placeStats.visitorReviews.toLocaleString()} · 블로그{' '}
                        {storeKeywordStats.items[0].placeStats.blogReviews.toLocaleString()}
                      </div>
                    </div>
                  )}
                </div>
                <div className="mt-1.5 text-[13px] text-gray-600 truncate tabular-nums">
                  {storeKeywordStats.items[0].keyword}
                  {storeKeywordStats.items[0].placeStats
                    ? ` · 방문자 ${storeKeywordStats.items[0].placeStats.visitorReviews.toLocaleString()} · 블로그 ${storeKeywordStats.items[0].placeStats.blogReviews.toLocaleString()}`
                    : ' · 플레이스 주소 등록 시 리뷰 표시'}
                </div>
              </>
            ) : (
              <>
                <div className="mt-2 space-y-1.5">
                  {storeKeywordStats.items.slice(0, 3).map((item) => (
                    <div key={item.keyword} className="flex items-center justify-between gap-4">
                      <span className="text-[13px] sm:text-sm font-semibold text-slate-800 truncate" title={item.keyword}>
                        {item.keyword}
                      </span>
                      <div className="flex items-center gap-2.5 text-[13px] tabular-nums shrink-0">
                        <span className="text-gray-600">
                          블로그 글{' '}
                          <strong className="text-sm sm:text-base font-bold text-slate-900">
                            {item.blogCount !== null ? `${item.blogCount.toLocaleString()}건` : '...'}
                          </strong>
                        </span>
                        <span className="text-slate-300" aria-hidden="true">|</span>
                        <span
                          className="text-gray-600"
                          title={
                            item.placeStats
                              ? `방문자 ${item.placeStats.visitorReviews} · 블로그리뷰 ${item.placeStats.blogReviews}`
                              : undefined
                          }
                        >
                          지도 리뷰{' '}
                          {item.placeUrl ? (
                            <>
                              <strong className="text-sm sm:text-base font-bold text-brand-700">
                                {item.placeStats ? `${item.placeStats.totalReviews.toLocaleString()}건` : '...'}
                              </strong>
                              {item.placeStats && (
                                <span className="hidden sm:inline text-[13px] text-gray-600 ml-1.5">
                                  (방문자 {item.placeStats.visitorReviews.toLocaleString()} · 블로그{' '}
                                  {item.placeStats.blogReviews.toLocaleString()})
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-[13px] text-gray-600">미연결</span>
                          )}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 text-[13px] text-gray-600 tabular-nums truncate">
                  {storeKeywordStats.items.length > 3
                    ? `외 ${storeKeywordStats.items.length - 3}개 · `
                    : ''}
                  {storeKeywordStats.hasAnyPlaceStats
                    ? '네이버 블로그 전체 글 · 플레이스 지도 리뷰'
                    : '클릭해 매장키워드별 플레이스 주소 설정'}
                </div>
              </>
            )}
          </button>

          {/* 3. 섭외 메일 발송 누적 · 수신 / 읽음 집계 */}
          <div className="order-2 lg:order-3 col-span-1 lg:col-span-3 p-4 sm:px-5 sm:py-4 border-b lg:border-b-0 border-slate-200 hover:bg-neutral-50 transition-colors min-w-0 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-gray-600 truncate">
                섭외 메일 발송 · 수신 / 읽음
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {user?.email && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!token || gmailNeedsScopeRefresh) {
                        onConnectGmail?.();
                      } else {
                        setManualGmailRefreshCount((c) => c + 1);
                      }
                    }}
                    disabled={isSyncingGmail || isConnectingGmail}
                    className="text-gray-600 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
                    title={
                      !token || gmailNeedsScopeRefresh
                        ? 'Gmail 실시간 연결 및 내역 동기화'
                        : 'Gmail 발송·수신·읽음 내역 새로고침'
                    }
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        isSyncingGmail || isConnectingGmail ? 'animate-spin text-brand-600' : ''
                      }`}
                    />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenEmailSettings}
                  className="text-[13px] font-medium text-gray-600 hover:text-slate-900 hover:underline underline-offset-2 shrink-0 whitespace-nowrap cursor-pointer"
                >
                  메일 설정
                </button>
              </div>
            </div>

            {user?.email ? (
              <>
                <button
                  type="button"
                  onClick={() => setShowOutreachModal(true)}
                  className="text-left mt-1.5 min-w-0 cursor-pointer group"
                  title="스팸·시스템 메일이 제외된 블로거 섭외 발송·수신·읽음 상세 보기"
                >
                  <div className="flex items-baseline gap-1.5 sm:gap-2 min-w-0 flex-wrap">
                    <span className="text-base sm:text-lg font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      발송 {outreachCounts.sentCount}
                      <span className="text-xs font-medium text-gray-500 ml-0.5">건</span>
                    </span>
                    <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
                    <span
                      className={`text-base sm:text-lg font-bold tabular-nums whitespace-nowrap ${
                        outreachCounts.receivedCount > 0 ? 'text-purple-700' : 'text-gray-500'
                      }`}
                      title={`블로거 답장 수신 ${outreachCounts.receivedCount}건`}
                    >
                      수신 {outreachCounts.receivedCount}
                      <span className="text-xs font-medium text-gray-500 ml-0.5">건</span>
                    </span>
                    <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
                    <span
                      className={`text-base sm:text-lg font-bold tabular-nums whitespace-nowrap ${
                        outreachCounts.readCount > 0 ? 'text-blue-700' : 'text-gray-500'
                      }`}
                      title={`메일 읽음(확인) ${outreachCounts.readCount}건`}
                    >
                      읽음 {outreachCounts.readCount}
                      <span className="text-xs font-medium text-gray-500 ml-0.5">건</span>
                    </span>
                    <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
                    <span
                      className="text-base sm:text-lg font-bold tabular-nums whitespace-nowrap text-slate-600"
                      title={`읽지않음 ${outreachCounts.unreadCount}건`}
                    >
                      읽지않음 {outreachCounts.unreadCount}
                      <span className="text-xs font-medium text-gray-500 ml-0.5">건</span>
                    </span>
                    {(isSyncingGmail || isConnectingGmail) && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 font-normal ml-0.5">
                        <Loader2 className="w-3 h-3 animate-spin text-brand-600" />
                        <span>동기화 중</span>
                      </span>
                    )}
                  </div>
                </button>
                <div className="mt-1.5 min-w-0 flex items-center justify-between gap-2">
                  {gmailNeedsScopeRefresh || gmailSyncError ? (
                    <>
                      <button
                        type="button"
                        disabled={isConnectingGmail}
                        onClick={() => (onConnectGmail ? onConnectGmail() : setManualGmailRefreshCount((c) => c + 1))}
                        className="text-[13px] text-amber-700 hover:text-amber-800 font-medium truncate cursor-pointer text-left inline-flex items-center gap-1.5 min-w-0"
                        title={gmailSyncError || 'Gmail 인증이 만료되었거나 권한 확인이 필요합니다. 클릭하여 즉시 재연결하세요.'}
                      >
                        <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">
                          {gmailNeedsScopeRefresh
                            ? 'Gmail 연결 끊김 · 클릭해 재연결'
                            : '동기화 오류 · 클릭해 재시도'}
                        </span>
                      </button>
                      {(gmailOutreachStats?.threads?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowOutreachModal(true)}
                          className="text-xs font-medium text-gray-600 hover:text-slate-900 hover:underline underline-offset-2 shrink-0 whitespace-nowrap cursor-pointer"
                        >
                          내역 보기
                        </button>
                      )}
                    </>
                  ) : !token ? (
                    <>
                      <button
                        type="button"
                        disabled={isConnectingGmail}
                        onClick={() => onConnectGmail?.()}
                        className="text-[13px] text-brand-600 hover:text-brand-700 font-medium truncate cursor-pointer text-left inline-flex items-center gap-1.5 min-w-0"
                        title="새 창이나 세션에서 실시간 Gmail 발송·응답 집계를 동기화합니다."
                      >
                        {isConnectingGmail ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-600 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span className="truncate">
                          {isConnectingGmail ? 'Gmail 자동 연결 중...' : 'Gmail 실시간 동기화 연결'}
                        </span>
                      </button>
                      {(gmailOutreachStats?.threads?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowOutreachModal(true)}
                          className="text-xs font-medium text-gray-600 hover:text-slate-900 hover:underline underline-offset-2 shrink-0 whitespace-nowrap cursor-pointer"
                        >
                          저장 내역
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowOutreachModal(true)}
                      className="text-[13px] text-emerald-700 hover:text-emerald-800 font-medium truncate cursor-pointer text-left w-full inline-flex items-center gap-1.5"
                      title={`Gmail 실시간 연동 완료: ${user.email}`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">
                        {(gmailOutreachStats?.sentCount ?? 0) > 0
                          ? '스팸·시스템 제외 · 내역 보기'
                          : `연동됨: ${user.email}`}
                      </span>
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="mt-1.5 flex items-baseline gap-1.5 sm:gap-2 min-w-0 flex-wrap">
                  <span className="text-base sm:text-lg font-bold text-slate-900 tabular-nums whitespace-nowrap">
                    발송 {outreachCounts.sentCount}
                    <span className="text-xs font-medium text-gray-500 ml-0.5">건</span>
                  </span>
                  <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
                  <span className="text-base sm:text-lg font-bold tabular-nums whitespace-nowrap text-gray-500">
                    수신 {outreachCounts.receivedCount}
                    <span className="text-xs font-medium text-gray-500 ml-0.5">건</span>
                  </span>
                  <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
                  <span className="text-base sm:text-lg font-bold tabular-nums whitespace-nowrap text-blue-700">
                    읽음 {outreachCounts.readCount}
                    <span className="text-xs font-medium text-gray-500 ml-0.5">건</span>
                  </span>
                  <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
                  <span className="text-base sm:text-lg font-bold tabular-nums whitespace-nowrap text-slate-600">
                    읽지않음 {outreachCounts.unreadCount}
                    <span className="text-xs font-medium text-gray-500 ml-0.5">건</span>
                  </span>
                </div>
                <div className="mt-1.5 min-w-0">
                  <button
                    type="button"
                    disabled={isConnectingGmail}
                    onClick={() => (onConnectGmail ? onConnectGmail() : onOpenEmailSettings())}
                    className="text-[13px] text-brand-600 hover:text-brand-700 font-medium truncate cursor-pointer inline-flex items-center gap-1.5"
                  >
                    {isConnectingGmail && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
                    <span>{isConnectingGmail ? 'Gmail 연결 중...' : 'Google 계정 로그인 (클라우드 · Gmail)'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* 3. Full-Width Row: Analysis Tools Hub */}
      <section className="bg-white border border-blue-600 shadow-xs rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-bold text-slate-900">네이버 지수 및 분석 툴</h3>
          <p className="text-[13px] text-gray-600 mt-0.5">키워드,연관검색어, 블로그 지수순위, 플레이스순위, 매장 연관성, 섭외 메일 및 DB 엑셀 도구</p>
        </div>

        <div className="divide-y divide-slate-200">
          {/* Tool 1: Blog Index Ranking (블로그 지수순위) */}
          <div className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-neutral-50 transition-colors">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-brand-600 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900">블로그 지수순위</h4>
              </div>
              <p className="text-[13px] text-gray-600 mt-1 leading-relaxed">
                {latestCompetitivenessScore !== null && latestCompetitivenessScore !== undefined ? (
                  <>
                    최근 측정 지수{' '}
                    <span className="font-semibold text-brand-700 tabular-nums">
                      {latestCompetitivenessScore}점
                    </span>
                    {latestCompetitivenessGrade ? ` (${latestCompetitivenessGrade})` : ''} · 매장·타겟 키워드별 블로그 페이지 점유율 및 일별 노출 추이를 관리합니다.
                  </>
                ) : (
                  '매장·타겟 키워드의 블로그 페이지별 노출 점유율과 일별 지수·순위 추이를 측정·관리합니다.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateView('web-competitiveness')}
              className="h-8 w-[88px] px-3 bg-white hover:bg-neutral-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-md transition-colors inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer"
            >
              지수 관리
            </button>
          </div>

          {/* Tool 1a: Place Ranking (플레이스순위) */}
          <div className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-neutral-50 transition-colors">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-brand-600 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900">플레이스순위</h4>
              </div>
              <p className="text-[13px] text-gray-600 mt-1 leading-relaxed">
                {latestPlaceScore !== null && latestPlaceScore !== undefined ? (
                  <>
                    최근 플레이스 순위·점수{' '}
                    <span className="font-semibold text-brand-700 tabular-nums">
                      {latestPlaceScore}점
                    </span>
                    {latestPlaceGrade ? ` (${latestPlaceGrade})` : ''} · 검색어별 플레이스 순위, TOP5 경쟁사 리뷰 비교 및 매장 정보 완성도를 관리합니다.
                  </>
                ) : (
                  '플레이스 지도 주소와 검색어별 노출 순위, 상위 경쟁사 대비 리뷰 격차·완성도 점수를 측정합니다.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateView('place-score')}
              className="h-8 w-[88px] px-3 bg-white hover:bg-neutral-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-md transition-colors inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer"
            >
              순위 관리
            </button>
          </div>

          {/* Tool 1b: Rank Tracker & Related Keywords (키워드,연관검색어) */}
          <div className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-neutral-50 transition-colors">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-brand-600 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900">키워드,연관검색어</h4>
              </div>
              <p className="text-[13px] text-gray-600 mt-1 leading-relaxed">
                특정 기관/블로그의 기간별 순위 변동과 네이버 연관검색어·월간 검색량을 함께 조회합니다.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateView('tracker')}
              className="h-8 px-3 bg-white hover:bg-neutral-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              도구 열기
            </button>
          </div>

          {/* Tool 2: Store Relevance Tracker */}
          <div className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-neutral-50 transition-colors">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-amber-600 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900">매장연관성 키워드 추적기</h4>
              </div>
              <p className="text-[13px] text-gray-600 mt-1 leading-relaxed">
                {parsedStoreKeywords.length > 0
                  ? `활성 키워드 ${parsedStoreKeywords.length}개: ${parsedStoreKeywords.slice(0, 3).join(', ')}${parsedStoreKeywords.length > 3 ? ' 외' : ''}`
                  : '매장명/브랜드 키워드를 등록하면 블로거의 과거 관련 포스팅을 자동으로 교차 탐색합니다.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenStoreRelevance}
              className="h-8 px-3 bg-white hover:bg-neutral-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              키워드 설정
            </button>
          </div>

          {/* Tool 3: Email Outreach Studio */}
          <div className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-neutral-50 transition-colors">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-slate-700 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900">섭외 메일 & 템플릿 스튜디오</h4>
              </div>
              <p className="text-[13px] text-gray-600 mt-1 leading-relaxed">
                활성 템플릿: <span className="font-medium text-slate-800">{activeTemplateName}</span>
                <span aria-hidden="true"> · </span>
                {user ? (
                  token && !gmailNeedsScopeRefresh && !gmailSyncError ? (
                    <span className="text-emerald-700 font-medium">Gmail 발송 및 응답 집계 준비 완료</span>
                  ) : isConnectingGmail ? (
                    <span>Gmail 자동 연결 확인 중...</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onConnectGmail?.()}
                      className="text-brand-600 hover:text-brand-700 font-medium hover:underline underline-offset-2 cursor-pointer"
                    >
                      클라우드 연동됨 · 클릭하여 Gmail 실시간 연결
                    </button>
                  )
                ) : (
                  'Gmail 계정 연동 필요'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenEmailSettings}
              className="h-8 px-3 bg-white hover:bg-neutral-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              템플릿 관리
            </button>
          </div>

          {/* Tool 4: Cumulative Excel DB */}
          <div className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-neutral-50 transition-colors">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900">데이터전체보기</h4>
              </div>
              <p className="text-[13px] text-gray-600 mt-1 tabular-nums leading-relaxed">
                현재 {allDbRows.length}행 ({savedSearchesList.length}개 세션) 누적 저장됨 · 검색일시/키워드/점수/발송이력 포함
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {allDbRows.length > 0 && (
                <button
                  type="button"
                  onClick={onExportDbExcel}
                  className="h-8 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  title="전체 데이터 엑셀 다운로드"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>.xlsx</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigateView('database')}
                className="h-8 px-3 bg-white hover:bg-neutral-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                전체보기
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Full-Width Row: Unified Inspection History & Keyword Intelligence Table */}
      <section className="bg-white border border-blue-600 shadow-xs rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">키워드별 검사 기록 및 타겟 관리</h3>
            <p className="text-[13px] text-gray-600 mt-0.5">
              이전 검색 이력과 고정 타겟 키워드를 한 표로 통합해 기준·일시, S/A등급 비율, 평균 점수, 섭외 현황을 비교하고 결과 열기·재검사를 실행합니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleAddTrackedSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newTrackedInput}
                onChange={(e) => setNewTrackedInput(e.target.value)}
                placeholder="타겟 키워드 추가 (예: 홍대 미용실)"
                className="h-9 w-44 sm:w-52 px-3 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-800 placeholder:text-gray-500 focus:outline-none focus:border-brand-600"
              />
              <button
                type="submit"
                disabled={!newTrackedInput.trim()}
                className="h-9 px-3 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-600 disabled:text-white disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>키워드 고정</span>
              </button>
            </form>

            {(keywordSummaries.length > 0 || keywordTableFilter) && (
              <div className="relative">
                <SlidersHorizontal className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={keywordTableFilter}
                  onChange={(e) => setKeywordTableFilter(e.target.value)}
                  placeholder="키워드 필터..."
                  className="h-9 w-36 pl-8 pr-7 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-800 placeholder:text-gray-500 focus:outline-none focus:border-brand-600"
                />
                {keywordTableFilter && (
                  <button
                    type="button"
                    onClick={() => setKeywordTableFilter('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700 cursor-pointer"
                    aria-label="필터 지우기"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => onNavigateView('history')}
              className="h-9 px-3 bg-white hover:bg-neutral-50 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-700 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <History className="w-3.5 h-3.5" />
              <span>전체 기록 ({searchHistory.length})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {keywordSummaries.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <History className="w-9 h-9 text-slate-300 mx-auto mb-3 stroke-[1.5]" />
            <p className="text-sm font-semibold text-slate-700">
              {keywordTableFilter ? `‘${keywordTableFilter}’와 일치하는 키워드가 없습니다` : '등록되거나 검색된 키워드가 아직 없습니다'}
            </p>
            <p className="text-[13px] text-gray-600 mt-1 max-w-md mx-auto leading-relaxed">
              {keywordTableFilter
                ? '검색 필터를 지우거나 다른 키워드를 입력해보세요.'
                : '우측 상단에서 모니터링할 타겟 키워드를 고정하거나 상단 검색창에서 새 검사를 실행하면 기록과 성과 지표가 이곳에 통합 표시됩니다.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left text-xs whitespace-nowrap border-collapse">
              <thead className="bg-white border-b border-slate-200 text-slate-600 font-semibold">
                <tr>
                  <th className="px-5 py-3 w-10 text-center">고정</th>
                  <th className="px-4 py-3 min-w-[160px]">키워드</th>
                  <th className="px-4 py-3 text-center">검사 횟수</th>
                  <th className="px-4 py-3">최근 기준 · 방식 · 일시</th>
                  <th className="px-4 py-3 text-right">수집 블로그</th>
                  <th className="px-4 py-3 text-right">S / A 등급</th>
                  <th className="px-4 py-3 text-right">평균 지수</th>
                  <th className="px-4 py-3 text-right">메일 발송</th>
                  <th className="px-4 py-3 text-center">DB 상태</th>
                  <th className="px-5 py-3 text-right min-w-[180px]">실행</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {keywordSummaries.map((kwItem) => (
                  <tr key={kwItem.keyword} className="hover:bg-neutral-50 transition-colors">
                    <td className="px-5 py-3 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          kwItem.isPinned
                            ? onRemoveTrackedKeyword(kwItem.keyword)
                            : onAddTrackedKeyword(kwItem.keyword)
                        }
                        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                          kwItem.isPinned
                            ? 'text-brand-600 bg-brand-50 hover:bg-brand-100'
                            : 'text-slate-400 hover:text-slate-600 hover:bg-neutral-100'
                        }`}
                        title={kwItem.isPinned ? '타겟 키워드 고정 해제' : '타겟 키워드로 고정'}
                      >
                        {kwItem.isPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
                      </button>
                    </td>

                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-900 text-sm">{kwItem.keyword}</span>
                    </td>

                    <td className="px-4 py-3 text-center font-mono tabular-nums text-slate-700">
                      {kwItem.runCount > 0 ? `${kwItem.runCount}회` : '-'}
                    </td>

                    <td className="px-4 py-3 text-gray-600 tabular-nums text-[13px]">
                      {kwItem.lastTimestamp ? (
                        <span>
                          {formatCriteriaText({ searchTab: kwItem.lastSearchTab, device: kwItem.lastDevice })} ·{' '}
                          <span className={kwItem.lastUseAi ? 'text-brand-700 font-medium' : 'text-gray-600'}>
                            {kwItem.lastUseAi ? 'AI 분석' : '일반'}
                          </span>{' '}
                          · {formatShortDate(kwItem.lastTimestamp)}
                        </span>
                      ) : (
                        <span className="text-gray-600">미실행 (대기 중)</span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                      {kwItem.totalDiscovered > 0 ? `${kwItem.totalDiscovered}명` : '-'}
                    </td>

                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {kwItem.totalDiscovered > 0 ? (
                        <span>
                          <span className="font-semibold text-emerald-700">S {kwItem.sGradeCount}</span>
                          <span className="text-slate-300 mx-1">/</span>
                          <span className="font-semibold text-brand-700">A {kwItem.aGradeCount}</span>
                        </span>
                      ) : (
                        <span className="text-gray-600">-</span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-800">
                      {kwItem.avgScore !== null ? `${kwItem.avgScore}점` : '-'}
                    </td>

                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                      {kwItem.emailedCount > 0 ? (
                        <span className="inline-flex items-center gap-1 text-brand-700 font-semibold">
                          <Send className="w-3 h-3" />
                          {kwItem.emailedCount}건
                        </span>
                      ) : (
                        <span className="text-gray-600">0건</span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-center">
                      {kwItem.isSavedInDb ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>저장됨</span>
                        </span>
                      ) : (
                        <span className="text-gray-600">미저장</span>
                      )}
                    </td>

                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {kwItem.latestHistoryItem &&
                          kwItem.latestHistoryItem.results &&
                          kwItem.latestHistoryItem.results.length > 0 && (
                            <button
                              type="button"
                              onClick={() => onLoadHistoryResults(kwItem.latestHistoryItem!)}
                              className="h-7 px-2.5 bg-white hover:bg-neutral-50 text-slate-700 border border-slate-300 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <FolderOpen className="w-3.5 h-3.5 text-brand-600" />
                              <span>결과 보기</span>
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() =>
                            onStartNewSearch(
                              kwItem.keyword,
                              kwItem.lastDevice,
                              kwItem.lastSearchTab,
                              kwItem.lastLimit,
                              kwItem.lastUseAi
                            )
                          }
                          disabled={loading}
                          className="h-7 px-2.5 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-300 text-white text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{kwItem.runCount > 0 ? '재검사' : '새 검사'}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Gmail Outreach Sent & Replies Detail Modal */}
      {showOutreachModal && gmailOutreachStats && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[88vh] border border-slate-300">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-brand-600 shrink-0" />
                  <span>블로거 섭외 발송 · 응답 내역</span>
                </h3>
                <p className="text-[13px] text-gray-600 mt-0.5 truncate">
                  {user?.email} · 최근 동기화 {formatShortDate(gmailOutreachStats.lastSyncedAt)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {user?.email && (
                  <a
                    href={`https://mail.google.com/mail/?authuser=${encodeURIComponent(user.email)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 bg-white hover:bg-neutral-50 text-brand-600 border border-slate-300 text-xs font-semibold rounded-lg inline-flex items-center gap-1 transition-colors"
                  >
                    <span>Gmail 열기</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setShowOutreachModal(false)}
                  className="p-1.5 text-gray-500 hover:text-slate-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                  aria-label="닫기"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="px-5 py-3 bg-neutral-50 border-b border-slate-200 flex flex-col gap-2.5">
              {(!token || gmailNeedsScopeRefresh || gmailSyncError) && (
                <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      {gmailNeedsScopeRefresh
                        ? 'Gmail 인증이 만료되어 최근 클라우드 동기화 내역을 표시 중입니다.'
                        : '새 창 세션에서 최근 클라우드 동기화 내역을 표시 중입니다. 최신 응답을 가져오려면 실시간 연결을 클릭하세요.'}
                    </span>
                  </span>
                  {onConnectGmail && (
                    <button
                      type="button"
                      disabled={isConnectingGmail}
                      onClick={() => onConnectGmail()}
                      className="h-7 px-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {isConnectingGmail ? '연결 중...' : 'Gmail 실시간 연결'}
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-start gap-2 text-[13px] text-gray-700 leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  스팸·휴지통·Google 시스템/보안 알림·자동응답(부재중)·뉴스레터·반송 메일을 자동 필터링했습니다.{' '}
                  <span className="text-gray-600">
                    (보낸 메일 중 비섭외·시스템 메일 {gmailOutreachStats.filteredOutCount}건 제외)
                  </span>
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center bg-white border border-slate-300 rounded-lg p-0.5 text-xs flex-wrap gap-0.5">
                  <button
                    type="button"
                    onClick={() => setOutreachModalTab('ALL')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                      outreachModalTab === 'ALL' ? 'bg-slate-900 text-white' : 'text-gray-600 hover:text-slate-900'
                    }`}
                  >
                    전체 발송 ({modalScopedThreads.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutreachModalTab('REPLIED')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                      outreachModalTab === 'REPLIED'
                        ? 'bg-purple-600 text-white'
                        : 'text-gray-600 hover:text-slate-900'
                    }`}
                  >
                    수신(답장) ({modalScopedThreads.filter((t) => t.hasReply).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutreachModalTab('READ')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                      outreachModalTab === 'READ'
                        ? 'bg-blue-600 text-white'
                        : 'text-gray-600 hover:text-slate-900'
                    }`}
                  >
                    읽음 ({modalScopedThreads.filter((t) => isThreadRead(t)).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutreachModalTab('UNREAD')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                      outreachModalTab === 'UNREAD'
                        ? 'bg-slate-700 text-white'
                        : 'text-gray-600 hover:text-slate-900'
                    }`}
                  >
                    읽지않음 ({modalScopedThreads.filter((t) => !isThreadRead(t)).length})
                  </button>
                </div>

                <label className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={strictBloggerOnly}
                    onChange={(e) => setStrictBloggerOnly(e.target.checked)}
                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                  />
                  <span>앱/DB 등록 블로거만 표시</span>
                </label>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-slate-200 bg-white">
              {modalVisibleThreads.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <Mail className="w-8 h-8 text-slate-300 mx-auto mb-2.5 stroke-[1.5]" />
                  <p className="text-sm font-semibold text-slate-700">조건에 해당하는 섭외 발송 대화가 없습니다</p>
                  <p className="text-[13px] text-gray-600 mt-1">
                    블로거에게 섭외 메일을 발송하면 이곳에 발송 및 실제 답장 여부가 자동 집계됩니다.
                  </p>
                </div>
              ) : (
                modalVisibleThreads.map((t) => (
                  <div key={t.threadId} className="px-5 py-3.5 hover:bg-neutral-50 transition-colors flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {t.hasReply ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-xs font-semibold">
                            <Reply className="w-3 h-3" />
                            <span>수신 {t.replyCount}건</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-neutral-100 text-gray-500 border border-slate-200 text-xs font-medium">
                            미수신
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            if (!t.hasReply && onToggleReadStatus) {
                              const cleanEmail = (t.recipientEmail || '').trim().toLowerCase();
                              onToggleReadStatus(cleanEmail);
                            }
                          }}
                          disabled={t.hasReply}
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border transition-colors ${
                            isThreadRead(t)
                              ? 'bg-blue-50 text-blue-700 border-blue-200' + (!t.hasReply ? ' hover:bg-blue-100 cursor-pointer' : '')
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200 cursor-pointer'
                          }`}
                          title={t.hasReply ? '회신 도착으로 읽음 자동 확인됨' : '클릭하여 읽음/읽지않음 전환'}
                        >
                          {isThreadRead(t) ? '읽음' : '읽지않음'}
                        </button>
                        <span className="text-xs px-1.5 py-0.5 rounded bg-slate-100 text-gray-600 font-medium">
                          {t.matchReason === 'app-thread'
                            ? '앱 발송'
                            : t.matchReason === 'known-blogger'
                            ? 'DB 블로거'
                            : '섭외 메일'}
                        </span>
                        <span className="text-[13px] font-semibold text-slate-900 truncate">
                          {t.recipientName} ({t.recipientEmail})
                        </span>
                        <span className="text-xs text-gray-600 tabular-nums">
                          발송 {formatShortDate(t.sentAt)}
                        </span>
                      </div>
                      <p className="text-[13px] font-medium text-slate-800 mt-1 truncate" title={t.subject}>
                        {t.subject}
                      </p>
                      {t.hasReply && t.lastReplySnippet && (
                        <div className="mt-1.5 px-2.5 py-1.5 bg-emerald-50/60 border border-emerald-200 rounded-lg text-[13px] text-slate-700">
                          <span className="font-semibold text-emerald-800">
                            최근 응답 ({formatShortDate(t.lastReplyAt)}):{' '}
                          </span>
                          <span className="line-clamp-2">{t.lastReplySnippet}</span>
                        </div>
                      )}
                    </div>

                    <a
                      href={t.gmailUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-2.5 bg-white hover:bg-neutral-50 border border-slate-300 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <span>대화 열기</span>
                      <ExternalLink className="w-3 h-3 text-brand-600" />
                    </a>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
