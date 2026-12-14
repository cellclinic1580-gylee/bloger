import React, { useEffect, useState } from 'react';
import axios from 'axios';
import type { User } from 'firebase/auth';
import {
  KeyRound,
  Save,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  ArrowRight,
  Cloud,
  CloudOff,
  ExternalLink,
  ShieldAlert
} from 'lucide-react';
import { NaverAdCredentials } from '../types';

interface NaverApiSettingsViewProps {
  user: User | null;
  credentials: NaverAdCredentials;
  isSaving: boolean;
  apiTestStatus?: 'idle' | 'verified' | 'error';
  onTestStatusChange?: (ok: boolean | null) => void;
  onSaveCredentials: (next: NaverAdCredentials) => Promise<void>;
  onDeleteCredentials: () => Promise<void>;
  onFirebaseLogin: () => Promise<unknown>;
  onGoToTracker: () => void;
  isModal?: boolean;
  onRequestConfirm?: (options: {
    title?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void | Promise<void>;
  }) => void;
}

function maskKey(val: string): string {
  const clean = val.trim();
  if (!clean) return '미등록';
  if (clean.length <= 8) return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
  return `${clean.slice(0, 6)}••••••••${clean.slice(-4)}`;
}

function formatDateTime(ts?: string): string {
  if (!ts) return '-';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return ts;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}:${ss}`;
}

export const NaverApiSettingsView: React.FC<NaverApiSettingsViewProps> = ({
  user,
  credentials,
  isSaving,
  apiTestStatus = 'idle',
  onTestStatusChange,
  onSaveCredentials,
  onDeleteCredentials,
  onFirebaseLogin,
  onGoToTracker,
  isModal = false,
  onRequestConfirm
}) => {
  const [customerId, setCustomerId] = useState(credentials.customerId || '');
  const [accessLicense, setAccessLicense] = useState(credentials.accessLicense || '');
  const [secretKey, setSecretKey] = useState(credentials.secretKey || '');

  const [showLicense, setShowLicense] = useState(false);
  const [showSecret, setShowSecret] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Sync form fields when Firestore onSnapshot delivers updates from another device/tab
  useEffect(() => {
    setCustomerId(credentials.customerId || '');
    setAccessLicense(credentials.accessLicense || '');
    setSecretKey(credentials.secretKey || '');
  }, [credentials.customerId, credentials.accessLicense, credentials.secretKey]);

  const isConfigured = Boolean(
    credentials.customerId.trim() &&
      credentials.accessLicense.trim() &&
      credentials.secretKey.trim()
  );
  const savedCustomerIdNumeric = /^\d+$/.test(credentials.customerId.trim());
  const inputCustomerIdTrimmed = customerId.trim();
  const inputCustomerIdInvalid = Boolean(inputCustomerIdTrimmed && !/^\d+$/.test(inputCustomerIdTrimmed));

  const runConnectionTest = async (credsToTest: { customerId: string; accessLicense: string; secretKey: string }) => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await axios.post('/api/naver-ad-test', {
        credentials: {
          customerId: credsToTest.customerId.trim(),
          accessLicense: credsToTest.accessLicense.trim(),
          secretKey: credsToTest.secretKey.trim()
        }
      });
      if (res.data?.ok) {
        setTestResult({
          ok: true,
          message: res.data?.message || '네이버 검색광고 API 연결에 성공했습니다.'
        });
        onTestStatusChange?.(true);
      } else {
        setTestResult({
          ok: false,
          message: res.data?.error || '네이버 검색광고 API 연결 테스트에 실패했습니다.'
        });
        onTestStatusChange?.(false);
      }
    } catch (err: any) {
      setTestResult({
        ok: false,
        message:
          err.response?.data?.error ||
          err.message ||
          '네이버 검색광고 API 연결 테스트에 실패했습니다.'
      });
      onTestStatusChange?.(false);
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveFeedback(null);

    const next: NaverAdCredentials = {
      customerId: customerId.trim(),
      accessLicense: accessLicense.trim(),
      secretKey: secretKey.trim(),
      updatedAt: new Date().toISOString()
    };

    if (!next.customerId || !next.accessLicense || !next.secretKey) {
      setSaveFeedback({
        type: 'error',
        text: '광고계정 ID, 엑세스라이선스, 비밀키를 모두 입력해주세요.'
      });
      return;
    }

    if (!/^\d+$/.test(next.customerId)) {
      setSaveFeedback({
        type: 'error',
        text: `광고계정 ID(CUSTOMER_ID)는 네이버 로그인 아이디('${next.customerId}')가 아니라 숫자 형태(예: 3581212)여야 합니다. [도구] > [SA API 사용 관리]의 숫자 CUSTOMER_ID를 입력해주세요.`
      });
      onTestStatusChange?.(false);
      return;
    }

    try {
      await onSaveCredentials(next);
      setSaveFeedback({
        type: 'success',
        text: 'Firebase Firestore 클라우드에 저장되어 실시간 동기화되었습니다.'
      });
      await runConnectionTest(next);
    } catch (err: any) {
      setSaveFeedback({
        type: 'error',
        text: err?.message || '저장 중 오류가 발생했습니다.'
      });
    }
  };

  const handleTestConnection = async () => {
    await runConnectionTest({
      customerId,
      accessLicense,
      secretKey
    });
  };

  const handleClear = () => {
    const askConfirm = onRequestConfirm || ((opts: any) => { if (window.confirm(opts.message)) opts.onConfirm(); });
    askConfirm({
      title: '네이버 검색광고 API 키 삭제 확인',
      message: '저장된 고객 ID, 라이선스, 비밀키를 모두 삭제하시겠습니까?\n삭제 후에는 검색광고 키워드 지수 조회가 제한됩니다.',
      confirmText: '키 삭제',
      onConfirm: async () => {
        setSaveFeedback(null);
        setTestResult(null);
        await onDeleteCredentials();
        onTestStatusChange?.(null);
        setCustomerId('');
        setAccessLicense('');
        setSecretKey('');
        setSaveFeedback({
          type: 'success',
          text: '저장된 네이버 검색광고 API 키가 초기화되었습니다.'
        });
      }
    });
  };

  return (
    <div className={isModal ? 'space-y-5' : 'space-y-6'}>
      {/* Header & Firebase Sync Banner */}
      {isModal ? (
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <p className="text-[13px] sm:text-sm text-gray-600">
            광고계정 ID, 엑세스라이선스, 비밀키를 직접 입력·수정하고 Firebase Firestore와 실시간으로 동기화합니다.
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {user ? (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
                <Cloud className="w-3.5 h-3.5 shrink-0" />
                <span>Firebase 실시간 동기화 ({user.email})</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-800">
                  <CloudOff className="w-3.5 h-3.5 shrink-0" />
                  <span>Firebase 미로그인</span>
                </div>
                <button
                  type="button"
                  onClick={onFirebaseLogin}
                  className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Firebase DB 로그인
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-brand-600 shrink-0" />
              <h2 className="text-lg font-bold text-slate-900">네이버 검색광고 API 키 보관소</h2>
            </div>
            <p className="text-[13px] sm:text-sm text-gray-600 mt-1">
              광고계정 ID, 엑세스라이선스, 비밀키를 직접 입력·수정하고 Firebase Firestore와 실시간으로 동기화합니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {user ? (
              <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
                <Cloud className="w-4 h-4 shrink-0" />
                <span>Firebase 실시간 동기화 연결됨 ({user.email})</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-800">
                  <CloudOff className="w-4 h-4 shrink-0" />
                  <span>Firebase 미로그인 (저장 시 로그인 후 클라우드 저장)</span>
                </div>
                <button
                  type="button"
                  onClick={onFirebaseLogin}
                  className="h-9 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Firebase DB 로그인
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Edit & Save Credentials Form + API Issuance Guide */}
        <div className="lg:col-span-7 space-y-5">
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
          >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">API 인증 정보 입력 및 수정</h3>
              <p className="text-[13px] text-gray-600 mt-0.5">
                저장 즉시 연관검색어 · 월간 검색량 조회 API에 자동 반영됩니다.
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-md text-xs font-semibold border whitespace-nowrap shrink-0 ${
                !isConfigured
                  ? 'bg-slate-100 text-slate-600 border-slate-200'
                  : !savedCustomerIdNumeric || testResult?.ok === false || apiTestStatus === 'error'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : testResult?.ok === true || apiTestStatus === 'verified'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}
            >
              {!isConfigured
                ? '미등록'
                : !savedCustomerIdNumeric
                ? 'ID 형식 오류'
                : testResult?.ok === false || apiTestStatus === 'error'
                ? '연결 실패'
                : testResult?.ok === true || apiTestStatus === 'verified'
                ? '연동 확인 완료'
                : '키 저장됨'}
            </span>
          </div>

          <div className="space-y-4">
            {/* Customer ID */}
            <div>
              <label className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                NAVER_AD_CUSTOMER_ID <span className="text-gray-600 font-normal">(광고계정 ID · 숫자만 입력)</span>
              </label>
              <input
                type="text"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                placeholder="예: 3581212"
                autoComplete="off"
                className={`w-full h-10 px-3 bg-white border rounded-lg text-sm font-mono text-slate-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 ${
                  inputCustomerIdInvalid
                    ? 'border-rose-400 focus:ring-rose-500/20 focus:border-rose-500'
                    : 'border-slate-300 focus:ring-brand-500/20 focus:border-brand-600'
                }`}
              />
              {inputCustomerIdInvalid ? (
                <p className="mt-1 text-[13px] text-rose-600 font-medium">
                  네이버 로그인 아이디(&apos;{inputCustomerIdTrimmed}&apos;)가 아니라 숫자 형태(예: 3581212)의 광고주 ID(CUSTOMER_ID)를 입력해주세요.
                </p>
              ) : (
                <p className="mt-1 text-[13px] text-gray-600">
                  네이버 로그인 아이디가 아닌 [SA API 사용 관리] 화면의 숫자 번호(예: 3581212)
                </p>
              )}
            </div>

            {/* Access License */}
            <div>
              <label className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                NAVER_AD_ACCESS_LICENSE <span className="text-gray-600 font-normal">(네이버 검색광고 엑세스라이선스)</span>
              </label>
              <div className="relative">
                <input
                  type={showLicense ? 'text' : 'password'}
                  value={accessLicense}
                  onChange={(e) => setAccessLicense(e.target.value)}
                  placeholder="엑세스라이선스 키 입력"
                  autoComplete="off"
                  className="w-full h-10 pl-3 pr-10 bg-white border border-slate-300 rounded-lg text-sm font-mono text-slate-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600"
                />
                <button
                  type="button"
                  onClick={() => setShowLicense((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-slate-700 cursor-pointer"
                  aria-label={showLicense ? '숨기기' : '보기'}
                >
                  {showLicense ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div className="mt-1 flex items-center justify-between text-[13px] text-gray-600">
                <span>보통 <span className="font-mono">0100...</span>으로 시작하는 영숫자 문자열</span>
                <span className="font-mono tabular-nums">{accessLicense.trim().length}자</span>
              </div>
            </div>

            {/* Secret Key */}
            <div>
              <label className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                NAVER_AD_SECRET_KEY <span className="text-gray-600 font-normal">(네이버 검색광고 비밀키)</span>
              </label>
              <div className="relative">
                <input
                  type={showSecret ? 'text' : 'password'}
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                  placeholder="비밀키 입력"
                  autoComplete="off"
                  className="w-full h-10 pl-3 pr-10 bg-white border border-slate-300 rounded-lg text-sm font-mono text-slate-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-slate-700 cursor-pointer"
                  aria-label={showSecret ? '숨기기' : '보기'}
                >
                  {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div className="mt-1 flex items-center justify-between text-[13px] text-gray-600">
                <span>보통 <span className="font-mono">AQAA...</span>로 시작해 <span className="font-mono">==</span>로 끝나는 문자열</span>
                <span className="font-mono tabular-nums">{secretKey.trim().length}자</span>
              </div>
            </div>
          </div>

          {saveFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                saveFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {saveFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{saveFeedback.text}</span>
            </div>
          )}

          {testResult && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                testResult.ok
                  ? 'bg-brand-50 border-brand-200 text-brand-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={isSaving}
                className="h-9 px-4 bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>저장 및 실시간 동기화</span>
              </button>

              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testing || !customerId.trim() || !accessLicense.trim() || !secretKey.trim()}
                className="h-9 px-3.5 bg-white hover:bg-neutral-50 disabled:opacity-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {testing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>API 연결 테스트</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleClear}
              disabled={!isConfigured && !customerId && !accessLicense && !secretKey}
              className="h-9 px-3 bg-white hover:bg-rose-50 disabled:opacity-40 text-rose-600 border border-rose-200 text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>키 삭제</span>
            </button>
          </div>
        </form>

        {/* Below Form: Naver Search Ad API Issuance Guide & Direct Links */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">네이버 검색광고 API 발급 방법 및 바로가기</h3>
              <p className="text-[13px] text-gray-600 mt-0.5">
                네이버 검색광고 회원(광고주 또는 파트너사)이면 누구나 무료로 API 키를 발급받을 수 있습니다.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="https://ads.naver.com/manage/ad-accounts/66083/dashboard"
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <span>네이버 검색광고 관리 바로가기</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
            {/* Step-by-step Issuance */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
              <div className="font-bold text-slate-900">1. API 서비스 신청 및 키 발급 절차</div>
              <ol className="space-y-1.5 text-gray-600 leading-relaxed list-decimal list-inside">
                <li>
                  오른쪽 위 <span className="font-semibold text-slate-800">[네이버 검색광고 관리 바로가기]</span>로 이동해 로그인합니다.
                </li>
                <li>
                  <span className="font-semibold text-slate-800">[도구] &gt; [SA API 사용 관리]</span> 메뉴로 이동합니다.
                </li>
                <li>
                  <span className="font-semibold text-slate-800">[네이버 검색광고 API 서비스 신청]</span> 버튼을 클릭하고 약관에 동의합니다.
                </li>
                <li>
                  발급 완료 후 화면에 표시되는 3가지 값(광고주 ID, 엑세스라이선스, 비밀키)을 위 입력란에 복사해 저장합니다.
                </li>
              </ol>
            </div>

            {/* Required Fields Explanation */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
              <div className="font-bold text-slate-900">2. 연동에 필요한 3가지 정보</div>
              <dl className="space-y-2 text-gray-600 leading-relaxed">
                <div>
                  <dt className="font-semibold text-slate-800 font-mono">CUSTOMER_ID (광고주 ID)</dt>
                  <dd>숫자 형태의 네이버 검색광고 계정 번호입니다.</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-800 font-mono">ACCESS_LICENSE (엑세스라이선스)</dt>
                  <dd>API 호출 시 사용하는 프로그램용 출입증 번호입니다.</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-800 font-mono">SECRET_KEY (비밀키)</dt>
                  <dd>출입증 확인용 암호로, 발급 직후 한 번만 표시될 수 있으므로 안전한 곳에 보관하세요.</dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Cautions */}
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-[13px] text-amber-900 space-y-1.5 leading-relaxed">
            <div className="flex items-center gap-1.5 font-bold">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
              <span>발급 및 관리 시 주의사항</span>
            </div>
            <p>
              • <strong>비밀키(SECRET_KEY)</strong>는 비밀번호처럼 취급해야 하며, 메신저나 메일, 캡처 이미지로 외부에 공유하지 마세요.
            </p>
            <p>
              • <strong>네이버 개발자센터(developers.naver.com)</strong>에서 발급받는 오픈API 키(Client ID / Secret)와는 용도가 다르므로 반드시{' '}
              <strong>네이버 검색광고(searchad.naver.com / ads.naver.com)</strong>에서 발급받은 키를 입력해주세요.
            </p>
          </div>
        </div>
        </div>

        {/* Right: Synced Key Status & Usage Guide */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">현재 보관된 키 상태</h3>

            <dl className="divide-y divide-slate-100 text-[13px]">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-gray-600">광고계정 ID</dt>
                <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                  {credentials.customerId.trim() || '미등록'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-gray-600">엑세스라이선스</dt>
                <dd className="font-mono text-slate-700">{maskKey(credentials.accessLicense)}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-gray-600">비밀키</dt>
                <dd className="font-mono text-slate-700">{maskKey(credentials.secretKey)}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-gray-600">동기화 방식</dt>
                <dd className="font-medium text-slate-800">
                  {user ? 'Firebase Firestore 실시간' : 'Firebase 로그인 필요'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-gray-600">마지막 수정</dt>
                <dd className="font-mono text-gray-600 tabular-nums">
                  {formatDateTime(credentials.updatedAt)}
                </dd>
              </div>
            </dl>

            <button
              type="button"
              onClick={onGoToTracker}
              className="w-full h-9 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>순위 추적 · 연관검색어에서 바로 조회</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5 text-[13px] text-gray-600 leading-relaxed">
            <h4 className="font-bold text-slate-900 text-sm">보안 및 활용 안내</h4>
            <p>
              • 저장된 키는 Firebase 보안 규칙에 의해 본인 로그인 계정(<span className="font-mono">uid</span>)에서만 읽고 수정할 수 있습니다.
            </p>
            <p>
              • 다른 PC나 브라우저에서 같은 Google 계정으로 로그인하면 저장된 API 키가 자동으로 불러와집니다.
            </p>
            <p>
              • 연관검색어 조회 시 서버가 보관된 키로 HMAC-SHA256 서명을 생성해 월간 PC/모바일 검색량, 클릭수, 경쟁도를 가져옵니다.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
