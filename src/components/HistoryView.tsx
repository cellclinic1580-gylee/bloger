import React, { useMemo, useState } from 'react';
import {
  Search,
  Clock,
  FolderOpen,
  RotateCcw,
  Trash2,
  CheckCircle2,
  Send,
  Sparkles,
  X,
  Plus,
  Download,
  Mail,
  ExternalLink,
  ChevronDown,
  Loader2
} from 'lucide-react';
import { BlogResult, SearchHistoryItem } from '../types';

interface HistoryViewProps {
  searchHistory: SearchHistoryItem[];
  loading: boolean;
  isItemSavedInDb: (item: SearchHistoryItem) => boolean;
  getItemEmailSentCount: (item: SearchHistoryItem) => number;
  formatHistoryDateTime: (ts: string) => string;
  getGradeBadge?: (grade?: string) => React.ReactNode;
  scoreWeights?: { rank: number; suitability: number; quality: number };
  contactHistorySet?: Set<string>;
  contactSentDateMap?: Map<string, string>;
  onLoadHistoryResults?: (item: SearchHistoryItem) => void;
  onReSearchFromHistory: (item: SearchHistoryItem) => void;
  onQuickSaveHistoryToDb: (
    item: SearchHistoryItem,
    e: React.MouseEvent,
    selectedResults?: BlogResult[]
  ) => void | Promise<void>;
  onDeleteHistoryItem: (id: string, e: React.MouseEvent) => void;
  onClearAllHistory: () => void;
  onGoToNewSearch: () => void;
  onOpenIndividualEmail?: (blogger: BlogResult, keywordOverride?: string) => void;
  onOpenTemplatePicker?: () => void;
  onExportHistoryExcel?: (item: SearchHistoryItem) => void;
  onBatchSendHistoryEmail?: (item: SearchHistoryItem) => void;
  isSendingBatch?: boolean;
  batchProgress?: { current: number; total: number };
  activeTemplateName?: string;
  gmailRepliedEmailSet?: Set<string>;
  gmailBouncedEmailSet?: Set<string>;
  gmailBouncedReasonMap?: Map<string, string>;
  userReadEmailSet?: Set<string>;
  onToggleReadStatus?: (key: string) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  searchHistory,
  loading,
  isItemSavedInDb,
  getItemEmailSentCount,
  formatHistoryDateTime,
  getGradeBadge,
  scoreWeights = { rank: 50, suitability: 30, quality: 20 },
  contactHistorySet = new Set<string>(),
  contactSentDateMap,
  onReSearchFromHistory,
  onQuickSaveHistoryToDb,
  onDeleteHistoryItem,
  onClearAllHistory,
  onGoToNewSearch,
  onOpenIndividualEmail,
  onOpenTemplatePicker,
  onExportHistoryExcel,
  onBatchSendHistoryEmail,
  isSendingBatch = false,
  batchProgress = { current: 0, total: 0 },
  activeTemplateName,
  gmailRepliedEmailSet = new Set<string>(),
  gmailBouncedEmailSet = new Set<string>(),
  gmailBouncedReasonMap = new Map<string, string>(),
  userReadEmailSet = new Set<string>(),
  onToggleReadStatus
}) => {
  const [filterKeyword, setFilterKeyword] = useState('');
  const [criteriaFilter, setCriteriaFilter] = useState<'ALL' | 'PC' | 'VIEW' | 'Mobile'>('ALL');
  const [previewHistoryItem, setPreviewHistoryItem] = useState<SearchHistoryItem | null>(null);
  const [modalQuery, setModalQuery] = useState('');
  const [modalGradeFilter, setModalGradeFilter] = useState<'ALL' | 'S' | 'A' | 'B' | 'C'>('ALL');
  const [isModalSaveSelectMode, setIsModalSaveSelectMode] = useState(false);
  const [selectedModalSaveKeys, setSelectedModalSaveKeys] = useState<Set<string>>(new Set());
  const [isModalSaving, setIsModalSaving] = useState(false);

  const getModalRowKey = (r: BlogResult, idx?: number) =>
    `${(r.username || '').trim().toLowerCase()}__${r.rank ?? ''}__${r.url || idx || ''}`;

  const closePreviewModal = () => {
    setPreviewHistoryItem(null);
    setIsModalSaveSelectMode(false);
    setSelectedModalSaveKeys(new Set());
  };

  const enterModalSaveSelectMode = () => {
    const allRows = activePreviewItem?.results || [];
    if (allRows.length === 0) return;
    setSelectedModalSaveKeys(new Set(allRows.map((r, idx) => getModalRowKey(r, idx))));
    setIsModalSaveSelectMode(true);
  };

  const cancelModalSaveSelectMode = () => {
    setIsModalSaveSelectMode(false);
    setSelectedModalSaveKeys(new Set());
  };

  const toggleModalSaveRow = (key: string) => {
    setSelectedModalSaveKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAllModalSaveRows = () => {
    const visibleKeys = filteredModalResults.map((r, idx) => getModalRowKey(r, idx));
    const allVisibleSelected = visibleKeys.length > 0 && visibleKeys.every((k) => selectedModalSaveKeys.has(k));
    setSelectedModalSaveKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleKeys.forEach((k) => next.delete(k));
      } else {
        visibleKeys.forEach((k) => next.add(k));
      }
      return next;
    });
  };

  const handleConfirmModalSave = async (e: React.MouseEvent) => {
    if (!activePreviewItem) return;
    const allRows = activePreviewItem.results || [];
    const chosen = allRows.filter((r, idx) => selectedModalSaveKeys.has(getModalRowKey(r, idx)));
    if (chosen.length === 0) return;
    setIsModalSaving(true);
    try {
      await onQuickSaveHistoryToDb(activePreviewItem, e, chosen);
      setIsModalSaveSelectMode(false);
      setSelectedModalSaveKeys(new Set());
    } finally {
      setIsModalSaving(false);
    }
  };

  const activePreviewItem = useMemo(() => {
    if (!previewHistoryItem) return null;
    return searchHistory.find((h) => h.id === previewHistoryItem.id) || previewHistoryItem;
  }, [previewHistoryItem, searchHistory]);

  const computeWeighted = (r: BlogResult) => {
    const rawExp = r.exposure_score ?? 0;
    const rawSuit = r.suitability_score ?? 0;
    const rawQual = r.quality_score ?? 0;
    const exp = scoreWeights.rank === 50 ? rawExp : Math.round((rawExp / 50) * scoreWeights.rank);
    const suit = scoreWeights.suitability === 30 ? rawSuit : Math.round((rawSuit / 30) * scoreWeights.suitability);
    const qual = scoreWeights.quality === 20 ? rawQual : Math.round((rawQual / 20) * scoreWeights.quality);
    const hasSubScores =
      typeof r.exposure_score === 'number' ||
      typeof r.suitability_score === 'number' ||
      typeof r.quality_score === 'number';
    const total = hasSubScores ? exp + suit + qual : r.total_score ?? 0;
    let grade = r.grade || 'B등급';
    if (hasSubScores) {
      if (total >= 80) grade = 'S등급';
      else if (total >= 60) grade = 'A등급';
      else if (total >= 40) grade = 'B등급';
      else grade = 'C등급';
    }
    return { exp, suit, qual, total, grade };
  };

  const renderGradeBadge = (grade?: string) => {
    if (getGradeBadge) return getGradeBadge(grade);
    const g = grade || 'B등급';
    const cls = g.startsWith('S')
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 font-bold'
      : g.startsWith('A')
      ? 'bg-brand-50 text-brand-800 border-brand-200 font-bold'
      : g.startsWith('B')
      ? 'bg-amber-50 text-amber-800 border-amber-200 font-semibold'
      : 'bg-slate-100 text-slate-700 border-slate-200 font-medium';
    return (
      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs border ${cls}`}>
        {g}
      </span>
    );
  };

  const formatTimeOnly = (raw?: any): string => {
    if (!raw) return '-';
    const str = String(raw).trim();
    if (!str || str === '-') return '-';

    const ampmMatch = str.match(/(오전|오후)\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (ampmMatch) {
      let hh = parseInt(ampmMatch[2], 10);
      if (ampmMatch[1] === '오후' && hh < 12) hh += 12;
      if (ampmMatch[1] === '오전' && hh === 12) hh = 0;
      const sec = ampmMatch[4] ? `:${ampmMatch[4]}` : '';
      return `${String(hh).padStart(2, '0')}:${ampmMatch[3]}${sec}`;
    }

    const timeMatch = str.match(/(?:^|\s)(\d{2}:\d{2}(?::\d{2})?)\s*$/);
    if (timeMatch) return timeMatch[1];

    if (raw.toDate && typeof raw.toDate === 'function') {
      const d = raw.toDate();
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    }

    const d = new Date(raw);
    if (isNaN(d.getTime())) return str;
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  };

  const formatSentDateDisplay = (raw?: string | null): string => {
    if (!raw) return '';
    const str = String(raw).trim();
    if (!str || str === '-') return '';
    const match = str.match(/^(\d{4})[.-](\d{1,2})[.-](\d{1,2})/);
    if (match) {
      const yyyy = match[1];
      const mm = match[2].padStart(2, '0');
      const dd = match[3].padStart(2, '0');
      return `${yyyy}.${mm}.${dd}`;
    }
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}.${mm}.${dd}`;
    }
    return str;
  };

  const previewResults = activePreviewItem?.results || [];

  const filteredModalResults = useMemo(() => {
    const q = modalQuery.trim().toLowerCase();
    return previewResults.filter((r) => {
      const w = computeWeighted(r);
      if (modalGradeFilter !== 'ALL' && !w.grade.startsWith(modalGradeFilter)) return false;
      if (!q) return true;
      return (
        (r.blog_name || '').toLowerCase().includes(q) ||
        (r.author || '').toLowerCase().includes(q) ||
        (r.username || '').toLowerCase().includes(q) ||
        (r.contact || '').toLowerCase().includes(q) ||
        (r.category || '').toLowerCase().includes(q) ||
        (r.ai_opinion || r.final_comment || '').toLowerCase().includes(q)
      );
    });
  }, [previewResults, modalQuery, modalGradeFilter, scoreWeights]);

  const previewGradeSummary = useMemo(() => {
    let s = 0;
    let a = 0;
    previewResults.forEach((r) => {
      const w = computeWeighted(r);
      if (w.grade.startsWith('S')) s += 1;
      else if (w.grade.startsWith('A')) a += 1;
    });
    return { s, a };
  }, [previewResults, scoreWeights]);

  const filteredHistory = useMemo(() => {
    const q = filterKeyword.trim().toLowerCase();
    return searchHistory.filter((item) => {
      if (q && !item.keyword.toLowerCase().includes(q)) return false;
      if (criteriaFilter === 'VIEW' && item.searchTab !== 'VIEW') return false;
      if (criteriaFilter === 'Mobile' && !(item.searchTab !== 'VIEW' && item.device === 'Mobile')) return false;
      if (criteriaFilter === 'PC' && !(item.searchTab !== 'VIEW' && item.device === 'PC')) return false;
      return true;
    });
  }, [searchHistory, filterKeyword, criteriaFilter]);

  const getCriteriaLabel = (item: SearchHistoryItem) => {
    if (item.searchTab === 'VIEW') {
      return <span className="font-medium text-brand-700">VIEW 탭</span>;
    }
    if (item.device === 'Mobile') {
      return <span className="font-medium text-emerald-700">모바일 기준</span>;
    }
    return <span className="font-medium text-slate-700">PC 기준</span>;
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Header & Filter Bar */}
        <div className="px-3.5 sm:px-4 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">이전 검사 기록</h2>
            <p className="text-[13px] text-gray-600 mt-0.5 tabular-nums">
              총 {searchHistory.length}건의 검색 이력 · 검색일자, 키워드, 검색 기준, 수집 수, 메일 발송 및 DB 저장 현황을 확인합니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {searchHistory.length > 0 && (
              <button
                type="button"
                onClick={onClearAllHistory}
                className="h-9 px-3 text-rose-600 hover:bg-rose-50 border border-rose-200 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>전체 기록 삭제</span>
              </button>
            )}
            <button
              type="button"
              onClick={onGoToNewSearch}
              className="h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>새 검사 시작</span>
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="px-3.5 sm:px-4 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterKeyword}
              onChange={(e) => setFilterKeyword(e.target.value)}
              placeholder="검색 기록 내 키워드 필터링..."
              className="w-full h-9 pl-9 pr-8 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-800 placeholder:text-gray-500 focus:outline-none focus:border-brand-600"
            />
            {filterKeyword && (
              <button
                type="button"
                onClick={() => setFilterKeyword('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
            {(
              [
                { key: 'ALL', label: '전체 기준' },
                { key: 'PC', label: 'PC 기준' },
                { key: 'VIEW', label: 'VIEW 탭' },
                { key: 'Mobile', label: '모바일 기준' }
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setCriteriaFilter(tab.key)}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  criteriaFilter === tab.key
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Table Content */}
        {searchHistory.length === 0 ? (
          <div className="px-6 py-20 text-center">
            <Clock className="w-10 h-10 text-slate-300 mx-auto mb-3 stroke-[1.5]" />
            <p className="text-sm font-semibold text-slate-700">아직 저장된 검색 기록이 없습니다</p>
            <p className="text-[13px] text-gray-600 mt-1 max-w-sm mx-auto leading-relaxed">
              키워드를 검색하면 검색일시, 검색 조건, 수집수, AI 분석 여부, 이메일 발송 현황이 자동으로 기록됩니다.
            </p>
            <button
              type="button"
              onClick={onGoToNewSearch}
              className="mt-4 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              새 검사 시작하기
            </button>
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="px-6 py-16 text-center text-[13px] text-gray-600">
            선택한 조건과 일치하는 검색 기록이 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left text-[13px] whitespace-nowrap border-collapse">
              <thead className="bg-white border-b border-slate-200 text-gray-700 font-semibold">
                <tr>
                  <th className="px-4 py-3 text-center w-12">No</th>
                  <th className="px-4 py-3 min-w-[180px]">검색일시</th>
                  <th className="px-4 py-3 min-w-[150px]">키워드</th>
                  <th className="px-4 py-3 text-center">검색기준</th>
                  <th className="px-4 py-3 text-right">수집 수</th>
                  <th className="px-4 py-3 text-right">이메일 발송</th>
                  <th className="px-4 py-3 text-center">AI 분석</th>
                  <th className="px-4 py-3 text-center">DB 저장</th>
                  <th className="px-5 py-3 text-right min-w-[200px]">결과보기 및 관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredHistory.map((item, idx) => {
                  const isSaved = isItemSavedInDb(item);
                  const emailSentCount = getItemEmailSentCount(item);

                  return (
                    <tr key={item.id} className="hover:bg-neutral-50 transition-colors">
                      <td className="px-4 py-3 text-center font-mono tabular-nums text-gray-600">
                        {idx + 1}
                      </td>

                      <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                        {formatHistoryDateTime(item.timestamp)}
                      </td>

                      <td className="px-4 py-3 font-semibold text-slate-900 text-sm">
                        {item.keyword}
                      </td>

                      <td className="px-4 py-3 text-center">{getCriteriaLabel(item)}</td>

                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                        {item.resultsCount > 0 ? `${item.resultsCount}건` : `${item.limit}건`}
                      </td>

                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {emailSentCount > 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <Send className="w-3 h-3" />
                            {emailSentCount}건
                          </span>
                        ) : (
                          <span className="text-gray-600">0건</span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-center">
                        {item.useAiAnalysis ? (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                            <Sparkles className="w-3.5 h-3.5" />
                            ON
                          </span>
                        ) : (
                          <span className="text-gray-600">일반 수집</span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-center">
                        {isSaved ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            저장됨
                          </span>
                        ) : item.results && item.results.length > 0 ? (
                          <button
                            type="button"
                            onClick={(e) => onQuickSaveHistoryToDb(item, e)}
                            className="px-2 py-1 bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 border border-slate-200 hover:border-emerald-300 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer"
                          >
                            + DB 저장
                          </button>
                        ) : (
                          <span className="text-gray-600">미저장</span>
                        )}
                      </td>

                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {item.results && item.results.length > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewHistoryItem(item);
                                  setModalQuery('');
                                  setModalGradeFilter('ALL');
                                  setIsModalSaveSelectMode(false);
                                  setSelectedModalSaveKeys(new Set());
                                }}
                                className="h-8 px-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <FolderOpen className="w-3.5 h-3.5 text-brand-600" />
                                <span>결과보기</span>
                              </button>
                              {onBatchSendHistoryEmail && (
                                <button
                                  type="button"
                                  onClick={() => onBatchSendHistoryEmail(item)}
                                  disabled={isSendingBatch}
                                  className="h-8 px-2.5 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                                  title={`${item.keyword} 결과 전체(${item.results.length}건) 일괄 메일 발송`}
                                >
                                  <Send className="w-3 h-3" />
                                  <span>전체 발송</span>
                                </button>
                              )}
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => onReSearchFromHistory(item)}
                            disabled={loading}
                            className="h-8 px-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>재검색</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => onDeleteHistoryItem(item.id, e)}
                            className="h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                            title="이 검색 기록 삭제"
                          >
                            <Trash2 className="w-4 h-4" />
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
      </div>

      {/* History Results Popup Modal */}
      {activePreviewItem && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-8 px-3 sm:px-5 pb-6 bg-slate-900/50 backdrop-blur-xs overflow-y-auto"
          onClick={() => setPreviewHistoryItem(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-[92vw] max-h-[88vh] flex flex-col overflow-hidden border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <FolderOpen className="w-5 h-5 text-brand-600 shrink-0" />
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                    {activePreviewItem.keyword}
                  </h3>
                  <span className="px-2 py-0.5 text-xs font-semibold rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                    {activePreviewItem.searchTab === 'VIEW'
                      ? 'VIEW 탭'
                      : activePreviewItem.device === 'Mobile'
                      ? '모바일 기준'
                      : 'PC 기준'}
                  </span>
                  <span className="text-brand-600 font-mono tabular-nums font-bold text-sm">
                    ({previewResults.length}건)
                  </span>
                </div>
                <p className="text-[13px] text-gray-600 mt-1 tabular-nums">
                  검사일시 {formatHistoryDateTime(activePreviewItem.timestamp)} · AI 분석{' '}
                  {activePreviewItem.useAiAnalysis ? 'ON' : '일반 수집'} · S등급{' '}
                  <strong className="text-emerald-700">{previewGradeSummary.s}명</strong> · A등급{' '}
                  <strong className="text-brand-700">{previewGradeSummary.a}명</strong>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {isItemSavedInDb(activePreviewItem) ? (
                  <span className="h-8.5 px-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>DB 저장됨</span>
                  </span>
                ) : isModalSaveSelectMode ? (
                  <>
                    <button
                      type="button"
                      onClick={handleConfirmModalSave}
                      disabled={selectedModalSaveKeys.size === 0 || isModalSaving}
                      className="h-8.5 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      {isModalSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>저장 ({selectedModalSaveKeys.size}건)</span>
                    </button>
                    <button
                      type="button"
                      onClick={cancelModalSaveSelectMode}
                      disabled={isModalSaving}
                      className="h-8.5 px-3 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>취소</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={enterModalSaveSelectMode}
                    className="h-8.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>검색내용 저장</span>
                  </button>
                )}

                {onOpenTemplatePicker && (
                  <button
                    type="button"
                    onClick={onOpenTemplatePicker}
                    title={`공통 기본 메일 템플릿(초기값): ${activeTemplateName || '기본 템플릿'} (클릭하여 초기값 선택 및 확인)`}
                    className="h-8.5 px-3 bg-white hover:bg-brand-50 text-slate-700 hover:text-brand-700 border border-slate-300 hover:border-brand-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 max-w-[220px]"
                  >
                    <Mail className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                    <span className="truncate">
                      공통 템플릿: {activeTemplateName || '기본 템플릿'}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                  </button>
                )}

                {onBatchSendHistoryEmail && (
                  <button
                    type="button"
                    onClick={() => onBatchSendHistoryEmail(activePreviewItem)}
                    disabled={previewResults.length === 0 || isSendingBatch}
                    className="h-8.5 px-3 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed border border-transparent text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs"
                    title={`현재 검색 기록 결과 전체(${previewResults.length}건) 대상 일괄 메일 발송`}
                  >
                    {isSendingBatch ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>
                          발송 중 {batchProgress?.total ? `(${batchProgress.current}/${batchProgress.total})` : ''}
                        </span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>전체 메일 발송 ({previewResults.length}건)</span>
                      </>
                    )}
                  </button>
                )}

                {onExportHistoryExcel && previewResults.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onExportHistoryExcel(activePreviewItem)}
                    className="h-8.5 px-3 bg-transparent hover:bg-gray-50 border border-gray-600 hover:border-gray-900 text-gray-600 hover:text-gray-900 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>엑셀 다운로드</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={closePreviewModal}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
                  aria-label="닫기"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Search & Grade Filter Bar */}
            <div className="px-5 sm:px-6 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={modalQuery}
                  onChange={(e) => setModalQuery(e.target.value)}
                  placeholder="블로그명, 닉네임, 아이디, 이메일, 의견 검색..."
                  className="w-full h-8.5 pl-9 pr-7 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-800 placeholder:text-gray-400 focus:outline-none focus:border-brand-600"
                />
                {modalQuery && (
                  <button
                    type="button"
                    onClick={() => setModalQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-0.5 p-0.5 bg-neutral-200/80 rounded-md text-xs">
                {(['ALL', 'S', 'A', 'B', 'C'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setModalGradeFilter(g)}
                    className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap cursor-pointer ${
                      modalGradeFilter === g
                        ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {g === 'ALL' ? '전체' : `${g}등급`}
                  </button>
                ))}
              </div>
            </div>

            {/* Modal Results Table */}
            <div className="flex-1 min-h-0 overflow-auto custom-scrollbar">
              {filteredModalResults.length === 0 ? (
                <div className="py-16 text-center text-[13px] text-gray-600">
                  조건에 일치하는 결과 항목이 없습니다.
                </div>
              ) : (
                <table className="w-full text-left text-xs whitespace-nowrap border-collapse text-gray-700">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-800 sticky top-0 z-10 font-bold">
                    <tr>
                      {isModalSaveSelectMode && (
                        <th className="px-3 py-2.5 text-center w-10 border-r border-slate-200 bg-emerald-50/70">
                          <input
                            type="checkbox"
                            checked={
                              filteredModalResults.length > 0 &&
                              filteredModalResults.every((r, idx) =>
                                selectedModalSaveKeys.has(getModalRowKey(r, idx))
                              )
                            }
                            onChange={toggleSelectAllModalSaveRows}
                            className="rounded cursor-pointer accent-emerald-600"
                            title="전체 선택 / 해제"
                          />
                        </th>
                      )}
                      <th className="px-3 py-2.5 border-r border-slate-200 min-w-[85px]">검색일시</th>
                      <th className="px-3 py-2.5 border-r border-slate-200 min-w-[120px]">검색 키워드</th>
                      <th className="px-2.5 py-2.5 text-center w-12 border-r border-slate-200">순위</th>
                      <th className="px-2.5 py-2.5 text-center w-16 border-r border-slate-200">등급</th>
                      <th className="px-3 py-2.5 border-r border-slate-200">카테고리</th>
                      <th className="px-2.5 py-2.5 text-right border-r border-slate-200">이웃수</th>
                      <th className="px-2.5 py-2.5 text-right border-r border-slate-200">전체글</th>
                      <th className="px-3.5 py-2.5 min-w-[150px] border-r border-slate-200">블로그 / 닉네임</th>
                      <th className="px-3 py-2.5 min-w-[100px] border-r border-slate-200">아이디</th>
                      <th className="px-3.5 py-2.5 min-w-[150px] border-r border-slate-200">이메일</th>
                      <th className="px-2.5 py-2.5 text-center border-r border-slate-200">연락유무</th>
                      <th className="px-3 py-2.5 border-r border-slate-200">매장연관성</th>
                      <th className="px-3 py-2.5 text-right border-r border-slate-200">최종 점수</th>
                      <th className="px-2.5 py-2.5 text-right border-r border-slate-200">노출({scoreWeights.rank})</th>
                      <th className="px-2.5 py-2.5 text-right border-r border-slate-200">적합({scoreWeights.suitability})</th>
                      <th className="px-2.5 py-2.5 text-right border-r border-slate-200">퀄리티({scoreWeights.quality})</th>
                      <th className="px-4 py-2.5 min-w-[240px] border-r border-slate-200">AI 종합 의견</th>
                      <th className="px-3 py-2.5 border-r border-slate-200">업데이트일</th>
                      <th className="px-3 py-2.5 text-center border-r border-slate-200">링크</th>
                      <th className="px-3 py-2.5 min-w-[150px] border-r border-slate-200">발송 이메일</th>
                      <th className="px-2.5 py-2.5 text-center border-r border-slate-200 min-w-[130px]">발송상태 (발송·도착·읽음·회신)</th>
                      <th className="px-3 py-2.5 text-center min-w-[85px]">발송시간</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white text-xs text-gray-700 font-medium">
                    {filteredModalResults.map((r, idx) => {
                      const w = computeWeighted(r);
                      const hasContactHistory =
                        contactHistorySet.has(r.username) || (r.contact && contactHistorySet.has(r.contact));
                      const rowKey = getModalRowKey(r, idx);
                      const isCheckedForSave = selectedModalSaveKeys.has(rowKey);
                      return (
                        <tr
                          key={`${r.username}_${r.rank}_${idx}`}
                          className={`hover:bg-neutral-50 transition-colors ${
                            isModalSaveSelectMode && !isCheckedForSave ? 'opacity-50 bg-slate-50/70' : ''
                          }`}
                        >
                          {isModalSaveSelectMode && (
                            <td className="px-3 py-2 text-center border-r border-slate-100 bg-emerald-50/30">
                              <input
                                type="checkbox"
                                checked={isCheckedForSave}
                                onChange={() => toggleModalSaveRow(rowKey)}
                                className="rounded cursor-pointer accent-emerald-600"
                              />
                            </td>
                          )}
                          <td className="px-3 py-2 font-mono tabular-nums border-r border-slate-100">
                            {formatTimeOnly(r.search_datetime || activePreviewItem.timestamp)}
                          </td>

                          <td className="px-3 py-2 border-r border-slate-100 font-medium text-slate-900">
                            {r.search_keyword || activePreviewItem.keyword || '-'}
                          </td>

                          <td className="px-2.5 py-2 text-center font-mono tabular-nums border-r border-slate-100 font-semibold text-slate-800">
                            #{r.rank}
                          </td>

                          <td className="px-3 py-2 text-center border-r border-slate-100">
                            {renderGradeBadge(w.grade)}
                          </td>

                          <td className="px-3 py-2 border-r border-slate-100 text-slate-600">
                            {r.category || '-'}
                          </td>

                          <td className="px-3 py-2 text-right font-mono tabular-nums border-r border-slate-100">
                            {r.followers || '0'}
                          </td>

                          <td className="px-3 py-2 text-right font-mono tabular-nums border-r border-slate-100">
                            {r.total_posts || '0'}
                          </td>

                          <td className="px-3.5 py-2 border-r border-slate-100">
                            {(() => {
                              const blogLink = r.username
                                ? `https://blog.naver.com/${encodeURIComponent(r.username)}`
                                : (r.url || '#');
                              return (
                                <a
                                  href={blogLink}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="flex flex-col group cursor-pointer"
                                  title={`${r.blog_name || '블로그'} 바로가기 (${blogLink})`}
                                >
                                  <span className="truncate max-w-[160px] font-semibold text-slate-900 group-hover:text-brand-600 group-hover:underline flex items-center gap-1 transition-colors">
                                    <span className="truncate">{r.blog_name || '블로그 방문'}</span>
                                    <ExternalLink className="w-3 h-3 text-slate-400 group-hover:text-brand-600 shrink-0 transition-colors" />
                                  </span>
                                  <span className="truncate max-w-[160px] text-gray-600 font-medium text-[11px] group-hover:text-slate-800 transition-colors" title={r.author}>
                                    {r.author}
                                  </span>
                                </a>
                              );
                            })()}
                          </td>

                          <td className="px-3 py-2 border-r border-slate-100 font-mono text-gray-800 font-medium">
                            {r.username}
                          </td>

                          <td className="px-3.5 py-2 border-r border-slate-100">
                            <div className="flex items-center justify-between gap-2">
                              {r.contact && r.contact !== '정보 없음' ? (
                                <a
                                  href={`mailto:${r.contact}`}
                                  className="flex items-center gap-1 text-gray-800 hover:text-brand-600 hover:underline transition-colors font-mono font-medium truncate max-w-[120px]"
                                  title={r.contact}
                                >
                                  <Mail className="w-3 h-3 shrink-0 text-gray-600" />
                                  <span className="truncate">{r.contact}</span>
                                </a>
                              ) : (
                                <span className="text-gray-600 font-medium">발견못함</span>
                              )}
                              {onOpenIndividualEmail && (
                                <button
                                  type="button"
                                  onClick={() => onOpenIndividualEmail(r, activePreviewItem.keyword)}
                                  className="px-2 py-0.5 bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-semibold rounded transition-colors flex items-center gap-1 shrink-0 cursor-pointer shadow-2xs"
                                  title={`${r.author || r.blog_name}님 전용 1:1 맞춤 초대장 작성 및 발송 (개별 내용 변경 가능)`}
                                >
                                  <Send className="w-2.5 h-2.5" />
                                  <span>1:1 맞춤</span>
                                </button>
                              )}
                            </div>
                          </td>

                          <td className="px-2.5 py-2 text-center border-r border-slate-100">
                            {hasContactHistory ? (
                              (() => {
                                const uKey = (r.username || '').trim().toLowerCase();
                                const cKey = (r.contact && r.contact.includes('@') ? r.contact : '').trim().toLowerCase();
                                const rawDate =
                                  r.sent_date ||
                                  (uKey && contactSentDateMap ? contactSentDateMap.get(uKey) : null) ||
                                  (cKey && contactSentDateMap ? contactSentDateMap.get(cKey) : null) ||
                                  null;
                                const sentDateDisplay = formatSentDateDisplay(rawDate);
                                return (
                                  <div className="flex flex-col items-center justify-center">
                                    <span className="text-emerald-700 font-semibold leading-tight">기록있음</span>
                                    {sentDateDisplay ? (
                                      <span
                                        className="text-[11px] font-mono font-medium text-emerald-800 leading-tight tabular-nums mt-0.5"
                                        title={`보낸 날짜: ${rawDate}`}
                                      >
                                        {sentDateDisplay}
                                      </span>
                                    ) : null}
                                  </div>
                                );
                              })()
                            ) : (
                              <span className="text-gray-600 font-semibold">NEW</span>
                            )}
                          </td>

                          <td className="px-3 py-2 border-r border-slate-100">
                            {r.relevance_links && r.relevance_links.length > 0 ? (
                              <div className="flex flex-col gap-0.5 max-w-[190px]">
                                {r.relevance_links.map((link, lIdx) => (
                                  <a
                                    key={lIdx}
                                    href={link.link}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-gray-700 hover:text-brand-600 hover:underline truncate text-[11.5px] font-medium"
                                    title={link.title}
                                  >
                                    · {link.title}
                                  </a>
                                ))}
                              </div>
                            ) : (
                              <span className="text-gray-600 font-medium">-</span>
                            )}
                          </td>

                          <td className="px-3 py-2 text-right border-r border-slate-100 font-mono tabular-nums">
                            <div className="font-bold text-slate-900">{w.total}점</div>
                            <div className="text-[11px] text-gray-600 font-medium font-mono">
                              {w.exp}+{w.suit}+{w.qual}
                            </div>
                          </td>

                          <td className="px-2.5 py-2 text-right font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
                            {w.exp} / {scoreWeights.rank}
                          </td>

                          <td className="px-2.5 py-2 text-right font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
                            {w.suit} / {scoreWeights.suitability}
                          </td>

                          <td className="px-2.5 py-2 text-right font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
                            {w.qual} / {scoreWeights.quality}
                          </td>

                          <td className="px-3.5 py-2 border-r border-slate-100 whitespace-normal min-w-[240px]">
                            <p className="leading-relaxed text-[11.5px] text-gray-800 font-medium">
                              {r.ai_opinion || r.final_comment || '-'}
                            </p>
                          </td>

                          <td className="px-3 py-2 font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
                            {r.update_date || '-'}
                          </td>

                          <td className="px-3 py-2 text-center border-r border-slate-100">
                            <a
                              href={r.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex p-1 bg-neutral-100 text-gray-700 hover:text-brand-600 hover:bg-brand-50 rounded transition-colors"
                              title="블로그 방문"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </td>

                          <td className="px-3 py-2 border-r border-slate-100 font-mono text-[11.5px] text-gray-800 font-medium">
                            {r.contact && r.contact !== '정보 없음' ? (
                              <span className="flex items-center gap-1">
                                <span className="truncate">{r.sent_email || r.contact}</span>
                                <span className="shrink-0 text-gray-600 font-medium text-[10px]">(공식)</span>
                              </span>
                            ) : (
                              <span className="flex items-center gap-1">
                                <span className="truncate">{r.sent_email || `${r.username}@naver.com`}</span>
                                <span className="shrink-0 text-gray-600 font-medium text-[10px]">(아이디)</span>
                              </span>
                            )}
                          </td>

                          <td className="px-2.5 py-2 text-center border-r border-slate-100">
                            {(() => {
                              const uKey = (r.username || '').trim().toLowerCase();
                              const cKey = (r.contact && r.contact.includes('@') ? r.contact : '').trim().toLowerCase();
                              const sKey = (r.sent_email && r.sent_email.includes('@') ? r.sent_email : '').trim().toLowerCase();

                              const isSent = Boolean(
                                r.is_sent ||
                                r.sent_date ||
                                hasContactHistory ||
                                (uKey && contactSentDateMap?.has(uKey)) ||
                                (cKey && contactSentDateMap?.has(cKey)) ||
                                (sKey && contactSentDateMap?.has(sKey))
                              );

                              const hasReplied = Boolean(
                                (uKey && gmailRepliedEmailSet.has(uKey)) ||
                                (cKey && gmailRepliedEmailSet.has(cKey)) ||
                                (sKey && gmailRepliedEmailSet.has(sKey))
                              );

                              const isBounced = Boolean(
                                (uKey && gmailBouncedEmailSet.has(uKey)) ||
                                (cKey && gmailBouncedEmailSet.has(cKey)) ||
                                (sKey && gmailBouncedEmailSet.has(sKey))
                              );

                              const bounceReason =
                                (uKey && gmailBouncedReasonMap.get(uKey)) ||
                                (cKey && gmailBouncedReasonMap.get(cKey)) ||
                                (sKey && gmailBouncedReasonMap.get(sKey)) ||
                                '';

                              const isRead = Boolean(
                                hasReplied ||
                                (uKey && userReadEmailSet.has(uKey)) ||
                                (cKey && userReadEmailSet.has(cKey)) ||
                                (sKey && userReadEmailSet.has(sKey))
                              );

                              const primaryKey = sKey || cKey || (uKey ? `${uKey}@naver.com` : '');

                              return (
                                <div className="inline-grid grid-cols-2 gap-1 p-1 bg-slate-50/90 rounded border border-slate-200 shadow-2xs">
                                  {/* 1. 발송 영역 */}
                                  <span
                                    className={`w-[48px] py-0.5 text-[10px] font-bold rounded text-center leading-tight transition-colors ${
                                      isSent
                                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                        : 'bg-slate-100 text-slate-500 border border-slate-200'
                                    }`}
                                    title={isSent ? '메일 발송 완료' : '메일 미발송 상태'}
                                  >
                                    {isSent ? '발송' : '미발송'}
                                  </span>

                                  {/* 2. 도착 영역 */}
                                  <span
                                    className={`w-[48px] py-0.5 text-[10px] font-bold rounded text-center leading-tight transition-colors ${
                                      isBounced
                                        ? 'bg-rose-100 text-rose-700 border border-rose-300 cursor-help font-extrabold'
                                        : isSent
                                        ? 'bg-teal-100 text-teal-800 border border-teal-300'
                                        : 'bg-slate-100 text-slate-400 border border-slate-200'
                                    }`}
                                    title={
                                      isBounced
                                        ? `[미도착 반송] ${bounceReason || '발송 실패 또는 한도 초과로 반송됨'}`
                                        : isSent
                                        ? '상대방 메일함 정상 도착'
                                        : '발송 전'
                                    }
                                  >
                                    {isBounced ? '미도착' : isSent ? '도착' : '미도착'}
                                  </span>

                                  {/* 3. 읽음 영역 */}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!hasReplied && onToggleReadStatus && primaryKey) {
                                        onToggleReadStatus(primaryKey);
                                      }
                                    }}
                                    disabled={!isSent && !hasReplied}
                                    className={`w-[48px] py-0.5 text-[10px] rounded text-center leading-tight transition-colors ${
                                      isRead
                                        ? 'bg-blue-100 text-blue-800 border border-blue-300 font-bold' +
                                          (hasReplied ? '' : ' hover:bg-blue-200 cursor-pointer')
                                        : isSent
                                        ? 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200 cursor-pointer font-medium'
                                        : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-default font-medium'
                                    }`}
                                    title={
                                      hasReplied
                                        ? '회신 도착으로 읽음 확인됨'
                                        : isSent
                                        ? '클릭하여 읽음/안읽음 상태 수동 전환'
                                        : '발송 전'
                                    }
                                  >
                                    {isRead ? '읽음' : '안읽음'}
                                  </button>

                                  {/* 4. 회신 영역 */}
                                  <span
                                    className={`w-[48px] py-0.5 text-[10px] font-bold rounded text-center leading-tight transition-colors ${
                                      hasReplied
                                        ? 'bg-purple-100 text-purple-800 border border-purple-300 font-black shadow-2xs'
                                        : isSent
                                        ? 'bg-slate-100 text-slate-500 border border-slate-200'
                                        : 'bg-slate-100 text-slate-400 border border-slate-200'
                                    }`}
                                    title={
                                      hasReplied
                                        ? '블로거의 실제 답장이 도착했습니다!'
                                        : isSent
                                        ? '아직 회신 없음'
                                        : '발송 전'
                                    }
                                  >
                                    {hasReplied ? '회신' : '미회신'}
                                  </span>
                                </div>
                              );
                            })()}
                          </td>

                          <td className="px-3 py-2 text-center font-mono tabular-nums text-gray-700 font-medium">
                            {(() => {
                              const uKey = (r.username || '').trim().toLowerCase();
                              const cKey = (r.contact && r.contact.includes('@') ? r.contact : '').trim().toLowerCase();
                              const sKey = (r.sent_email && r.sent_email.includes('@') ? r.sent_email : '').trim().toLowerCase();
                              const timeVal =
                                r.sent_date ||
                                (uKey && contactSentDateMap ? contactSentDateMap.get(uKey) : null) ||
                                (cKey && contactSentDateMap ? contactSentDateMap.get(cKey) : null) ||
                                (sKey && contactSentDateMap ? contactSentDateMap.get(sKey) : null) ||
                                null;

                              return timeVal ? <span>{formatTimeOnly(timeVal)}</span> : '-';
                            })()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-medium text-gray-600 tabular-nums">
                표시 중 <strong className="text-slate-900 font-mono">{filteredModalResults.length}</strong>건 / 전체{' '}
                <strong className="text-slate-900 font-mono">{previewResults.length}</strong>건
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = activePreviewItem;
                    setPreviewHistoryItem(null);
                    onReSearchFromHistory(target);
                  }}
                  disabled={loading}
                  className="h-8.5 px-3.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>재검색</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewHistoryItem(null)}
                  className="h-8.5 px-4 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  닫기
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};



