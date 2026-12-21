import React from 'react';
import {
  Search,
  Download,
  Loader2,
  FileSpreadsheet,
  Table,
  FolderOpen,
  CheckCircle2,
  Trash2,
  Link as LinkIcon,
  ExternalLink,
  X
} from 'lucide-react';
import { BlogResult, DbExcelRow } from '../types';
import { SavedSearch } from '../db';

interface DatabaseViewProps {
  allDbRows: DbExcelRow[];
  filteredDbRows: DbExcelRow[];
  savedSearchesList: SavedSearch[];
  isLoadingSearches: boolean;
  dbViewMode: 'excel' | 'grouped';
  setDbViewMode: (mode: 'excel' | 'grouped') => void;
  dbSourceFilter: 'ALL' | 'SEARCH' | 'CRM';
  setDbSourceFilter: (val: 'ALL' | 'SEARCH' | 'CRM') => void;
  dbSearchFilter: string;
  setDbSearchFilter: (val: string) => void;
  dbGradeFilter: 'ALL' | 'S' | 'A' | 'B' | 'C';
  setDbGradeFilter: (val: 'ALL' | 'S' | 'A' | 'B' | 'C') => void;
  selectedDbRowIds: Set<string>;
  contactHistorySet: Set<string>;
  contactSentDateMap?: Map<string, string>;
  formatDateTime: (raw: any) => string;
  getGradeBadge: (grade?: string) => React.ReactNode;
  onToggleSelectAllDbRows: () => void;
  onToggleSelectDbRow: (id: string) => void;
  onLoadSelectedDbRowsToMain: (rowsToLoad: BlogResult[], label: string) => void;
  onLoadSavedSearch: (search: SavedSearch) => void;
  onExportDbExcel: (customRows?: DbExcelRow[]) => void;
  onDeleteDbRow: (row: DbExcelRow) => void;
  onDeleteSavedSearch: (searchId: string) => void;
  onClearAllDb: () => void;
  onGoToNewSearch: () => void;
}

export const DatabaseView: React.FC<DatabaseViewProps> = ({
  allDbRows,
  filteredDbRows,
  savedSearchesList,
  isLoadingSearches,
  dbViewMode,
  setDbViewMode,
  dbSourceFilter,
  setDbSourceFilter,
  dbSearchFilter,
  setDbSearchFilter,
  dbGradeFilter,
  setDbGradeFilter,
  selectedDbRowIds,
  contactHistorySet,
  contactSentDateMap,
  formatDateTime,
  getGradeBadge,
  onToggleSelectAllDbRows,
  onToggleSelectDbRow,
  onLoadSelectedDbRowsToMain,
  onLoadSavedSearch,
  onExportDbExcel,
  onDeleteDbRow,
  onDeleteSavedSearch,
  onClearAllDb,
  onGoToNewSearch
}) => {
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
  const searchRowsCount = allDbRows.filter((r) => r.dbSource !== 'relevance_crm').length;
  const crmRowsCount = allDbRows.filter((r) => r.dbSource === 'relevance_crm').length;

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Header */}
        <div className="px-3.5 sm:px-4 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">데이터전체보기</h2>
            <p className="text-[13px] text-gray-600 mt-0.5 tabular-nums">
              총 {allDbRows.length}행 (검사 기록 {searchRowsCount} · 매장방문 블로거 {crmRowsCount}) · S등급{' '}
              {allDbRows.filter((r) => (r.grade || '').startsWith('S')).length}건 · A등급{' '}
              {allDbRows.filter((r) => (r.grade || '').startsWith('A')).length}건
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setDbViewMode('excel')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                dbViewMode === 'excel' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table className="w-3.5 h-3.5" />
              <span>엑셀 시트 뷰 ({allDbRows.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setDbViewMode('grouped')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                dbViewMode === 'grouped' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>검색 회차별 뷰 ({savedSearchesList.length})</span>
            </button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="px-3.5 sm:px-4 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={dbSearchFilter}
                onChange={(e) => setDbSearchFilter(e.target.value)}
                placeholder="키워드, 블로그명, 닉네임, 아이디, 이메일..."
                className="w-full h-9 pl-9 pr-8 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-800 placeholder:text-gray-500 focus:outline-none focus:border-brand-600"
              />
              {dbSearchFilter && (
                <button
                  type="button"
                  onClick={() => setDbSearchFilter('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg text-xs">
              {(
                [
                  { key: 'ALL', label: `전체 (${allDbRows.length})` },
                  { key: 'SEARCH', label: `검사 기록 (${searchRowsCount})` },
                  { key: 'CRM', label: `매장방문 블로거 (${crmRowsCount})` }
                ] as const
              ).map((src) => (
                <button
                  key={src.key}
                  type="button"
                  onClick={() => setDbSourceFilter(src.key)}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    dbSourceFilter === src.key ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg text-xs">
              {(['ALL', 'S', 'A', 'B', 'C'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setDbGradeFilter(g)}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    dbGradeFilter === g ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {g === 'ALL' ? '전체' : `${g}등급`}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedDbRowIds.size > 0 && (
              <button
                type="button"
                onClick={() => {
                  const selectedRows = allDbRows.filter((r) => selectedDbRowIds.has(r.id));
                  onLoadSelectedDbRowsToMain(selectedRows, `선택한 ${selectedRows.length}개`);
                }}
                className="h-9 px-3 bg-brand-50 hover:bg-brand-100 text-brand-700 border border-brand-200 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>선택 {selectedDbRowIds.size}행 작업실 불러오기</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onExportDbExcel()}
              disabled={allDbRows.length === 0}
              className="h-9 px-3.5 bg-transparent hover:bg-gray-50 disabled:bg-transparent text-gray-600 hover:text-gray-900 border border-gray-600 hover:border-gray-900 disabled:border-gray-300 disabled:text-gray-400 disabled:cursor-not-allowed text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>누적 엑셀 다운로드 (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={onClearAllDb}
              disabled={allDbRows.length === 0}
              className="h-9 px-3 text-rose-600 hover:bg-rose-50 border border-rose-200 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>전체 비우기</span>
            </button>
          </div>
        </div>

        {/* Body */}
        {isLoadingSearches ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-gray-600">
            <Loader2 className="w-7 h-7 animate-spin text-brand-600" />
            <p className="text-sm font-medium">클라우드 DB에서 누적 데이터를 동기화하는 중입니다...</p>
          </div>
        ) : allDbRows.length === 0 ? (
          <div className="px-6 py-20 text-center">
            <FileSpreadsheet className="w-10 h-10 text-slate-300 mx-auto mb-3 stroke-[1.5]" />
            <p className="text-sm font-semibold text-slate-700">누적된 DB 데이터가 없습니다</p>
            <p className="text-[13px] text-gray-600 mt-1 max-w-md mx-auto leading-relaxed">
              새 검사 실행 화면에서 키워드 분석 후 [검색내용 저장] 버튼을 누르면 검색일시와 함께 엑셀 시트 형태로 누적 저장됩니다.
            </p>
            <button
              type="button"
              onClick={onGoToNewSearch}
              className="mt-4 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              새 검사 실행으로 이동
            </button>
          </div>
        ) : dbViewMode === 'excel' ? (
          <div className="overflow-x-auto max-h-[calc(100vh-300px)] custom-scrollbar">
            <table className="w-full text-left text-[13px] whitespace-nowrap border-collapse">
              <thead className="bg-slate-800 text-white border-b border-slate-900 sticky top-0 z-20 font-semibold">
                <tr>
                  <th className="px-3 py-3 text-center w-10 border-r border-slate-700">
                    <input
                      type="checkbox"
                      checked={filteredDbRows.length > 0 && selectedDbRowIds.size === filteredDbRows.length}
                      onChange={onToggleSelectAllDbRows}
                      className="rounded cursor-pointer"
                    />
                  </th>
                  <th className="px-2.5 py-3 text-center w-12 border-r border-slate-700 font-mono text-slate-300">행</th>
                  <th className="px-2.5 py-3 text-center w-20 border-r border-slate-700">구분</th>
                  <th className="px-3 py-3 border-r border-slate-700 min-w-[155px]">검색일시</th>
                  <th className="px-3 py-3 border-r border-slate-700 min-w-[130px]">검색 키워드</th>
                  <th className="px-2.5 py-3 text-center w-12 border-r border-slate-700">순위</th>
                  <th className="px-2.5 py-3 text-center w-16 border-r border-slate-700">등급</th>
                  <th className="px-3 py-3 border-r border-slate-700">카테고리</th>
                  <th className="px-2.5 py-3 text-right border-r border-slate-700">이웃수</th>
                  <th className="px-2.5 py-3 text-right border-r border-slate-700">전체글</th>
                  <th className="px-3.5 py-3 min-w-[160px] border-r border-slate-700">블로그 / 닉네임</th>
                  <th className="px-3 py-3 min-w-[110px] border-r border-slate-700">아이디</th>
                  <th className="px-3.5 py-3 min-w-[160px] border-r border-slate-700">이메일</th>
                  <th className="px-2.5 py-3 text-center border-r border-slate-700">연락유무</th>
                  <th className="px-3 py-3 border-r border-slate-700">매장연관성</th>
                  <th className="px-3 py-3 text-right border-r border-slate-700">최종 점수</th>
                  <th className="px-2.5 py-3 text-right border-r border-slate-700">노출(50)</th>
                  <th className="px-2.5 py-3 text-right border-r border-slate-700">적합(30)</th>
                  <th className="px-2.5 py-3 text-right border-r border-slate-700">퀄리티(20)</th>
                  <th className="px-4 py-3 min-w-[260px] border-r border-slate-700">AI 종합 의견</th>
                  <th className="px-3 py-3 border-r border-slate-700">업데이트일</th>
                  <th className="px-3 py-3 text-center border-r border-slate-700">링크</th>
                  <th className="px-3 py-3 border-r border-slate-700">발송 이메일</th>
                  <th className="px-2.5 py-3 text-center border-r border-slate-700">이메일 발송기록</th>
                  <th className="px-3 py-3 border-r border-slate-700">발송일자</th>
                  <th className="px-3 py-3 text-center sticky right-0 bg-slate-800 z-10">삭제</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {filteredDbRows.map((row, idx) => {
                  const isSelected = selectedDbRowIds.has(row.id);
                  return (
                    <tr
                      key={row.id}
                      className={`hover:bg-neutral-50 transition-colors ${isSelected ? 'bg-brand-50/60' : ''}`}
                    >
                      <td className="px-3 py-2.5 text-center border-r border-slate-100">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => onToggleSelectDbRow(row.id)}
                          className="rounded cursor-pointer"
                        />
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono tabular-nums text-gray-600 border-r border-slate-100">
                        {idx + 2}
                      </td>
                      <td className="px-2.5 py-2.5 text-center border-r border-slate-100">
                        {row.dbSource === 'relevance_crm' ? (
                          <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
                            매장블로거
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded">
                            검사기록
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-gray-600 border-r border-slate-100">
                        {row.search_datetime}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-800 border-r border-slate-100">
                        {row.search_keyword}
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-mono tabular-nums text-slate-700 border-r border-slate-100">
                        {row.rank}
                      </td>
                      <td className="px-2.5 py-2.5 text-center border-r border-slate-100">{getGradeBadge(row.grade)}</td>
                      <td className="px-3 py-2.5 text-gray-600 border-r border-slate-100">{row.category || '-'}</td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-700 border-r border-slate-100">
                        {row.followers || '0'}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-700 border-r border-slate-100">
                        {row.total_posts || '0'}
                      </td>
                      <td className="px-3.5 py-2.5 border-r border-slate-100">
                        {(() => {
                          const blogLink = row.username
                            ? `https://blog.naver.com/${encodeURIComponent(row.username)}`
                            : (row.url || '#');
                          return (
                            <a
                              href={blogLink}
                              target="_blank"
                              rel="noreferrer"
                              className="flex flex-col group cursor-pointer"
                              title={`${row.blog_name || '블로그'} 바로가기 (${blogLink})`}
                            >
                              <span className="font-semibold text-slate-900 group-hover:text-brand-600 group-hover:underline truncate max-w-[160px] flex items-center gap-1 transition-colors">
                                <span className="truncate">{row.blog_name || '-'}</span>
                                <ExternalLink className="w-3 h-3 text-slate-400 group-hover:text-brand-600 shrink-0 transition-colors" />
                              </span>
                              <span className="text-xs text-gray-600 group-hover:text-slate-800 truncate max-w-[160px] transition-colors" title={row.author}>
                                {row.author || '-'}
                              </span>
                            </a>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-700 border-r border-slate-100">
                        {row.username || '-'}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-slate-700 border-r border-slate-100">
                        {row.contact && row.contact !== '정보 없음'
                          ? row.contact
                          : row.username
                          ? `${row.username}@naver.com`
                          : '정보 없음'}
                      </td>
                      <td className="px-2 py-2.5 text-center border-r border-slate-100">
                        {contactHistorySet.has(row.username) || (row.contact && contactHistorySet.has(row.contact)) || Boolean(row.is_sent || row.sent_date) ? (
                          (() => {
                            const uKey = (row.username || '').trim().toLowerCase();
                            const cKey = (row.contact && row.contact.includes('@') ? row.contact : '').trim().toLowerCase();
                            const rawDate =
                              row.sent_date ||
                              (uKey && contactSentDateMap ? contactSentDateMap.get(uKey) : null) ||
                              (cKey && contactSentDateMap ? contactSentDateMap.get(cKey) : null) ||
                              null;
                            const sentDateDisplay = formatSentDateDisplay(rawDate);
                            return (
                              <div className="flex flex-col items-center justify-center">
                                <span className="text-amber-700 font-semibold leading-tight">기록있음</span>
                                {sentDateDisplay ? (
                                  <span
                                    className="text-[11px] font-mono font-medium text-amber-800 leading-tight tabular-nums mt-0.5"
                                    title={`보낸 날짜: ${rawDate}`}
                                  >
                                    {sentDateDisplay}
                                  </span>
                                ) : null}
                              </div>
                            );
                          })()
                        ) : (
                          <span className="text-emerald-700 font-semibold">NEW</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-gray-600 border-r border-slate-100">
                        {row.relevance_links && row.relevance_links.length > 0 ? (
                          <span className="text-amber-700 font-semibold">{row.relevance_links.length}건 연관</span>
                        ) : (
                          <span className="text-gray-600">-</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900 border-r border-slate-100">
                        {row.total_score || 0}점
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-gray-600 border-r border-slate-100">
                        {row.exposure_score || 0}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-gray-600 border-r border-slate-100">
                        {row.suitability_score || 0}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-gray-600 border-r border-slate-100">
                        {row.quality_score || 0}
                      </td>
                      <td
                        className="px-4 py-2.5 text-gray-600 max-w-[280px] truncate border-r border-slate-100"
                        title={row.ai_opinion || row.final_comment}
                      >
                        {row.ai_opinion || row.final_comment || '-'}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-gray-600 border-r border-slate-100">
                        {row.update_date || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-center border-r border-slate-100">
                        {row.url ? (
                          <a
                            href={row.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex p-1 text-brand-600 hover:bg-brand-50 rounded"
                          >
                            <LinkIcon className="w-3.5 h-3.5" />
                          </a>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-gray-600 truncate max-w-[150px] border-r border-slate-100">
                        {row.sent_email || (row.contact && row.contact !== '정보 없음' ? row.contact : `${row.username}@naver.com`)}
                      </td>
                      <td className="px-2.5 py-2.5 text-center border-r border-slate-100">
                        {row.is_sent ? (
                          <span className="text-emerald-700 font-semibold">발송완료</span>
                        ) : (
                          <span className="text-gray-600">미확인</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-gray-600 border-r border-slate-100">
                        {row.sent_date || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-center sticky right-0 bg-white">
                        <button
                          type="button"
                          onClick={() => onDeleteDbRow(row)}
                          className="p-1 text-gray-500 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                          title="이 행 삭제"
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
        ) : (
          <div className="divide-y divide-slate-100">
            {savedSearchesList.map((search) => (
              <div
                key={search.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-slate-900 truncate flex items-center gap-2">
                    <span className="truncate">{search.keyword}</span>
                    {search.sourceType === 'relevance_crm' ? (
                      <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded shrink-0">
                        매장방문 블로거
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded shrink-0">
                        검사 기록
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-gray-600 tabular-nums">
                    <span>저장일시: {formatDateTime(search.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{search.results.length}건</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 font-medium">
                      S등급 {search.results.filter((r) => (r.grade || '').startsWith('S')).length}건
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const customRows = search.results.map((r, idx) => ({
                        ...r,
                        id: `${search.id}_${idx}`,
                        dbDocId: search.id || '',
                        dbSource: search.sourceType || 'search_history',
                        search_datetime: (r as DbExcelRow).search_datetime || formatDateTime(search.createdAt),
                        search_keyword: (r as DbExcelRow).search_keyword || search.keyword
                      }));
                      onExportDbExcel(customRows);
                    }}
                    className="h-8 px-3 bg-transparent hover:bg-gray-50 border border-gray-600 hover:border-gray-900 text-gray-600 hover:text-gray-900 text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>엑셀</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadSavedSearch(search)}
                    className="h-8 px-3 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    작업실로 불러오기
                  </button>
                  {search.sourceType !== 'relevance_crm' && (
                    <button
                      type="button"
                      onClick={() => search.id && onDeleteSavedSearch(search.id)}
                      className="h-8 w-8 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                      title="이 회차 전체 삭제 (이전 기록에서도 함께 삭제)"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
