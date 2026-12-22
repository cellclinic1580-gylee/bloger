import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Store,
  Plus,
  Search,
  Download,
  Trash2,
  Edit3,
  Check,
  X,
  ExternalLink,
  CheckCircle2,
  Calendar,
  Mail,
  Send,
  Loader2,
  Lock,
  FileText,
  FileSpreadsheet
} from 'lucide-react';
import axios from 'axios';
import { RelevanceCustomer, DbExcelRow, SearchHistoryItem } from '../types';
import { ContactHistory } from '../db';
import type { OutreachThreadSummary } from '../gmailOutreach';
import {
  buildSendHistoryIndex,
  getCustomerSendSummaryFromIndex,
  CustomerSendSummary
} from '../utils/contactSendHistory';
import { AGE_GROUP_OPTIONS } from '../utils/crmSpreadsheetImport';
import { CrmSheetImportModal } from './CrmSheetImportModal';

interface RelevanceCrmViewProps {
  customers: RelevanceCustomer[];
  contactHistoryRecords?: ContactHistory[];
  outreachThreads?: OutreachThreadSummary[];
  dbRows?: DbExcelRow[];
  searchHistory?: SearchHistoryItem[];
  storeKeyword: string;
  dbRowCount: number;
  isScanningDb: boolean;
  scanProgress: { current: number; total: number };
  getGradeBadge: (grade?: string) => React.ReactNode;
  formatDateTime: (raw?: any) => string;
  onScanDbRelevance: (targetKeywords?: string[]) => Promise<void>;
  onCreateManualCustomer: (data: Omit<RelevanceCustomer, 'id' | 'userId'>) => Promise<void>;
  onUpdateCustomer: (id: string, data: Omit<RelevanceCustomer, 'id' | 'userId'>) => Promise<void>;
  onDeleteCustomer: (id: string) => Promise<void>;
  onDeleteCustomersBatch: (ids: string[]) => Promise<void>;
  onExportExcel: (rows: RelevanceCustomer[]) => void;
  onOpenIndividualEmail?: (customer: RelevanceCustomer) => void;
  onRequestConfirm?: (options: {
    title?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void | Promise<void>;
  }) => void;
  onApplySheetImport?: (options: {
    updates: Array<{ id: string; data: Omit<RelevanceCustomer, 'id' | 'userId'> }>;
    creates: Array<Omit<RelevanceCustomer, 'id' | 'userId'>>;
    onProgress?: (current: number, total: number) => void;
  }) => Promise<{ updatedCount: number; createdCount: number }>;
  attachedSheetBanner?: {
    pendingCreateCount: number;
    pendingUpdateCount: number;
    autoUpdatedCount: number;
    isAutoSyncing: boolean;
  } | null;
  onDismissAttachedBanner?: () => void;
}

const GRADE_OPTIONS = ['S등급', 'A등급', 'B등급', 'C등급'];

const getCustomerVisitDates = (customer: Pick<RelevanceCustomer, 'visit_date' | 'visit_dates'>): string[] => {
  const raw =
    Array.isArray(customer.visit_dates) && customer.visit_dates.length > 0
      ? customer.visit_dates
      : customer.visit_date
      ? [customer.visit_date]
      : [];
  return Array.from(new Set(raw.map((d) => String(d || '').trim()).filter(Boolean))).sort();
};

const extractNaverLogNo = (link?: string): number => {
  if (!link) return 0;
  const queryMatch = link.match(/[?&]logNo=(\d{6,})/i);
  if (queryMatch) return Number(queryMatch[1]) || 0;
  const pathMatch = link.match(/\/(\d{6,})(?:\/|[?#]|$)/);
  if (pathMatch) return Number(pathMatch[1]) || 0;
  return 0;
};

const parsePostDateMs = (postDate?: string): number => {
  if (!postDate) return 0;
  const clean = String(postDate).trim();
  const match = clean.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (match) {
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const ms = Date.parse(clean);
  return Number.isFinite(ms) ? ms : 0;
};

const formatUtcYmd = (ms: number): string => {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};

const NAVER_LOGNO_ANCHORS: ReadonlyArray<[number, number]> = [
  [10163362268, Date.UTC(2013, 2, 15)],
  [220427347641, Date.UTC(2015, 6, 21)],
  [220935522560, Date.UTC(2017, 1, 14)],
  [221579914408, Date.UTC(2019, 6, 7)],
  [223885415384, Date.UTC(2025, 5, 1)],
  [224154743548, Date.UTC(2026, 0, 21)],
  [224373769928, Date.UTC(2026, 7, 10)],
  [224460856409, Date.UTC(2026, 10, 1)],
  [224514165361, Date.UTC(2026, 11, 13)]
];

const estimateMsFromNaverLogNo = (logNo: number): number => {
  if (!Number.isFinite(logNo) || logNo <= 0) return 0;
  const first = NAVER_LOGNO_ANCHORS[0];
  if (logNo <= first[0]) return first[1];
  for (let i = 0; i < NAVER_LOGNO_ANCHORS.length - 1; i++) {
    const [x0, t0] = NAVER_LOGNO_ANCHORS[i];
    const [x1, t1] = NAVER_LOGNO_ANCHORS[i + 1];
    if (logNo <= x1) {
      const ratio = (logNo - x0) / (x1 - x0);
      return Math.round(t0 + ratio * (t1 - t0));
    }
  }
  const [xPrev, tPrev] = NAVER_LOGNO_ANCHORS[NAVER_LOGNO_ANCHORS.length - 2];
  const [xLast, tLast] = NAVER_LOGNO_ANCHORS[NAVER_LOGNO_ANCHORS.length - 1];
  const slope = (tLast - tPrev) / (xLast - xPrev);
  return Math.round(tLast + (logNo - xLast) * slope);
};

const getLinkSortMeta = (
  l: { link?: string; postDate?: string } | undefined,
  resolvedDates: Record<string, string>
) => {
  const rawDate = (l?.postDate && l.postDate.trim()) || (l?.link ? resolvedDates[l.link] : '') || '';
  const exactMs = parsePostDateMs(rawDate);
  const logNo = extractNaverLogNo(l?.link);
  const effectiveMs = exactMs > 0 ? exactMs : estimateMsFromNaverLogNo(logNo);
  const exactDate = exactMs > 0 ? formatUtcYmd(exactMs) : '';
  return { effectiveMs, exactMs, exactDate, logNo };
};

const toFirestoreMs = (raw?: any): number => {
  if (!raw) return 0;
  if (typeof raw === 'number') return raw;
  if (typeof raw?.toMillis === 'function') return raw.toMillis();
  if (typeof raw?.seconds === 'number') return raw.seconds * 1000;
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : 0;
};

const getCustomerLatestPostRank = (
  c: RelevanceCustomer,
  resolvedDates: Record<string, string>
) => {
  const links = Array.isArray(c.relevance_links) ? c.relevance_links : [];
  let effectiveMs = 0;
  let exactMs = 0;
  let exactDate = '';
  let logNo = 0;

  for (const l of links) {
    const meta = getLinkSortMeta(l, resolvedDates);
    if (meta.effectiveMs > effectiveMs) effectiveMs = meta.effectiveMs;
    if (meta.exactMs > exactMs) {
      exactMs = meta.exactMs;
      exactDate = meta.exactDate;
    }
    if (meta.logNo > logNo) logNo = meta.logNo;
  }

  return {
    hasLinks: links.length > 0 ? 1 : 0,
    effectiveMs,
    exactDate,
    logNo,
    fallbackMs: toFirestoreMs(c.updatedAt || c.createdAt)
  };
};

export const RelevanceCrmView: React.FC<RelevanceCrmViewProps> = ({
  customers,
  contactHistoryRecords = [],
  outreachThreads = [],
  dbRows = [],
  searchHistory = [],
  storeKeyword,
  dbRowCount,
  isScanningDb,
  scanProgress,
  getGradeBadge,
  formatDateTime,
  onScanDbRelevance,
  onCreateManualCustomer,
  onUpdateCustomer,
  onDeleteCustomer,
  onDeleteCustomersBatch,
  onExportExcel,
  onOpenIndividualEmail,
  onRequestConfirm,
  onApplySheetImport,
  attachedSheetBanner,
  onDismissAttachedBanner
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [gradeFilter, setGradeFilter] = useState<'ALL' | 'S' | 'A' | 'B' | 'C'>('ALL');
  const [sentFilter, setSentFilter] = useState<'ALL' | 'SENT' | 'UNSENT'>('ALL');
  const [visitFilter, setVisitFilter] = useState<'ALL' | 'VISITED' | 'NOT_VISITED'>('ALL');
  const [selectedKeywords, setSelectedKeywords] = useState<Set<string>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSheetImportModalOpen, setIsSheetImportModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<RelevanceCustomer | null>(null);
  const [relevanceLinksModalCustomer, setRelevanceLinksModalCustomer] = useState<RelevanceCustomer | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [bloggerLookupInput, setBloggerLookupInput] = useState('');
  const [isLookingUpBlogger, setIsLookingUpBlogger] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [modalVisitInput, setModalVisitInput] = useState('');
  const [editingRowKey, setEditingRowKey] = useState<string | null>(null);
  const [inlineEditDraft, setInlineEditDraft] = useState<{
    real_name: string;
    age: string;
    phone: string;
    memo: string;
    visit_dates: string[];
  }>({
    real_name: '',
    age: '',
    phone: '',
    memo: '',
    visit_dates: []
  });
  const [isInlineSaving, setIsInlineSaving] = useState(false);
  const [resolvedPostDates, setResolvedPostDates] = useState<Record<string, string>>({});
  const attemptedDateLinksRef = useRef<Set<string>>(new Set());
  const isResolvingDatesRef = useRef(false);

  const isAutoLocked = Boolean(editingCustomer && editingCustomer.source === 'auto');

  const [formState, setFormState] = useState<Omit<RelevanceCustomer, 'id' | 'userId'>>({
    blog_name: '',
    author: '',
    username: '',
    email: '',
    relevance_keyword: storeKeyword || '',
    search_keyword: '',
    grade: 'A등급',
    total_score: 0,
    category: '',
    followers: '0',
    total_posts: '0',
    is_sent: false,
    sent_date: '',
    sent_email: '',
    visit_date: '',
    visit_dates: [],
    real_name: '',
    age: '',
    phone: '',
    memo: '',
    relevance_links: [],
    source: 'manual'
  });

  const sendHistoryIndex = useMemo(
    () =>
      buildSendHistoryIndex(
        contactHistoryRecords,
        {
          outreachThreads,
          dbRows,
          searchHistory
        },
        formatDateTime
      ),
    [contactHistoryRecords, outreachThreads, dbRows, searchHistory, formatDateTime]
  );

  const sendSummaryByCustomer = useMemo(() => {
    const map = new Map<RelevanceCustomer, CustomerSendSummary>();
    customers.forEach((c) => {
      map.set(c, getCustomerSendSummaryFromIndex(c, sendHistoryIndex));
    });
    return map;
  }, [customers, sendHistoryIndex]);

  const knownKeywordNormsRef = useRef<Set<string>>(new Set());

  const keywordFilterOptions = useMemo(() => {
    const normalizeKw = (s: string) => s.replace(/\s+/g, '').toLowerCase();
    const configured = storeKeyword
      .split(/[\n,;]+/)
      .map((k) => k.trim())
      .filter(Boolean);

    const ordered: string[] = [];
    const seenNorm = new Set<string>();

    for (const kw of configured) {
      const norm = normalizeKw(kw);
      if (norm && !seenNorm.has(norm)) {
        seenNorm.add(norm);
        ordered.push(kw);
      }
    }

    for (const c of customers) {
      const custKws = (c.relevance_keyword || '')
        .split(/[\n,;]+/)
        .map((k) => k.trim())
        .filter(Boolean);
      for (const kw of custKws) {
        const norm = normalizeKw(kw);
        if (norm && !seenNorm.has(norm)) {
          seenNorm.add(norm);
          ordered.push(kw);
        }
      }
    }

    return ordered.map((kw) => {
      const norm = normalizeKw(kw);
      const count = customers.filter((c) => {
        const custNorms = (c.relevance_keyword || '')
          .split(/[\n,;]+/)
          .map((k) => normalizeKw(k))
          .filter(Boolean);
        return custNorms.includes(norm);
      }).length;
      return { keyword: kw, norm, count };
    });
  }, [storeKeyword, customers]);

  useEffect(() => {
    const currentNorms = new Set(keywordFilterOptions.map((o) => o.norm));
    for (const norm of Array.from(knownKeywordNormsRef.current)) {
      if (!currentNorms.has(norm)) {
        knownKeywordNormsRef.current.delete(norm);
      }
    }

    const newKeywordsToSelect: string[] = [];
    for (const opt of keywordFilterOptions) {
      if (!knownKeywordNormsRef.current.has(opt.norm)) {
        knownKeywordNormsRef.current.add(opt.norm);
        newKeywordsToSelect.push(opt.keyword);
      }
    }

    setSelectedKeywords((prev) => {
      const validKwSet = new Set(keywordFilterOptions.map((o) => o.keyword));
      let changed = false;
      const next = new Set<string>();
      for (const kw of prev) {
        if (validKwSet.has(kw)) {
          next.add(kw);
        } else {
          changed = true;
        }
      }
      for (const kw of newKeywordsToSelect) {
        if (!next.has(kw)) {
          next.add(kw);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [keywordFilterOptions]);

  const handleToggleKeywordFilter = (kw: string) => {
    setSelectedKeywords((prev) => {
      const next = new Set(prev);
      if (next.has(kw)) next.delete(kw);
      else next.add(kw);
      return next;
    });
  };

  const keywordFilteredCustomers = useMemo(() => {
    if (keywordFilterOptions.length === 0) return customers;
    const activeKeywordNorms = new Set(
      Array.from<string>(selectedKeywords).map((k) => k.replace(/\s+/g, '').toLowerCase()).filter(Boolean)
    );
    if (activeKeywordNorms.size === 0) return [];
    return customers.filter((c) => {
      const custNorms = (c.relevance_keyword || '')
        .split(/[\n,;]+/)
        .map((k) => k.replace(/\s+/g, '').toLowerCase())
        .filter(Boolean);
      return custNorms.some((cn) => activeKeywordNorms.has(cn));
    });
  }, [customers, keywordFilterOptions.length, selectedKeywords]);

  useEffect(() => {
    if (isResolvingDatesRef.current) return;
    const missingLinks: string[] = [];
    for (const c of customers) {
      for (const l of c.relevance_links || []) {
        const url = String(l?.link || '').trim();
        if (!url || !/^https?:\/\//i.test(url)) continue;
        if (parsePostDateMs(l.postDate) > 0) continue;
        if (resolvedPostDates[url] || attemptedDateLinksRef.current.has(url)) continue;
        missingLinks.push(url);
      }
    }
    if (missingLinks.length === 0) return;

    const batchUrls = Array.from(new Set(missingLinks)).slice(0, 30);
    batchUrls.forEach((u) => attemptedDateLinksRef.current.add(u));

    let cancelled = false;
    isResolvingDatesRef.current = true;
    (async () => {
      try {
        const res = await axios.post('/api/resolve-post-dates', { links: batchUrls });
        const datesMap: Record<string, string> = res.data?.dates || {};
        if (cancelled) return;
        const resolvedEntries = Object.entries(datesMap).filter(([, v]) => Boolean(v));
        if (resolvedEntries.length > 0) {
          setResolvedPostDates((prev) => ({ ...prev, ...datesMap }));

          // Persist backfilled dates to Firestore so future loads sort immediately with exact dates
          const customersToPersist = customers.filter(
            (c) =>
              Boolean(c.id) &&
              (c.relevance_links || []).some((l) => !parsePostDateMs(l.postDate) && Boolean(datesMap[l.link]))
          );
          for (const cust of customersToPersist) {
            if (cancelled || !cust.id) break;
            const nextLinks = (cust.relevance_links || [])
              .map((l) =>
                !parsePostDateMs(l.postDate) && datesMap[l.link]
                  ? { ...l, postDate: datesMap[l.link] }
                  : l
              )
              .sort((a, b) => {
                const aMeta = getLinkSortMeta(a, datesMap);
                const bMeta = getLinkSortMeta(b, datesMap);
                return bMeta.effectiveMs - aMeta.effectiveMs || bMeta.logNo - aMeta.logNo;
              });
            const visitDates = getCustomerVisitDates(cust);
            try {
              await onUpdateCustomer(cust.id, {
                blog_name: cust.blog_name,
                author: cust.author,
                username: cust.username,
                email: cust.email,
                relevance_keyword: cust.relevance_keyword,
                search_keyword: cust.search_keyword || '',
                grade: cust.grade,
                total_score: cust.total_score || 0,
                category: cust.category,
                followers: cust.followers,
                total_posts: cust.total_posts,
                is_sent: cust.is_sent,
                sent_date: cust.sent_date,
                sent_email: cust.sent_email,
                visit_date: visitDates[visitDates.length - 1] || '',
                visit_dates: visitDates,
                real_name: cust.real_name || '',
                age: cust.age || '',
                phone: cust.phone || '',
                memo: cust.memo || '',
                relevance_links: nextLinks,
                source: cust.source
              });
            } catch {
              // Ignore silent background backfill save errors
            }
          }
        }
      } catch {
        // Ignore silent background date fetch errors
      } finally {
        isResolvingDatesRef.current = false;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [customers, resolvedPostDates, onUpdateCustomer]);

  const latestPostRankByCustomer = useMemo(() => {
    const map = new Map<RelevanceCustomer, ReturnType<typeof getCustomerLatestPostRank>>();
    for (const c of customers) {
      map.set(c, getCustomerLatestPostRank(c, resolvedPostDates));
    }
    return map;
  }, [customers, resolvedPostDates]);

  const filteredCustomers = useMemo(() => {
    const list = keywordFilteredCustomers.filter((c) => {
      const sendInfo = sendSummaryByCustomer.get(c) || { sentCount: c.is_sent ? 1 : 0, sentDates: c.sent_date ? [c.sent_date] : [] };
      const hasSent = sendInfo.sentCount > 0;
      if (gradeFilter !== 'ALL') {
        const g = (c.grade || '').toUpperCase();
        if (!g.startsWith(gradeFilter)) return false;
      }
      if (sentFilter === 'SENT' && !hasSent) return false;
      if (sentFilter === 'UNSENT' && hasSent) return false;
      const hasVisited = getCustomerVisitDates(c).length > 0;
      if (visitFilter === 'VISITED' && !hasVisited) return false;
      if (visitFilter === 'NOT_VISITED' && hasVisited) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hit =
          c.blog_name.toLowerCase().includes(q) ||
          c.author.toLowerCase().includes(q) ||
          c.username.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.relevance_keyword.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q) ||
          c.sent_email.toLowerCase().includes(q) ||
          (c.real_name || '').toLowerCase().includes(q) ||
          (c.age || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.memo || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    return list.slice().sort((a, b) => {
      const aRank = latestPostRankByCustomer.get(a) || getCustomerLatestPostRank(a, resolvedPostDates);
      const bRank = latestPostRankByCustomer.get(b) || getCustomerLatestPostRank(b, resolvedPostDates);
      if (aRank.hasLinks !== bRank.hasLinks) {
        return bRank.hasLinks - aRank.hasLinks;
      }
      if (aRank.effectiveMs !== bRank.effectiveMs) {
        return bRank.effectiveMs - aRank.effectiveMs;
      }
      if (aRank.logNo !== bRank.logNo) {
        return bRank.logNo - aRank.logNo;
      }
      return bRank.fallbackMs - aRank.fallbackMs;
    });
  }, [
    keywordFilteredCustomers,
    sendSummaryByCustomer,
    latestPostRankByCustomer,
    resolvedPostDates,
    gradeFilter,
    sentFilter,
    visitFilter,
    searchQuery
  ]);

  const stats = useMemo(() => {
    const total = keywordFilteredCustomers.length;
    const autoCount = keywordFilteredCustomers.filter((c) => c.source === 'auto').length;
    const manualCount = keywordFilteredCustomers.filter((c) => c.source === 'manual').length;
    const sentCount = keywordFilteredCustomers.filter((c) => {
      const info = sendSummaryByCustomer.get(c);
      return info ? info.sentCount > 0 : c.is_sent;
    }).length;
    const visitedCount = keywordFilteredCustomers.filter((c) => getCustomerVisitDates(c).length > 0).length;
    return { total, autoCount, manualCount, sentCount, visitedCount };
  }, [keywordFilteredCustomers, sendSummaryByCustomer]);

  const openCreateModal = () => {
    setEditingCustomer(null);
    setFormError('');
    setBloggerLookupInput('');
    setIsLookingUpBlogger(false);
    setLookupStatus(null);
    setModalVisitInput('');
    setFormState({
      blog_name: '',
      author: '',
      username: '',
      email: '',
      relevance_keyword: storeKeyword || '',
      search_keyword: '',
      grade: 'A등급',
      total_score: 0,
      category: '',
      followers: '0',
      total_posts: '0',
      is_sent: false,
      sent_date: '',
      sent_email: '',
      visit_date: '',
      visit_dates: [],
      real_name: '',
      age: '',
      phone: '',
      memo: '',
      relevance_links: [],
      source: 'manual'
    });
    setIsModalOpen(true);
  };

  const handleLookupBloggerInfo = async (overrideInput?: string) => {
    const targetInput = (overrideInput ?? bloggerLookupInput).trim();
    if (!targetInput) {
      setLookupStatus({ type: 'error', message: '블로거의 글 URL 또는 블로그 아이디를 입력해주세요.' });
      return;
    }

    setIsLookingUpBlogger(true);
    setLookupStatus(null);
    setFormError('');
    try {
      const keywordsToCheck = Array.from(
        new Set(
          `${storeKeyword || ''},${formState.relevance_keyword || ''}`
            .split(/[\n,;]+/)
            .map((k) => k.trim())
            .filter(Boolean)
        )
      );

      const res = await axios.post('/api/lookup-blogger-from-input', {
        input: targetInput,
        storeKeywords: keywordsToCheck
      });
      const data = res.data || {};
      const fetchedLinks = Array.isArray(data.relevance_links) ? data.relevance_links : [];
      const extraMatched: string[] = Array.isArray(data.extraMatchedKeywords) ? data.extraMatchedKeywords : [];

      setFormState((prev) => {
        const mergedMap = new Map<string, { title: string; link: string; postDate?: string }>();
        for (const l of prev.relevance_links || []) {
          if (l?.link) mergedMap.set(l.link, l);
        }
        for (const l of fetchedLinks) {
          if (l?.link) {
            const existing = mergedMap.get(l.link);
            mergedMap.set(l.link, {
              title: l.title || existing?.title || '',
              link: l.link,
              ...(l.postDate || existing?.postDate ? { postDate: l.postDate || existing?.postDate } : {})
            });
          }
        }
        const nextRelevanceKeyword = prev.relevance_keyword.trim()
          ? prev.relevance_keyword
          : extraMatched.join(', ') || storeKeyword || '';

        return {
          ...prev,
          blog_name: data.blog_name || prev.blog_name,
          author: data.author || prev.author,
          username: data.username || prev.username,
          email: data.email || prev.email,
          category: data.category || prev.category,
          followers: data.followers ?? prev.followers,
          total_posts: data.total_posts ?? prev.total_posts,
          grade: data.grade || prev.grade,
          total_score: typeof data.total_score === 'number' ? data.total_score : prev.total_score,
          relevance_keyword: nextRelevanceKeyword,
          relevance_links: Array.from(mergedMap.values()).slice(0, 20)
        };
      });

      setLookupStatus({
        type: 'success',
        message: `블로그 메인 정보 불러오기 완료: ${data.blog_name || data.username} (@${data.username}) · 이웃 ${
          data.followers || '0'
        } · 전체글 ${data.total_posts || '0'}${
          fetchedLinks.length > 0 ? ` · 연관글 ${fetchedLinks.length}건` : ''
        }`
      });
    } catch (err: any) {
      setLookupStatus({
        type: 'error',
        message: err?.response?.data?.error || err?.message || '블로거 정보를 불러오지 못했습니다.'
      });
    } finally {
      setIsLookingUpBlogger(false);
    }
  };

  const handleAddModalVisitDate = () => {
    const nextDate = modalVisitInput.trim();
    if (!nextDate) return;
    setFormState((prev) => {
      const nextList = Array.from(new Set([...(prev.visit_dates || []), nextDate])).sort();
      return {
        ...prev,
        visit_dates: nextList,
        visit_date: nextList[nextList.length - 1] || ''
      };
    });
    setModalVisitInput('');
  };

  const handleRemoveModalVisitDate = (dateToRemove: string) => {
    const askConfirm = onRequestConfirm || ((opts: any) => { if (window.confirm(opts.message)) opts.onConfirm(); });
    askConfirm({
      title: '방문일 삭제 확인',
      message: `등록된 방문일(${dateToRemove})을 삭제하시겠습니까?`,
      confirmText: '삭제하기',
      onConfirm: () => {
        setFormState((prev) => {
          const nextList = (prev.visit_dates || []).filter((d) => d !== dateToRemove);
          return {
            ...prev,
            visit_dates: nextList,
            visit_date: nextList[nextList.length - 1] || ''
          };
        });
      }
    });
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();

    const pendingModalDate = modalVisitInput.trim();
    const mergedVisitDates = Array.from(
      new Set([...(formState.visit_dates || []), ...(pendingModalDate ? [pendingModalDate] : [])])
    ).sort();
    const latestVisitDate = mergedVisitDates[mergedVisitDates.length - 1] || '';

    if (editingCustomer?.id && editingCustomer.source === 'auto') {
      const lockedData: Omit<RelevanceCustomer, 'id' | 'userId'> = {
        blog_name: editingCustomer.blog_name || '',
        author: editingCustomer.author || '',
        username: editingCustomer.username || '',
        email: editingCustomer.email || '',
        relevance_keyword: editingCustomer.relevance_keyword || '',
        search_keyword: editingCustomer.search_keyword || '',
        grade: editingCustomer.grade || 'B등급',
        total_score: editingCustomer.total_score || 0,
        category: editingCustomer.category || '',
        followers: editingCustomer.followers || '0',
        total_posts: editingCustomer.total_posts || '0',
        is_sent: Boolean(editingCustomer.is_sent),
        sent_date: editingCustomer.sent_date || '',
        sent_email: editingCustomer.sent_email || '',
        visit_date: latestVisitDate,
        visit_dates: mergedVisitDates,
        real_name: formState.real_name || '',
        age: formState.age || '',
        phone: formState.phone || '',
        memo: formState.memo || '',
        relevance_links: editingCustomer.relevance_links || [],
        source: 'auto'
      };

      setIsSaving(true);
      setFormError('');
      try {
        await onUpdateCustomer(editingCustomer.id, lockedData);
        setModalVisitInput('');
        setIsModalOpen(false);
      } catch (err: any) {
        setFormError(err?.message || '저장 중 오류가 발생했습니다.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    if (!formState.blog_name.trim() && !formState.author.trim() && !formState.username.trim()) {
      setFormError('블로그명, 닉네임, 아이디 중 최소 하나는 입력해주세요.');
      return;
    }
    if (!formState.relevance_keyword.trim()) {
      setFormError('연관성키워드를 입력해주세요.');
      return;
    }

    const normalizedData: Omit<RelevanceCustomer, 'id' | 'userId'> = {
      ...formState,
      visit_date: latestVisitDate,
      visit_dates: mergedVisitDates,
      sent_email:
        formState.sent_email.trim() ||
        (formState.is_sent
          ? formState.email.trim() || (formState.username.trim() ? `${formState.username.trim()}@naver.com` : '')
          : ''),
      sent_date: formState.is_sent ? formState.sent_date.trim() || formatDateTime(new Date()) : formState.sent_date.trim()
    };

    setIsSaving(true);
    setFormError('');
    try {
      if (editingCustomer?.id) {
        await onUpdateCustomer(editingCustomer.id, normalizedData);
      } else {
        await onCreateManualCustomer({ ...normalizedData, source: 'manual' });
      }
      setModalVisitInput('');
      setIsModalOpen(false);
    } catch (err: any) {
      setFormError(err?.message || '저장 중 오류가 발생했습니다.');
    } finally {
      setIsSaving(false);
    }
  };

  const startInlineEdit = (customer: RelevanceCustomer, rowKey: string) => {
    setEditingRowKey(rowKey);
    setInlineEditDraft({
      real_name: customer.real_name || '',
      age: customer.age || '',
      phone: customer.phone || '',
      memo: customer.memo || '',
      visit_dates: getCustomerVisitDates(customer)
    });
  };

  const cancelInlineEdit = () => {
    setEditingRowKey(null);
    setInlineEditDraft({
      real_name: '',
      age: '',
      phone: '',
      memo: '',
      visit_dates: []
    });
  };

  const handleSaveInlineRow = async (customer: RelevanceCustomer) => {
    if (!customer.id || isInlineSaving) return;
    const normalizedDates = Array.from(
      new Set((inlineEditDraft.visit_dates || []).map((d) => d.trim()).filter(Boolean))
    ).sort();

    setIsInlineSaving(true);
    try {
      await onUpdateCustomer(customer.id, {
        blog_name: customer.blog_name,
        author: customer.author,
        username: customer.username,
        email: customer.email,
        relevance_keyword: customer.relevance_keyword,
        search_keyword: customer.search_keyword || '',
        grade: customer.grade,
        total_score: customer.total_score || 0,
        category: customer.category,
        followers: customer.followers,
        total_posts: customer.total_posts,
        is_sent: customer.is_sent,
        sent_date: customer.sent_date,
        sent_email: customer.sent_email,
        visit_date: normalizedDates[normalizedDates.length - 1] || '',
        visit_dates: normalizedDates,
        real_name: inlineEditDraft.real_name.trim(),
        age: inlineEditDraft.age.trim(),
        phone: inlineEditDraft.phone.trim(),
        memo: inlineEditDraft.memo.trim(),
        relevance_links: customer.relevance_links || [],
        source: customer.source
      });
      cancelInlineEdit();
    } catch (err) {
      console.error('Inline row save error:', err);
    } finally {
      setIsInlineSaving(false);
    }
  };

  const handleToggleSelectAll = () => {
    if (filteredCustomers.length > 0 && selectedIds.size === filteredCustomers.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredCustomers.map((c) => c.id).filter((id): id is string => Boolean(id))));
    }
  };

  const handleToggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    await onDeleteCustomersBatch(ids);
    setSelectedIds(new Set());
  };

  return (
    <div className="flex-1 min-h-0 h-full flex flex-col gap-2">
      {/* Header & Summary Panel */}
      <div className="shrink-0 bg-white rounded-xl border border-slate-200 shadow-xs px-3 py-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
            <h1 className="text-base font-bold text-slate-900 flex items-center gap-1.5 shrink-0">
              <Store className="w-4 h-4 text-amber-600" />
              <span>매장방문 블로거</span>
            </h1>
            <p className="text-[13px] text-gray-600 truncate">
              매장연관성 블로거 자동 누적 · 방문일자/발송 관리 및 수기 등록
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                onScanDbRelevance(keywordFilterOptions.length > 0 ? Array.from(selectedKeywords) : undefined)
              }
              disabled={isScanningDb}
              className="h-8 px-3 bg-amber-600 hover:bg-amber-700 disabled:bg-amber-400 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {isScanningDb ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>
                {isScanningDb
                  ? scanProgress.total > 0
                    ? `네이버 전체 탐색 중 (${scanProgress.current}/${scanProgress.total})`
                    : '네이버 전체 블로그 검색 중...'
                  : '매장연관고객찾기'}
              </span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="h-8 px-3 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>수기 등록</span>
            </button>

            {onApplySheetImport && (
              <button
                type="button"
                onClick={() => setIsSheetImportModalOpen(true)}
                className="h-8 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>시트 일괄 업데이트</span>
              </button>
            )}

            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="h-8 px-3 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>선택 삭제 ({selectedIds.size})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onExportExcel(filteredCustomers)}
              disabled={filteredCustomers.length === 0}
              className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>엑셀 다운로드 (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* Unified Single Summary & Keyword Filter Box */}
        <div className="mt-2.5 inline-flex flex-wrap items-center gap-x-3 gap-y-1.5 max-w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5">
          <div className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-xs font-medium text-gray-600">등록 고객</span>
            <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">{stats.total}명</span>
            <span className="text-xs text-gray-600 tabular-nums">
              (자동 {stats.autoCount}·수기 {stats.manualCount})
            </span>
          </div>

          <span className="hidden sm:inline-block h-3.5 w-px bg-slate-200" aria-hidden="true" />

          <div className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-xs font-medium text-gray-600">이메일 발송기록</span>
            <span className="text-sm font-bold text-emerald-700 font-mono tabular-nums">{stats.sentCount}명</span>
            <span className="text-xs text-gray-600 tabular-nums">
              (미확인 {Math.max(0, stats.total - stats.sentCount)})
            </span>
          </div>

          <span className="hidden sm:inline-block h-3.5 w-px bg-slate-200" aria-hidden="true" />

          <div className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-xs font-medium text-gray-600">방문 완료</span>
            <span className="text-sm font-bold text-brand-700 font-mono tabular-nums">{stats.visitedCount}명</span>
            <span className="text-xs text-gray-600 tabular-nums">
              ({stats.total > 0 ? Math.round((stats.visitedCount / stats.total) * 100) : 0}%)
            </span>
          </div>

          <span className="hidden sm:inline-block h-3.5 w-px bg-slate-200" aria-hidden="true" />

          <div className="inline-flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="text-xs font-medium text-gray-600 whitespace-nowrap">연관 키워드</span>
            {keywordFilterOptions.length > 0 ? (
              <>
                {keywordFilterOptions.map((opt) => {
                  const isChecked = selectedKeywords.has(opt.keyword);
                  return (
                    <label
                      key={opt.norm}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-xs font-medium transition-colors cursor-pointer select-none ${
                        isChecked
                          ? 'bg-brand-50 border-brand-300 text-brand-800'
                          : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => handleToggleKeywordFilter(opt.keyword)}
                        className="w-3 h-3 rounded cursor-pointer accent-brand-600"
                      />
                      <span className="truncate max-w-[110px]" title={opt.keyword}>
                        {opt.keyword}
                      </span>
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isChecked ? 'text-brand-600 font-semibold' : 'text-gray-600'
                        }`}
                      >
                        {opt.count}
                      </span>
                    </label>
                  );
                })}
                {selectedKeywords.size === keywordFilterOptions.length ? (
                  <button
                    type="button"
                    onClick={() => setSelectedKeywords(new Set())}
                    className="text-xs font-semibold text-gray-600 hover:text-slate-900 cursor-pointer whitespace-nowrap ml-0.5"
                  >
                    전체해제
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSelectedKeywords(new Set(keywordFilterOptions.map((o) => o.keyword)))}
                    className="text-xs font-semibold text-brand-600 hover:text-brand-700 cursor-pointer whitespace-nowrap ml-0.5"
                  >
                    전체선택
                  </button>
                )}
              </>
            ) : (
              <span className="text-xs font-semibold text-slate-700">미설정</span>
            )}
          </div>
        </div>

        {/* Search & Filter Controls */}
        <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-col md:flex-row gap-2 items-stretch md:items-center justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="블로그명, 닉네임, 아이디, 이메일, 연관성키워드 검색..."
              className="w-full h-8 pl-8 pr-2.5 text-[13px] text-slate-800 placeholder:text-gray-500 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value as any)}
              className="h-8 px-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
            >
              <option value="ALL">전체 등급</option>
              <option value="S">S등급</option>
              <option value="A">A등급</option>
              <option value="B">B등급</option>
              <option value="C">C등급</option>
            </select>

            <select
              value={sentFilter}
              onChange={(e) => setSentFilter(e.target.value as any)}
              className="h-8 px-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
            >
              <option value="ALL">발송여부 전체</option>
              <option value="SENT">발송완료</option>
              <option value="UNSENT">미확인</option>
            </select>

            <select
              value={visitFilter}
              onChange={(e) => setVisitFilter(e.target.value as any)}
              className="h-8 px-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
            >
              <option value="ALL">방문여부 전체</option>
              <option value="VISITED">방문완료</option>
              <option value="NOT_VISITED">미방문</option>
            </select>
          </div>
        </div>

        {attachedSheetBanner &&
          (attachedSheetBanner.isAutoSyncing ||
            attachedSheetBanner.pendingCreateCount > 0 ||
            attachedSheetBanner.pendingUpdateCount > 0 ||
            attachedSheetBanner.autoUpdatedCount > 0) && (
            <div className="mt-2.5 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-emerald-900 min-w-0">
                {attachedSheetBanner.isAutoSyncing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 shrink-0" />
                    <span className="font-semibold">첨부 시트 데이터를 기존 고객에 자동 반영하는 중...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>
                      {attachedSheetBanner.autoUpdatedCount > 0 && (
                        <>
                          첨부 시트에서 기존 고객{' '}
                          <strong className="font-mono">{attachedSheetBanner.autoUpdatedCount}명</strong>의 방문이력·연락처·메모를 업데이트했습니다.{' '}
                        </>
                      )}
                      {attachedSheetBanner.pendingCreateCount > 0 && (
                        <>
                          아직 등록되지 않은 방문/특이사항 블로거{' '}
                          <strong className="font-mono">{attachedSheetBanner.pendingCreateCount}명</strong>도 한 번에 추가할 수 있습니다.
                        </>
                      )}
                      {attachedSheetBanner.autoUpdatedCount === 0 &&
                        attachedSheetBanner.pendingCreateCount === 0 &&
                        attachedSheetBanner.pendingUpdateCount > 0 && (
                          <>
                            첨부 시트에서 업데이트 가능한 고객{' '}
                            <strong className="font-mono">{attachedSheetBanner.pendingUpdateCount}명</strong>이 감지되었습니다.
                          </>
                        )}
                    </span>
                  </>
                )}
              </div>
              {!attachedSheetBanner.isAutoSyncing && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {onApplySheetImport &&
                    (attachedSheetBanner.pendingCreateCount > 0 || attachedSheetBanner.pendingUpdateCount > 0) && (
                      <button
                        type="button"
                        onClick={() => setIsSheetImportModalOpen(true)}
                        className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
                      >
                        확인 및 일괄 반영
                      </button>
                    )}
                  {onDismissAttachedBanner && (
                    <button
                      type="button"
                      onClick={onDismissAttachedBanner}
                      className="p-1 text-emerald-700 hover:bg-emerald-100 rounded cursor-pointer"
                      title="알림 닫기"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
      </div>

      {/* Table Card */}
      <div className="flex-1 flex flex-col min-h-0 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {filteredCustomers.length === 0 ? (
          <div className="flex-1 min-h-0 px-6 py-12 flex flex-col items-center justify-center text-center">
            <Store className="w-10 h-10 text-slate-300 mx-auto stroke-1" />
            <div className="mt-3 text-sm font-semibold text-slate-700">
              {customers.length === 0
                ? '아직 등록된 매장연관성 고객이 없습니다.'
                : keywordFilterOptions.length > 0 && selectedKeywords.size === 0
                ? '체크된 연관 키워드가 없습니다.'
                : '조건에 맞는 고객 데이터가 없습니다.'}
            </div>
            <p className="mt-1 text-[13px] text-gray-600 leading-relaxed">
              {customers.length === 0
                ? '네이버 전체 블로그에서 현재 설정된 매장연관 키워드로 작성한 블로거를 찾아 자동으로 등록할 수 있습니다.'
                : keywordFilterOptions.length > 0 && selectedKeywords.size === 0
                ? '상단 연관 키워드 체크박스를 선택하면 해당 고객 목록이 표시됩니다.'
                : '체크박스 필터, 검색어 또는 등급/방문 조건을 변경해보세요.'}
            </p>
            {keywordFilterOptions.length > 0 && selectedKeywords.size === 0 ? (
              <button
                type="button"
                onClick={() => setSelectedKeywords(new Set(keywordFilterOptions.map((o) => o.keyword)))}
                className="mt-4 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>전체 키워드 선택</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onScanDbRelevance(keywordFilterOptions.length > 0 ? Array.from(selectedKeywords) : undefined)
                }
                disabled={isScanningDb}
                className="mt-4 h-9 px-4 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-400 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isScanningDb ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                <span>
                  {isScanningDb
                    ? scanProgress.total > 0
                      ? `네이버 전체 탐색 중 (${scanProgress.current}/${scanProgress.total})`
                      : '네이버 전체 블로그 검색 중...'
                    : '매장연관고객찾기'}
                </span>
              </button>
            )}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto custom-scrollbar table-scrollbar-bottom">
            <table className="w-full text-left text-[13px] whitespace-nowrap border-collapse">
              <thead className="bg-slate-800 text-white border-b border-slate-900 sticky top-0 z-20 font-semibold">
                <tr>
                  <th className="px-3 py-3 text-center w-10 border-r border-slate-700">
                    <input
                      type="checkbox"
                      checked={filteredCustomers.length > 0 && selectedIds.size === filteredCustomers.length}
                      onChange={handleToggleSelectAll}
                      className="rounded cursor-pointer"
                    />
                  </th>
                  <th className="px-2.5 py-3 text-center w-14 border-r border-slate-700">구분</th>
                  <th className="px-3.5 py-3 min-w-[160px] border-r border-slate-700">블로그 / 닉네임</th>
                  <th className="px-3 py-3 min-w-[110px] border-r border-slate-700">아이디</th>
                  <th className="px-3.5 py-3 min-w-[160px] border-r border-slate-700">이메일</th>
                  <th className="px-3.5 py-3 min-w-[210px] border-r border-slate-700">
                    <div className="inline-flex items-center gap-1">
                      <span>우리 연관 글(연관키워드검색)</span>
                      <span className="text-[10px] font-medium text-amber-300">↓최신순</span>
                    </div>
                  </th>
                  <th className="px-2.5 py-3 text-center w-20 border-r border-slate-700">등급</th>
                  <th className="px-3 py-3 border-r border-slate-700">카테고리</th>
                  <th className="px-2.5 py-3 text-right border-r border-slate-700">이웃수</th>
                  <th className="px-2.5 py-3 text-right border-r border-slate-700">전체글</th>
                  <th className="px-3 py-3 min-w-[165px] border-r border-slate-700">이메일 발송기록</th>
                  <th className="px-3 py-3 min-w-[115px] border-r border-slate-700">이름</th>
                  <th className="px-2.5 py-3 min-w-[100px] border-r border-slate-700">나이(세대)</th>
                  <th className="px-3 py-3 min-w-[140px] border-r border-slate-700">연락처</th>
                  <th className="px-3 py-3 min-w-[190px] border-r border-slate-700">메모</th>
                  <th className="px-3 py-3 text-center sticky right-0 bg-slate-800 z-10">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {filteredCustomers.map((c, rowIdx) => {
                  const rowId = c.id || '';
                  const rowKey = rowId || `${c.username}_${c.relevance_keyword}_${rowIdx}`;
                  const isSelected = Boolean(rowId && selectedIds.has(rowId));
                  const sendInfo = sendSummaryByCustomer.get(c) || {
                    sentCount: c.is_sent ? 1 : 0,
                    sentDates: c.sent_date ? [c.sent_date] : []
                  };
                  const isEditingRow = editingRowKey === rowKey;
                  const latestPostMeta =
                    latestPostRankByCustomer.get(c) || getCustomerLatestPostRank(c, resolvedPostDates);
                  return (
                    <tr
                      key={rowId || `${c.username}_${c.relevance_keyword}`}
                      className={`hover:bg-neutral-50 transition-colors ${
                        isEditingRow ? 'bg-brand-50/40' : isSelected ? 'bg-brand-50/60' : ''
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center border-r border-slate-100">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => rowId && handleToggleSelectRow(rowId)}
                          className="rounded cursor-pointer"
                        />
                      </td>

                      <td className="px-2.5 py-2.5 text-center border-r border-slate-100">
                        {c.source === 'manual' ? (
                          <span className="text-[11px] font-semibold text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded">수기</span>
                        ) : (
                          <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">자동</span>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 border-r border-slate-100">
                        {(() => {
                          const blogLink = c.username
                            ? `https://blog.naver.com/${encodeURIComponent(c.username)}`
                            : c.relevance_links?.[0]?.link || '';
                          if (!blogLink) {
                            return (
                              <>
                                <div className="font-semibold text-slate-900 truncate max-w-[170px]" title={c.blog_name}>
                                  {c.blog_name || '-'}
                                </div>
                                <div className="text-xs text-gray-600 truncate max-w-[170px]" title={c.author}>
                                  {c.author || '-'}
                                </div>
                              </>
                            );
                          }
                          return (
                            <a
                              href={blogLink}
                              target="_blank"
                              rel="noreferrer"
                              className="flex flex-col group cursor-pointer"
                              title={`${c.blog_name || c.author || '블로그'} 바로가기 (${blogLink})`}
                            >
                              <span className="font-semibold text-slate-900 group-hover:text-brand-600 group-hover:underline truncate max-w-[170px] flex items-center gap-1 transition-colors">
                                <span className="truncate">{c.blog_name || '-'}</span>
                                <ExternalLink className="w-3 h-3 text-slate-400 group-hover:text-brand-600 shrink-0 transition-colors" />
                              </span>
                              <span
                                className="text-xs text-gray-600 group-hover:text-slate-800 truncate max-w-[170px] transition-colors"
                                title={c.author}
                              >
                                {c.author || '-'}
                              </span>
                            </a>
                          );
                        })()}
                      </td>

                      <td className="px-3 py-2.5 font-mono text-slate-700 border-r border-slate-100">
                        {c.username || '-'}
                      </td>

                      <td className="px-3.5 py-2.5 font-mono text-slate-700 border-r border-slate-100">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate max-w-[140px]" title={c.email}>
                            {c.email || (c.username ? `${c.username}@naver.com` : '-')}
                          </span>
                          {onOpenIndividualEmail && (c.email || c.username) && (
                            <button
                              type="button"
                              onClick={() => onOpenIndividualEmail(c)}
                              className="p-1 text-brand-600 hover:bg-brand-50 rounded transition-colors shrink-0 cursor-pointer"
                              title="1:1 메일 발송"
                            >
                              <Send className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="px-3.5 py-2.5 border-r border-slate-100 align-top">
                        <div className="flex flex-col gap-0.5 max-w-[220px]">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-amber-800 truncate" title={c.relevance_keyword}>
                              {c.relevance_keyword || '-'}
                            </span>
                            {c.relevance_links && c.relevance_links.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => setRelevanceLinksModalCustomer(c)}
                                className="px-1.5 py-0.5 text-[11px] font-mono font-semibold tabular-nums rounded bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 transition-colors shrink-0 cursor-pointer whitespace-nowrap"
                                title="관련 글 제목 보기"
                              >
                                {c.relevance_links.length}건 보기
                              </button>
                            ) : (
                              <span className="text-xs font-mono tabular-nums text-gray-600 shrink-0">0건</span>
                            )}
                          </div>
                          {latestPostMeta.exactDate && (
                            <span className="text-[11px] font-mono tabular-nums text-gray-500">
                              최신글 {latestPostMeta.exactDate}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5 text-center border-r border-slate-100">
                        <div className="flex flex-col items-center gap-0.5">
                          {getGradeBadge(c.grade)}
                          {typeof c.total_score === 'number' && c.total_score > 0 && (
                            <span className="text-xs font-mono tabular-nums text-gray-600">{c.total_score}점</span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-2.5 text-slate-600 border-r border-slate-100">{c.category || '-'}</td>

                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-700 border-r border-slate-100">
                        {c.followers || '0'}
                      </td>

                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-700 border-r border-slate-100">
                        {c.total_posts || '0'}
                      </td>

                      <td className="px-3 py-2.5 border-r border-slate-100 align-top">
                        {sendInfo.sentDates.length > 0 ? (
                          <div className="flex flex-col gap-1 font-mono tabular-nums text-xs text-emerald-700">
                            {sendInfo.sentDates.map((dt, dateIdx) => (
                              <div
                                key={`${dt}_${dateIdx}`}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                                <span>{dt}</span>
                              </div>
                            ))}
                          </div>
                        ) : sendInfo.sentCount > 0 ? (
                          <div className="inline-flex items-center gap-1 text-emerald-700 font-medium text-xs whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                            <span>발송완료</span>
                          </div>
                        ) : (
                          <span className="text-gray-600">미확인</span>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 border-r border-slate-100 align-top">
                        {isEditingRow ? (
                          <input
                            type="text"
                            value={inlineEditDraft.real_name}
                            onChange={(e) =>
                              setInlineEditDraft((prev) => ({ ...prev, real_name: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveInlineRow(c);
                              if (e.key === 'Escape') cancelInlineEdit();
                            }}
                            placeholder="이름"
                            className="w-full h-7 px-2 text-xs text-slate-800 placeholder:text-gray-400 bg-white border border-brand-300 focus:border-brand-500 rounded focus:outline-none focus:ring-2 focus:ring-brand-500/20 transition-colors"
                          />
                        ) : (
                          <span className="text-xs text-slate-800">
                            {c.real_name ? c.real_name : <span className="text-slate-400">-</span>}
                          </span>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 border-r border-slate-100 align-top">
                        {isEditingRow ? (
                          <select
                            value={inlineEditDraft.age}
                            onChange={(e) =>
                              setInlineEditDraft((prev) => ({ ...prev, age: e.target.value }))
                            }
                            className={`w-full h-7 px-1.5 text-xs rounded border border-brand-300 focus:border-brand-500 bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 transition-colors cursor-pointer ${
                              inlineEditDraft.age ? 'text-slate-800 font-medium' : 'text-gray-600'
                            }`}
                          >
                            <option value="">선택</option>
                            {inlineEditDraft.age &&
                              !(AGE_GROUP_OPTIONS as readonly string[]).includes(inlineEditDraft.age) && (
                                <option value={inlineEditDraft.age}>{inlineEditDraft.age}</option>
                              )}
                            {AGE_GROUP_OPTIONS.map((group) => (
                              <option key={group} value={group}>
                                {group}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs text-slate-800">
                            {c.age ? c.age : <span className="text-slate-400">-</span>}
                          </span>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 border-r border-slate-100 align-top">
                        {isEditingRow ? (
                          <input
                            type="text"
                            value={inlineEditDraft.phone}
                            onChange={(e) =>
                              setInlineEditDraft((prev) => ({ ...prev, phone: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveInlineRow(c);
                              if (e.key === 'Escape') cancelInlineEdit();
                            }}
                            placeholder="010-0000-0000"
                            className="w-full h-7 px-2 text-xs font-mono tabular-nums text-slate-800 placeholder:text-gray-400 bg-white border border-brand-300 focus:border-brand-500 rounded focus:outline-none focus:ring-2 focus:ring-brand-500/20 transition-colors"
                          />
                        ) : (
                          <span className="text-xs font-mono tabular-nums text-slate-800">
                            {c.phone ? c.phone : <span className="text-slate-400">-</span>}
                          </span>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 border-r border-slate-100 align-top">
                        {isEditingRow ? (
                          <input
                            type="text"
                            value={inlineEditDraft.memo}
                            onChange={(e) =>
                              setInlineEditDraft((prev) => ({ ...prev, memo: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveInlineRow(c);
                              if (e.key === 'Escape') cancelInlineEdit();
                            }}
                            placeholder="메모 입력"
                            title={inlineEditDraft.memo}
                            className="w-full h-7 px-2 text-xs text-slate-700 placeholder:text-gray-400 bg-white border border-brand-300 focus:border-brand-500 rounded focus:outline-none focus:ring-2 focus:ring-brand-500/20 transition-colors"
                          />
                        ) : (
                          <div
                            className="text-xs text-slate-700 truncate max-w-[200px]"
                            title={c.memo || ''}
                          >
                            {c.memo ? c.memo : <span className="text-slate-400">-</span>}
                          </div>
                        )}
                      </td>

                      <td
                        className={`px-3 py-2.5 text-center sticky right-0 align-top ${
                          isEditingRow ? 'bg-brand-50' : 'bg-white'
                        }`}
                      >
                        {isEditingRow ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleSaveInlineRow(c)}
                              disabled={isInlineSaving}
                              className="h-7 px-2 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-300 text-white text-[11px] font-semibold rounded inline-flex items-center gap-1 transition-colors cursor-pointer"
                              title="수정 내용 저장"
                            >
                              {isInlineSaving ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Check className="w-3 h-3" />
                              )}
                              <span>저장</span>
                            </button>
                            <button
                              type="button"
                              onClick={cancelInlineEdit}
                              disabled={isInlineSaving}
                              className="h-7 px-2 bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 text-[11px] font-semibold rounded inline-flex items-center gap-0.5 transition-colors cursor-pointer"
                              title="수정 취소"
                            >
                              <X className="w-3 h-3" />
                              <span>취소</span>
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startInlineEdit(c, rowKey)}
                              className="p-1.5 text-slate-500 hover:text-brand-600 hover:bg-brand-50 rounded transition-colors cursor-pointer"
                              title="정보 수정"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => rowId && onDeleteCustomer(rowId)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                              title="고객 삭제"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
        )}
    </div>

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh] border border-slate-200">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Store className="w-5 h-5 text-amber-600" />
                <span>{editingCustomer ? '매장연관성 고객 정보 수정' : '매장연관성 고객 수기 등록'}</span>
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitModal} className="p-6 overflow-y-auto custom-scrollbar space-y-4">
              {formError && (
                <div className="px-3.5 py-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium rounded-lg">
                  {formError}
                </div>
              )}

              {isAutoLocked ? (
                <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-lg flex items-start gap-2">
                  <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-[13px]">자동 수집 항목 수정 비활성화</div>
                    <div className="text-[13px] text-amber-900 mt-0.5 leading-relaxed">
                      크롤링 및 저장내용 보기에서 불러온 블로거·발송 정보는 수정할 수 없으며, 방문 이력과 개인정보(이름·나이·연락처·메모)만 입력/수정 가능합니다.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl border border-brand-200 bg-brand-50/50 space-y-2">
                  <label className="block text-xs font-bold text-slate-800">
                    블로그 글 URL / 아이디로 정보 자동 불러오기
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={bloggerLookupInput}
                      onChange={(e) => setBloggerLookupInput(e.target.value)}
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData('text').trim();
                        if (/^https?:\/\//i.test(pasted)) {
                          e.preventDefault();
                          setBloggerLookupInput(pasted);
                          handleLookupBloggerInfo(pasted);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleLookupBloggerInfo();
                        }
                      }}
                      placeholder="블로거의 게시글 URL 아무거나 또는 블로그 아이디 붙여넣기..."
                      className="flex-1 h-9 px-3 text-[13px] text-slate-800 placeholder:text-gray-500 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleLookupBloggerInfo()}
                      disabled={isLookingUpBlogger || !bloggerLookupInput.trim()}
                      className="h-9 px-3.5 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      {isLookingUpBlogger ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                      <span>{isLookingUpBlogger ? '불러오는 중...' : '정보 불러오기'}</span>
                    </button>
                  </div>
                  <p className="text-[13px] text-gray-600 leading-relaxed">
                    블로거의 글 주소 아무거나 입력하면 메인 블로그를 찾아 블로그명·닉네임·아이디·이메일·카테고리·이웃수·전체글을 자동으로 채워줍니다.
                  </p>
                  {lookupStatus && (
                    <div
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium ${
                        lookupStatus.type === 'success'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {lookupStatus.message}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">블로그명</label>
                  <input
                    type="text"
                    value={formState.blog_name}
                    onChange={(e) => setFormState({ ...formState, blog_name: e.target.value })}
                    disabled={isAutoLocked}
                    placeholder="예: 뷰티일상 블로그"
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">닉네임</label>
                  <input
                    type="text"
                    value={formState.author}
                    onChange={(e) => setFormState({ ...formState, author: e.target.value })}
                    disabled={isAutoLocked}
                    placeholder="예: 수댕"
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">블로그 아이디</label>
                  <input
                    type="text"
                    value={formState.username}
                    onChange={(e) => setFormState({ ...formState, username: e.target.value })}
                    disabled={isAutoLocked}
                    placeholder="예: sudaang_"
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">이메일</label>
                  <input
                    type="text"
                    value={formState.email}
                    onChange={(e) => setFormState({ ...formState, email: e.target.value })}
                    disabled={isAutoLocked}
                    placeholder="예: sudaang_@naver.com"
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    연관성키워드 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={formState.relevance_keyword}
                    onChange={(e) => setFormState({ ...formState, relevance_keyword: e.target.value })}
                    disabled={isAutoLocked}
                    placeholder="예: 세레니끄산본점"
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">키워드 관련 등급</label>
                  <select
                    value={formState.grade}
                    onChange={(e) => setFormState({ ...formState, grade: e.target.value })}
                    disabled={isAutoLocked}
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                  >
                    {GRADE_OPTIONS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">카테고리</label>
                  <input
                    type="text"
                    value={formState.category}
                    onChange={(e) => setFormState({ ...formState, category: e.target.value })}
                    disabled={isAutoLocked}
                    placeholder="예: 뷰티 / 피부관리"
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">이웃수</label>
                    <input
                      type="text"
                      value={formState.followers}
                      onChange={(e) => setFormState({ ...formState, followers: e.target.value })}
                      disabled={isAutoLocked}
                      placeholder="0"
                      className="w-full h-9 px-3 text-xs font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">전체글</label>
                    <input
                      type="text"
                      value={formState.total_posts}
                      onChange={(e) => setFormState({ ...formState, total_posts: e.target.value })}
                      disabled={isAutoLocked}
                      placeholder="0"
                      className="w-full h-9 px-3 text-xs font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>이메일 발송기록</span>
                  </label>
                  <label
                    className={`h-9 px-3 border rounded-lg flex items-center gap-2 text-xs ${
                      isAutoLocked
                        ? 'bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed'
                        : 'border-slate-300 text-slate-700 cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={formState.is_sent}
                      disabled={isAutoLocked}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setFormState({
                          ...formState,
                          is_sent: checked,
                          sent_date: checked && !formState.sent_date ? formatDateTime(new Date()) : formState.sent_date,
                          sent_email:
                            checked && !formState.sent_email
                              ? formState.email || (formState.username ? `${formState.username}@naver.com` : '')
                              : formState.sent_email
                        });
                      }}
                      className="rounded cursor-pointer disabled:cursor-not-allowed"
                    />
                    <span>{formState.is_sent ? '발송완료' : '미확인'}</span>
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">발송이메일</label>
                  <input
                    type="text"
                    value={formState.sent_email}
                    onChange={(e) => setFormState({ ...formState, sent_email: e.target.value })}
                    disabled={isAutoLocked}
                    placeholder="실제 발송한 이메일 주소"
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">발송일자</label>
                  <input
                    type="text"
                    value={formState.sent_date}
                    onChange={(e) => setFormState({ ...formState, sent_date: e.target.value })}
                    disabled={isAutoLocked}
                    placeholder="예: 2026-11-16 14:30:00"
                    className="w-full h-9 px-3 text-xs font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:border-slate-200 disabled:cursor-not-allowed"
                  />
                  {editingCustomer && (sendSummaryByCustomer.get(editingCustomer)?.sentDates.length || 0) > 0 && (
                    <div className="mt-1.5 text-xs text-emerald-700 space-y-0.5 font-mono tabular-nums">
                      {(sendSummaryByCustomer.get(editingCustomer)?.sentDates || []).map((dt, idx) => (
                        <div key={`${dt}_${idx}`}>{dt}</div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <span>방문일 입력</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="date"
                        value={modalVisitInput}
                        onChange={(e) => setModalVisitInput(e.target.value)}
                        className="flex-1 h-9 px-3 text-xs font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                      <button
                        type="button"
                        onClick={handleAddModalVisitDate}
                        disabled={!modalVisitInput.trim()}
                        className="h-9 px-3 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>추가</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between">
                      <span>방문 이력</span>
                      <span className="text-[11px] font-semibold text-brand-700 tabular-nums">
                        {(formState.visit_dates || []).length > 0
                          ? `${(formState.visit_dates || []).length}회 방문`
                          : '미방문'}
                      </span>
                    </label>
                    <div className="min-h-9 p-2 border border-slate-200 rounded-lg bg-slate-50/70 space-y-1">
                      {(formState.visit_dates || []).length > 0 ? (
                        (formState.visit_dates || []).map((vd, vIdx) => (
                          <div
                            key={`${vd}_${vIdx}`}
                            className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-700 bg-white px-2 py-1 rounded border border-slate-200"
                          >
                            <span>{vd}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveModalVisitDate(vd)}
                              className="p-0.5 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                              title="방문일 삭제"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))
                      ) : (
                        <div className="text-[13px] text-gray-600 py-0.5 px-1 leading-relaxed">
                          등록된 방문일이 없습니다. 왼쪽에서 날짜를 선택해 추가하세요.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="text-xs font-bold text-slate-800">블로거 개인정보 관리</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">이름</label>
                    <input
                      type="text"
                      value={formState.real_name || ''}
                      onChange={(e) => setFormState({ ...formState, real_name: e.target.value })}
                      placeholder="예: 김민지"
                      className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">나이 (세대)</label>
                    <select
                      value={formState.age || ''}
                      onChange={(e) => setFormState({ ...formState, age: e.target.value })}
                      className="w-full h-9 px-2.5 text-xs bg-white text-slate-800 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer"
                    >
                      <option value="">세대 선택 안함</option>
                      {formState.age && !(AGE_GROUP_OPTIONS as readonly string[]).includes(formState.age) && (
                        <option value={formState.age}>{formState.age}</option>
                      )}
                      {AGE_GROUP_OPTIONS.map((group) => (
                        <option key={group} value={group}>
                          {group}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">연락처</label>
                    <input
                      type="text"
                      value={formState.phone || ''}
                      onChange={(e) => setFormState({ ...formState, phone: e.target.value })}
                      placeholder="예: 010-1234-5678"
                      className="w-full h-9 px-3 text-xs font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">메모</label>
                  <textarea
                    rows={2}
                    value={formState.memo || ''}
                    onChange={(e) => setFormState({ ...formState, memo: e.target.value })}
                    placeholder="체험단 진행 메모 또는 특이사항을 입력하세요..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="h-9 px-4 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="h-9 px-4 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {isSaving ? '저장 중...' : editingCustomer ? '수정 저장' : '고객 등록'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Related Posts Popup Modal */}
      {relevanceLinksModalCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          onClick={() => setRelevanceLinksModalCustomer(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[80vh] border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>연관성 관련 글 목록</span>
                  <span className="text-xs font-mono font-semibold tabular-nums text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                    {relevanceLinksModalCustomer.relevance_links?.length || 0}건
                  </span>
                </h2>
                <p className="mt-1 text-[13px] text-gray-600 truncate">
                  {relevanceLinksModalCustomer.blog_name || relevanceLinksModalCustomer.author || relevanceLinksModalCustomer.username}
                  {relevanceLinksModalCustomer.username ? ` (@${relevanceLinksModalCustomer.username})` : ''}
                  {' · '}
                  <span className="font-semibold text-amber-800">{relevanceLinksModalCustomer.relevance_keyword}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRelevanceLinksModalCustomer(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto custom-scrollbar divide-y divide-slate-100">
              {relevanceLinksModalCustomer.relevance_links && relevanceLinksModalCustomer.relevance_links.length > 0 ? (
                relevanceLinksModalCustomer.relevance_links
                  .slice()
                  .sort((a, b) => {
                    const aMeta = getLinkSortMeta(a, resolvedPostDates);
                    const bMeta = getLinkSortMeta(b, resolvedPostDates);
                    if (aMeta.effectiveMs !== bMeta.effectiveMs) return bMeta.effectiveMs - aMeta.effectiveMs;
                    return bMeta.logNo - aMeta.logNo;
                  })
                  .map((item, idx) => {
                    const displayDate = item.postDate || resolvedPostDates[item.link] || '';
                    return (
                    <a
                      key={`${item.link}-${idx}`}
                      href={item.link}
                      target="_blank"
                      rel="noreferrer"
                      className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3 group"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="text-[13px] font-mono font-semibold tabular-nums text-gray-600 mt-0.5 shrink-0">
                          {idx + 1}.
                        </span>
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-slate-800 group-hover:text-brand-600 group-hover:underline break-words">
                            {item.title || '제목 없음'}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-xs font-mono text-gray-600">
                            {displayDate && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold shrink-0">
                                {displayDate}
                              </span>
                            )}
                            <span className="truncate">{item.link}</span>
                          </div>
                        </div>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-gray-500 group-hover:text-brand-600 shrink-0 mt-0.5" />
                    </a>
                    );
                  })
              ) : (
                <div className="py-8 text-center text-[13px] text-gray-600">표시할 관련 글이 없습니다.</div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-white flex justify-end">
              <button
                type="button"
                onClick={() => setRelevanceLinksModalCustomer(null)}
                className="h-8 px-4 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {onApplySheetImport && (
        <CrmSheetImportModal
          isOpen={isSheetImportModalOpen}
          onClose={() => setIsSheetImportModalOpen(false)}
          customers={customers}
          storeKeyword={storeKeyword}
          onApplyBatchImport={onApplySheetImport}
        />
      )}
    </div>
  );
};
