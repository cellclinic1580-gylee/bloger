import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Upload, FileSpreadsheet, CheckCircle2, Loader2, RefreshCw, UserPlus, ClipboardPaste } from 'lucide-react';
import * as XLSX from 'xlsx';
import { RelevanceCustomer } from '../types';
import {
  ATTACHED_CRM_SHEET_URL,
  CrmImportPlan,
  ParsedCrmImportRecord,
  buildCrmImportPlan,
  parseCrmSheetMatrix,
  parseDelimitedMatrix
} from '../utils/crmSpreadsheetImport';

interface CrmSheetImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  customers: RelevanceCustomer[];
  storeKeyword: string;
  onApplyBatchImport: (options: {
    updates: Array<{ id: string; data: Omit<RelevanceCustomer, 'id' | 'userId'> }>;
    creates: Array<Omit<RelevanceCustomer, 'id' | 'userId'>>;
    onProgress?: (current: number, total: number) => void;
  }) => Promise<{ updatedCount: number; createdCount: number }>;
}

export const CrmSheetImportModal: React.FC<CrmSheetImportModalProps> = ({
  isOpen,
  onClose,
  customers,
  storeKeyword,
  onApplyBatchImport
}) => {
  const [sourceTab, setSourceTab] = useState<'attached' | 'custom'>('attached');
  const [parsedRecords, setParsedRecords] = useState<ParsedCrmImportRecord[]>([]);
  const [isLoadingSource, setIsLoadingSource] = useState(false);
  const [sourceLabel, setSourceLabel] = useState('첨부된 고객관리 시트');
  const [sourceError, setSourceError] = useState('');
  const [pasteText, setPasteText] = useState('');

  const [includeUpdates, setIncludeUpdates] = useState(true);
  const [includeCreates, setIncludeCreates] = useState(true);
  const [isApplying, setIsApplying] = useState(false);
  const [applyProgress, setApplyProgress] = useState({ current: 0, total: 0 });
  const [resultMessage, setResultMessage] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAttachedSheet = async () => {
    setIsLoadingSource(true);
    setSourceError('');
    setResultMessage('');
    try {
      const res = await fetch(ATTACHED_CRM_SHEET_URL);
      if (!res.ok) throw new Error('첨부 시트 파일을 불러오지 못했습니다.');
      const text = await res.text();
      const matrix = parseDelimitedMatrix(text);
      const records = parseCrmSheetMatrix(matrix);
      setParsedRecords(records);
      setSourceLabel('첨부된 고객관리 시트');
    } catch (err: any) {
      setSourceError(err?.message || '시트 파싱 중 오류가 발생했습니다.');
      setParsedRecords([]);
    } finally {
      setIsLoadingSource(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setResultMessage('');
    setSourceError('');
    if (sourceTab === 'attached') {
      loadAttachedSheet();
    }
  }, [isOpen, sourceTab]);

  const plan: CrmImportPlan = useMemo(
    () => buildCrmImportPlan(parsedRecords, customers, storeKeyword),
    [parsedRecords, customers, storeKeyword]
  );

  const handleParsePastedText = () => {
    setSourceError('');
    setResultMessage('');
    if (!pasteText.trim()) {
      setSourceError('붙여넣기한 데이터가 비어 있습니다.');
      return;
    }
    const matrix = parseDelimitedMatrix(pasteText);
    const records = parseCrmSheetMatrix(matrix);
    if (records.length === 0) {
      setSourceError('유효한 데이터 행을 찾지 못했습니다. 첫 줄에 헤더가 포함되어 있는지 확인해주세요.');
      return;
    }
    setParsedRecords(records);
    setSourceLabel(`직접 붙여넣기 (${records.length}건)`);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsLoadingSource(true);
    setSourceError('');
    setResultMessage('');
    try {
      const ext = file.name.toLowerCase();
      let matrix: string[][] = [];
      if (ext.endsWith('.xlsx') || ext.endsWith('.xls')) {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { type: 'array' });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) throw new Error('엑셀 시트가 비어 있습니다.');
        const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[firstSheet], { header: 1, raw: false });
        matrix = rows.map((r) => (Array.isArray(r) ? r.map((cell) => String(cell ?? '')) : []));
      } else {
        const text = await file.text();
        matrix = parseDelimitedMatrix(text);
      }
      const records = parseCrmSheetMatrix(matrix);
      if (records.length === 0) {
        throw new Error('파일에서 블로거 데이터를 찾지 못했습니다.');
      }
      setParsedRecords(records);
      setSourceLabel(`파일: ${file.name}`);
    } catch (err: any) {
      setSourceError(err?.message || '파일을 읽는 중 오류가 발생했습니다.');
    } finally {
      setIsLoadingSource(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const selectedUpdateCount = includeUpdates ? plan.updates.length : 0;
  const selectedCreateCount = includeCreates ? plan.newCandidates.length : 0;
  const totalToApply = selectedUpdateCount + selectedCreateCount;

  const handleConfirmApply = async () => {
    if (totalToApply === 0 || isApplying) return;
    setIsApplying(true);
    setSourceError('');
    setResultMessage('');
    setApplyProgress({ current: 0, total: totalToApply });
    try {
      const updatesPayload = includeUpdates
        ? plan.updates
            .filter((u) => Boolean(u.existing.id))
            .map((u) => ({ id: u.existing.id!, data: u.mergedData }))
        : [];
      const createsPayload = includeCreates ? plan.newCandidates.map((c) => c.createData) : [];
      const res = await onApplyBatchImport({
        updates: updatesPayload,
        creates: createsPayload,
        onProgress: (current, total) => setApplyProgress({ current, total })
      });
      setResultMessage(
        `반영 완료: 기존 고객 ${res.updatedCount}명 업데이트, 미등록 방문 블로거 ${res.createdCount}명 등록되었습니다.`
      );
    } catch (err: any) {
      setSourceError(err?.message || '일괄 반영 중 오류가 발생했습니다.');
    } finally {
      setIsApplying(false);
    }
  };

  if (!isOpen) return null;

  const previewRows = [
    ...(includeUpdates
      ? plan.updates.map((u) => ({
          type: 'update' as const,
          key: `upd_${u.existing.id}`,
          title: u.mergedData.blog_name || u.mergedData.author || u.mergedData.username || '-',
          username: u.mergedData.username || '-',
          visits: u.mergedData.visit_dates || [],
          name: u.mergedData.real_name || '-',
          age: u.mergedData.age || '-',
          phone: u.mergedData.phone || '-',
          memo: u.mergedData.memo || '-',
          badges: u.changedFields
        }))
      : []),
    ...(includeCreates
      ? plan.newCandidates.map((c, idx) => ({
          type: 'create' as const,
          key: `new_${c.record.key}_${idx}`,
          title: c.createData.blog_name || c.createData.author || c.createData.real_name || '-',
          username: c.createData.username || '-',
          visits: c.createData.visit_dates || [],
          name: c.createData.real_name || '-',
          age: c.createData.age || '-',
          phone: c.createData.phone || '-',
          memo: c.createData.memo || '-',
          badges: ['신규등록']
        }))
      : [])
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
      onClick={() => !isApplying && onClose()}
    >
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>시트 데이터 일괄 업데이트</span>
            </h2>
            <p className="mt-0.5 text-xs text-gray-600">
              방문이력, 이름, 세대, 연락처, 메모 정보를 기존 고객에 자동 병합하고 미등록 방문 블로거도 함께 반영합니다.
            </p>
          </div>
          <button
            type="button"
            disabled={isApplying}
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0 disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Source Switcher */}
        <div className="px-5 pt-3 pb-2.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSourceTab('attached')}
              className={`h-8 px-3 text-xs font-semibold rounded-lg border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                sourceTab === 'attached'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>첨부 시트 불러오기</span>
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('custom')}
              className={`h-8 px-3 text-xs font-semibold rounded-lg border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                sourceTab === 'custom'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>엑셀/TSV 업로드 · 붙여넣기</span>
            </button>
          </div>
          <span className="text-xs text-gray-600 font-medium">현재 원본: {sourceLabel}</span>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3 custom-scrollbar">
          {sourceTab === 'custom' && (
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  구글시트/엑셀 복사 붙여넣기 또는 파일(.xlsx, .tsv, .csv) 업로드
                </span>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.tsv,.csv,.txt"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-7 px-2.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>파일 선택</span>
                  </button>
                </div>
              </div>
              <textarea
                rows={4}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="시트 전체(첫 줄 헤더 포함)를 복사해 여기에 붙여넣은 뒤 [데이터 분석]을 클릭하세요."
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleParsePastedText}
                  className="h-8 px-3 text-xs font-semibold bg-slate-800 hover:bg-slate-900 text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>데이터 분석</span>
                </button>
              </div>
            </div>
          )}

          {sourceError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {sourceError}
            </div>
          )}

          {resultMessage && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{resultMessage}</span>
            </div>
          )}

          {isLoadingSource ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-gray-600 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
              <span>시트 데이터를 분석하고 기존 고객과 매칭하는 중...</span>
            </div>
          ) : (
            <>
              {/* Summary & Selection Checkboxes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white hover:border-brand-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeUpdates}
                    onChange={(e) => setIncludeUpdates(e.target.checked)}
                    className="mt-0.5 rounded accent-brand-600 cursor-pointer"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5 text-brand-600" />
                      <span>기존 고객 업데이트</span>
                      <span className="font-mono tabular-nums text-brand-700">{plan.updates.length}명</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-gray-600">
                      아이디/이메일 매칭 고객의 방문일·이름·연락처·메모 병합
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white hover:border-emerald-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeCreates}
                    onChange={(e) => setIncludeCreates(e.target.checked)}
                    className="mt-0.5 rounded accent-emerald-600 cursor-pointer"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <UserPlus className="w-3.5 h-3.5 text-emerald-600" />
                      <span>미등록 방문자 신규 등록</span>
                      <span className="font-mono tabular-nums text-emerald-700">{plan.newCandidates.length}명</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-gray-600">
                      시트에 방문·연락처·특이사항이 있는 미등록 블로거 추가
                    </p>
                  </div>
                </label>

                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/80">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" />
                    <span>이미 최신 상태</span>
                    <span className="font-mono tabular-nums text-slate-700">{plan.alreadyUpToDateCount}명</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-gray-600">
                    전체 분석 {plan.totalParsedRows}명 중 핵심 기록 {plan.crmInfoRowCount}명
                  </p>
                </div>
              </div>

              {/* Preview Table */}
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    반영 대상 미리보기 ({previewRows.length}명)
                  </span>
                  <span className="text-[11px] text-gray-600">
                    기존에 입력된 이름·세대·연락처는 덮어쓰지 않고 빈 항목과 방문이력·메모만 안전하게 병합됩니다.
                  </span>
                </div>
                {previewRows.length === 0 ? (
                  <div className="py-10 text-center text-xs text-gray-600">
                    {parsedRecords.length === 0
                      ? '불러온 시트 데이터가 없습니다.'
                      : '선택된 반영 대상이 없거나 이미 모든 항목이 최신 상태입니다.'}
                  </div>
                ) : (
                  <div className="max-h-[300px] overflow-auto custom-scrollbar">
                    <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
                      <thead className="bg-slate-800 text-white sticky top-0 z-10">
                        <tr>
                          <th className="px-2.5 py-2">구분</th>
                          <th className="px-2.5 py-2">블로그 / 닉네임</th>
                          <th className="px-2.5 py-2">아이디</th>
                          <th className="px-2.5 py-2">방문 이력</th>
                          <th className="px-2.5 py-2">이름</th>
                          <th className="px-2.5 py-2">연락처</th>
                          <th className="px-2.5 py-2 min-w-[200px]">메모 / 반영 항목</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {previewRows.map((row) => (
                          <tr key={row.key} className="hover:bg-slate-50">
                            <td className="px-2.5 py-2">
                              {row.type === 'update' ? (
                                <span className="inline-block px-1.5 py-0.5 text-[11px] font-semibold rounded bg-brand-50 text-brand-700 border border-brand-200">
                                  업데이트
                                </span>
                              ) : (
                                <span className="inline-block px-1.5 py-0.5 text-[11px] font-semibold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  신규등록
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-2 font-semibold text-slate-800 max-w-[160px] truncate" title={row.title}>
                              {row.title}
                            </td>
                            <td className="px-2.5 py-2 font-mono text-gray-600">{row.username}</td>
                            <td className="px-2.5 py-2 font-mono tabular-nums text-brand-700">
                              {row.visits.length > 0 ? row.visits.join(', ') : '-'}
                            </td>
                            <td className="px-2.5 py-2 text-slate-800">{row.name}</td>
                            <td className="px-2.5 py-2 font-mono tabular-nums text-slate-700">{row.phone}</td>
                            <td className="px-2.5 py-2 text-gray-600 max-w-[260px] truncate" title={row.memo}>
                              {row.type === 'update' && (
                                <span className="mr-1.5 text-[11px] font-semibold text-brand-700">
                                  [{row.badges.join(', ')}]
                                </span>
                              )}
                              <span>{row.memo}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-gray-600">
            {isApplying ? (
              <span className="font-semibold text-emerald-700 inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Firebase Firestore에 반영 중... ({applyProgress.current}/{applyProgress.total})
              </span>
            ) : (
              <span>
                총 <strong className="text-slate-900 font-mono">{totalToApply}명</strong>이 Firestore에 반영됩니다.
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isApplying}
              onClick={onClose}
              className="h-9 px-4 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer disabled:opacity-50"
            >
              닫기
            </button>
            <button
              type="button"
              disabled={isApplying || isLoadingSource || totalToApply === 0}
              onClick={handleConfirmApply}
              className="h-9 px-4 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isApplying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>{isApplying ? '반영 중...' : `선택 항목 일괄 반영 (${totalToApply}명)`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
