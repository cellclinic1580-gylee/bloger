import React, { useState, useEffect, useMemo, useCallback } from 'react';
import axios from 'axios';
import * as XLSX from 'xlsx';
import {
  Search,
  Download,
  Loader2,
  Link as LinkIcon,
  Mail,
  Award,
  Sparkles,
  CheckCircle2,
  Settings,
  X,
  LogIn,
  LogOut,
  Send,
  AlertCircle,
  History,
  FileSpreadsheet,
  Save,
  Store,
  LayoutDashboard,
  Menu,
  TrendingUp,
  KeyRound,
  Users,
  Activity,
  MapPin,
  SlidersHorizontal,
  Compass,
  Trash2,
  ChevronDown,
  Clock,
  ExternalLink
} from 'lucide-react';
import {
  BlogResult,
  SearchHistoryItem,
  DbExcelRow,
  WorkspaceView,
  RankSnapshot,
  NaverAdCredentials,
  RelevanceCustomer,
  CompetitivenessScoreConfig,
  WebCompetitivenessSnapshot,
  PlaceScoreConfig,
  PlaceScoreSnapshot,
  PlaceStorePlaceEntry,
  EmailTemplate
} from './types';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import {
  initAuth,
  googleSignIn,
  firebaseGoogleSignIn,
  silentGmailTokenRefresh,
  requestTokenFromOpenTabs,
  subscribeCrossTabTokenUpdates,
  getTokenRemainingMs,
  clearAccessToken,
  formatAuthError,
  logout,
  sendEmail,
  getAccessToken,
  auth
} from './auth';
import type { GmailOutreachStats } from './gmailOutreach';
import type { User } from 'firebase/auth';
import {
  saveSearchResult,
  getSavedSearches,
  subscribeSavedSearches,
  deleteSavedSearch,
  deleteAllSavedSearches,
  deleteRowFromSearchDoc,
  SavedSearch,
  ContactHistory,
  saveContactHistory,
  subscribeContactHistory,
  getUserContactHistory,
  getUserContactHistoryThreadIds,
  saveSearchHistoryToDb,
  subscribeSearchHistory,
  deleteSearchHistoryFromDb,
  clearAllSearchHistoryFromDb,
  deleteRowFromHistoryDoc,
  saveUserSettingsToDb,
  subscribeUserSettings,
  saveRankSnapshotToDb,
  subscribeRankSnapshots,
  deleteRankSnapshotFromDb,
  saveNaverApiSettingsToDb,
  subscribeNaverApiSettings,
  deleteNaverApiSettingsFromDb,
  subscribeRelevanceCustomers,
  createManualRelevanceCustomerInDb,
  upsertAutoRelevanceCustomerInDb,
  updateRelevanceCustomerInDb,
  deleteRelevanceCustomerFromDb,
  deleteRelevanceCustomersBatchFromDb,
  saveCompetitivenessConfigToDb,
  subscribeCompetitivenessConfig,
  saveCompetitivenessSnapshotToDb,
  subscribeCompetitivenessSnapshots,
  deleteCompetitivenessSnapshotFromDb,
  savePlaceScoreConfigToDb,
  subscribePlaceScoreConfig,
  savePlaceScoreSnapshotToDb,
  subscribePlaceScoreSnapshots,
  deletePlaceScoreSnapshotFromDb,
  saveGmailOutreachCacheToDb,
  subscribeGmailOutreachCache,
  migrateLegacyLocalStorageToFirebase
} from './db';
import { HomeDashboard } from './components/HomeDashboard';
import { HistoryView } from './components/HistoryView';
import { DatabaseView } from './components/DatabaseView';
import { RankTrackerView } from './components/RankTrackerView';
import { NaverApiSettingsView } from './components/NaverApiSettingsView';
import { RelevanceCrmView } from './components/RelevanceCrmView';
import { WebCompetitivenessView } from './components/WebCompetitivenessView';
import { PlaceScoreView } from './components/PlaceScoreView';
import { createDefaultCompetitivenessConfig } from './utils/competitiveness';
import { createDefaultPlaceScoreConfig, parsePlaceEntriesFromSettings } from './utils/placeScore';
import { getCustomerSendSummary } from './utils/contactSendHistory';
import {
  ATTACHED_CRM_SHEET_URL,
  ATTACHED_CRM_SYNC_VERSION,
  buildCrmImportPlan,
  parseCrmSheetMatrix,
  parseDelimitedMatrix
} from './utils/crmSpreadsheetImport';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function parseStoreKeywords(raw: string): string[] {
  return Array.from(
    new Set(
      String(raw || '')
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).slice(0, 30);
}

function formatStoreKeywords(list: string[]): string {
  return Array.from(new Set((list || []).map((s) => String(s || '').trim()).filter(Boolean)))
    .slice(0, 30)
    .join(', ')
    .slice(0, 500);
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function arePlaceEntriesEqual(a: PlaceStorePlaceEntry[], b: PlaceStorePlaceEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      (a[i]?.storeKeyword || '').trim() !== (b[i]?.storeKeyword || '').trim() ||
      (a[i]?.placeUrl || '').trim() !== (b[i]?.placeUrl || '').trim()
    ) {
      return false;
    }
  }
  return true;
}

function placeEntriesToStoreSettings(entries: PlaceStorePlaceEntry[]): {
  storeKeyword: string;
  storePlaceUrls: Record<string, string>;
} {
  const cleanKeywords: string[] = [];
  const cleanUrls: Record<string, string> = {};
  for (const item of entries || []) {
    const kw = String(item?.storeKeyword || '').trim().slice(0, 100);
    const url = String(item?.placeUrl || '').trim().slice(0, 400);
    if (kw) {
      if (!cleanKeywords.includes(kw)) cleanKeywords.push(kw);
      if (url) cleanUrls[kw] = url;
    }
  }
  return {
    storeKeyword: formatStoreKeywords(cleanKeywords),
    storePlaceUrls: cleanUrls
  };
}

export default function App() {
  const [activeView, setActiveView] = useState<WorkspaceView>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [keyword, setKeyword] = useState('');
  const [limit, setLimit] = useState(50);
  const [useAiAnalysis, setUseAiAnalysis] = useState(false);
  const [device, setDevice] = useState<'PC' | 'Mobile'>('PC');
  const [searchTab, setSearchTab] = useState<'VIEW' | '통합검색'>('VIEW');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<BlogResult[]>([]);
  const [workspaceSearchDatetime, setWorkspaceSearchDatetime] = useState('');
  const [error, setError] = useState('');

  // Tracked/pinned target keywords for dashboard intelligence (Firebase user_settings)
  const [trackedKeywords, setTrackedKeywords] = useState<string[]>([]);

  // Cumulative DB Excel Ledger State (Firebase saved_searches)
  const [currentSearchId, setCurrentSearchId] = useState<string | null>(null);
  const [isSavingDb, setIsSavingDb] = useState(false);
  const [savedSearchesList, setSavedSearchesList] = useState<SavedSearch[]>([]);
  const [isLoadingSearches, setIsLoadingSearches] = useState(false);
  const [dbViewMode, setDbViewMode] = useState<'excel' | 'grouped'>('excel');
  const [dbSourceFilter, setDbSourceFilter] = useState<'ALL' | 'SEARCH' | 'CRM'>('ALL');
  const [dbSearchFilter, setDbSearchFilter] = useState('');
  const [dbGradeFilter, setDbGradeFilter] = useState<'ALL' | 'S' | 'A' | 'B' | 'C'>('ALL');
  const [selectedDbRowIds, setSelectedDbRowIds] = useState<Set<string>>(new Set());

  // Relevance CRM (매장연관성 고객관리) State (Firebase relevance_customers)
  const [relevanceCustomers, setRelevanceCustomers] = useState<RelevanceCustomer[]>([]);
  const relevanceCustomersRef = React.useRef<RelevanceCustomer[]>(relevanceCustomers);
  useEffect(() => {
    relevanceCustomersRef.current = relevanceCustomers;
  }, [relevanceCustomers]);
  const [isScanningDbRelevance, setIsScanningDbRelevance] = useState(false);
  const [scanDbProgress, setScanDbProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0
  });
  const [hasLoadedRelevanceCustomers, setHasLoadedRelevanceCustomers] = useState(false);
  const attachedSheetAutoSyncedUidRef = React.useRef<string>('');
  const [attachedSheetBanner, setAttachedSheetBanner] = useState<{
    pendingCreateCount: number;
    pendingUpdateCount: number;
    autoUpdatedCount: number;
    isAutoSyncing: boolean;
  } | null>(null);

  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isAutoConnectingGmail, setIsAutoConnectingGmail] = useState(false);
  const silentAutoAttemptedUidRef = React.useRef<string>('');
  const lastSilentAttemptMsRef = React.useRef<number>(0);
  const [cachedGmailOutreachStats, setCachedGmailOutreachStats] = useState<GmailOutreachStats | null>(null);
  const [testEmail, setTestEmail] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);

  // 6 Aesthetic Email Templates Management State
  const DEFAULT_TEMPLATES = [
    {
      id: 't1',
      name: '프리미엄 피부관리 초청 (권장)',
      subject: '안녕하세요 {닉네임}님, [{블로그명}] 포스팅 보시고 피부 힐링 관리 초청차 연락드립니다',
      content: `안녕하세요 {닉네임}님!

올려주신 [{블로그명}]의 정성스러운 포스팅과 세련된 분위기를 감명 깊게 보고 직접 인사드리게 되었습니다.

저희 에스테틱 샵에서는 프리미엄 맞춤 피부관리(윤곽/수분/피부결 케어) 및 힐링케어를 전문으로 진행하고 있습니다. {닉네임}님께 저희 샵의 대표 케어 프로그램을 무료로 경험해 보실 수 있는 특별 초청 기회를 드리고자 합니다.

[VIP 무료 체험 안내]
• 체험 케어: 프리미엄 피부케어 (맞춤 페이셜 & 1:1 디테일 관리)
• 제공 혜택: 1:1 맞춤 상담 + 프리미엄 피부케어 프로그램 전액 지원
• 진행 위치: (에스테틱 샵 위치 및 주소)
• 소요 시간: 약 60분~90분 (프라이빗 룸 100% 예약제)

일상의 피로를 풀고 피부에 휴식을 선물하는 편안한 시간이 되실 수 있도록 정성껏 준비하겠습니다.
참여를 원하시거나 문의사항이 있으시면 본 메일에 회신 주시거나 아래 연락처로 편하게 문자 주시기 바랍니다!

- 에스테틱 샵 명칭: 
- 문의/예약 연락처: 010-XXXX-XXXX
- 카카오톡 / 인스타그램 ID: 

오늘도 건강하고 아름다운 하루 보내세요!

감사합니다.`
    },
    {
      id: 't2',
      name: '아로마 바디케어 & 스파 초청',
      subject: '안녕하세요 {닉네임}님, [{블로그명}]의 정성스러운 글 보며 아로마 바디케어 초청드립니다',
      content: `안녕하세요 {닉네임}님!

평소 올려주시는 [{블로그명}]의 섬세하고 알찬 글들을 즐겁게 읽고 있습니다.
지친 일상 속에서 편안한 쉼이 필요하실 {닉네임}님을 위해 저희 샵의 '프리미엄 아로마 바디케어' 초청권을 준비했습니다.

천연 아로마 오일을 활용한 프라이빗 바디 라인 관리 및 림프 힐링 케어로 온몸의 묵은 피로를 싹 풀어드리고자 합니다.

[힐링 바디케어 무료 체험]
• 체험 내역: 1:1 맞춤 아로마 바디케어 (상체/하체 또는 전신 림프 케어)
• 제공 혜택: 최고급 천연 아로마 오일 바디 케어 무료 체험
• 위치: (에스테틱 위치 입력)
• 이용 방식: 100% 1:1 프라이빗 룸 예약제

{닉네임}님께서 편하신 날짜와 시간에 방문해 주시면 정성 가득한 최상의 케어로 모시겠습니다.
관심이 있으시다면 본 메일에 회신 주시거나 아래 담당자 번호로 편하게 말씀해 주세요!

- 에스테틱 매장명: 
- 예약 및 담당자 연락처: 010-XXXX-XXXX

감사합니다.`
    },
    {
      id: 't3',
      name: '피부 & 바디 토탈 에스테틱',
      subject: '{닉네임}님! [{키워드}] 에스테틱 VIP 맞춤 케어 체험 제안드립니다',
      content: `안녕하세요 {닉네임}님.

[{블로그명}]의 퀄리티 높은 리뷰 포스팅을 감명 깊게 읽고 저희 에스테틱 체험단으로 모시고 싶어 따뜻한 마음으로 메일 올립니다.

저희 샵은 1:1 맞춤 피부관리와 프라이빗 아로마 바디관리를 전문으로 하는 토탈 뷰티 에스테틱입니다.

[체험 혜택 안내]
• 선택 1: 프리미엄 페이셜 피부케어 (수분/윤곽/진정 집중 케어)
• 선택 2: 힐링 아로마 바디케어 (순환 & 아로마 테라피)
• 위치: (샵 위치 및 오시는 길)
• 일정: {닉네임}님 편하신 일시에 1:1 사전 예약 진행

체험 후 솔직하고 정성스러운 블로그 후기 1회 작성을 부탁드리며, 최상의 힐링 시간을 약속드립니다.

참여 의향이 있으시다면 메일 회신이나 010-XXXX-XXXX로 편하게 연락 부탁드립니다.

감사합니다.`
    },
    {
      id: 't4',
      name: '산전산후 케어 전문 초청',
      subject: '안녕하세요 {닉네임}님, [{블로그명}] 포스팅 보시고 전문 산전산후 케어 초청차 연락드립니다',
      content: `안녕하세요 {닉네임}님!

올려주신 [{블로그명}]의 섬세하고 정성스러운 일상 포스팅을 인상 깊게 보았습니다.

저희 에스테틱 샵에서는 예비 맘 및 출산 후 산모님들을 위한 '프리미엄 산전·산후 전문 힐링 케어'를 운영하고 있습니다. {닉네임}님(또는 주위 지인분)을 위해 전문 테라피스트의 프라이빗 산전/산후 맞춤 케어 무료 체험 기회를 선물해 드리고자 합니다.

[산전·산후 VIP 케어 안내]
• 체험 항목: 산전 순환 관리 또는 산후 골반/부종 릴렉스 케어
• 제공 혜택: 1:1 맞춤 컨설팅 + 임산부 전용 천연 오일 케어 무료 체험
• 케어 특징: 무자극 천연 오일 사용, 프라이빗 100% 예약제
• 위치: (에스테틱 매장 주소)

몸과 마음의 피로를 편안하게 해소하실 수 있도록 정성껏 모시겠습니다.
관심이 있으시다면 본 메일로 답장해 주시거나 아래 번호로 편하게 문자 남겨주세요!

- 문의 및 예약: 010-XXXX-XXXX
- 매장명 / 담당자: 

감사합니다.`
    },
    {
      id: 't5',
      name: '브라이덜 웨딩케어 특화 초청',
      subject: '{닉네임}님, [{블로그명}]의 예쁜 스타일 보며 브라이덜 웨딩케어 초청드립니다',
      content: `안녕하세요 {닉네임}님!

평소 [{블로그명}]에 올려주시는 감각적이고 아름다운 포스팅들을 매우 인상 깊게 감상하고 있습니다.

저희 에스테틱 샵에서는 예비 신부님 및 중요한 이벤트를 앞둔 분들을 위한 '브라이덜 웨딩케어 (드레스 라인 & 피부 톤업)' 프로그램을 전문으로 진행하고 있습니다. {닉네임}님께 저희 샵의 대표 웨딩 케어를 직접 체험해 보실 수 있도록 특별 무료 초대권을 전해드립니다.

[브라이덜 웨딩케어 체험 안내]
• 체험 케어: 승모근/목선 라인 정돈 + 광채 수분 페이셜 웨딩 케어
• 제공 혜택: 드레스 핏 맞춤 라인 집중 케어 전액 지원
• 케어 특징: 프라이빗 1:1 예약제, 1회 관리로도 차오르는 광채 피부
• 진행 위치: (에스테틱 매장 위치)

중요한 날을 더욱 빛나게 만들어드릴 최상의 뷰티 케어를 준비하겠습니다.
메일 회신이나 문자로 편하신 날짜를 말씀해 주시면 일정을 우선 안내 도와드리겠습니다!

- 에스테틱 샵 명칭: 
- 예약/문의: 010-XXXX-XXXX

감사합니다.`
    },
    {
      id: 't6',
      name: '간결한 1:1 스킨케어 제안',
      subject: '{닉네임}님, 에스테틱 피부관리 1:1 체험 초청건으로 연락드립니다',
      content: `안녕하세요 {닉네임}님!

[{블로그명}]에서 보여주신 세련된 스타일과 정성스러운 포스팅에 반해 연락드리게 되었습니다.

저희 에스테틱의 대표 피부관리(또는 아로마 바디케어) 프로그램을 무료로 경험해 보실 수 있도록 VIP 초대권을 준비했습니다.

• 케어 항목: 맞춤 피부관리 OR 아로마 바디케어 (선택 가능)
• 제공 혜택: 1:1 프라이빗 케어 전액 무료 지원
• 위치: (매장 상세 위치)

편하신 스케줄에 맞춰 원하시는 시간대로 예약을 도와드리겠습니다.
관심 있으시면 이 메일의 회신 또는 문자로 편하게 말씀해주세요!

- 문의 연락처: 010-XXXX-XXXX

감사합니다.`
    }
  ];

  const [emailTemplates, setEmailTemplates] = useState<EmailTemplate[]>(DEFAULT_TEMPLATES);

  const [activeTemplateIdx, setActiveTemplateIdx] = useState(0);
  const [templateNameInput, setTemplateNameInput] = useState(DEFAULT_TEMPLATES[0]?.name || '프리미엄 피부관리 초청 (권장)');
  const [senderEmail, setSenderEmail] = useState('cellclinic1580@gmail.com');
  const [emailSubject, setEmailSubject] = useState(DEFAULT_TEMPLATES[0]?.subject || '');
  const [emailContent, setEmailContent] = useState(DEFAULT_TEMPLATES[0]?.content || '');
  const [saveSuccessToast, setSaveSuccessToast] = useState(false);
  const [isSavingEmailSettings, setIsSavingEmailSettings] = useState(false);
  const [toastNotification, setToastNotification] = useState<{
    show: boolean;
    type: 'success' | 'error' | 'info';
    title: string;
    message: string;
  } | null>(null);
  const toastTimeoutRef = React.useRef<any>(null);

  const showToast = (title: string, message: string, type: 'success' | 'error' | 'info' = 'success') => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToastNotification({ show: true, type, title, message });
    toastTimeoutRef.current = setTimeout(() => {
      setToastNotification((prev) => (prev ? { ...prev, show: false } : null));
    }, 3800);
  };

  const [showEmailSettings, setShowEmailSettings] = useState(false);
  const [showTemplatePickerModal, setShowTemplatePickerModal] = useState(false);
  const [draftTemplateIdx, setDraftTemplateIdx] = useState(0);
  const [showNaverApiModal, setShowNaverApiModal] = useState(false);
  const [showScoreCalcModal, setShowScoreCalcModal] = useState(false);

  // Workspace Index Scoring Weights State (Rank/Exposure, Suitability, Quality)
  const [scoreWeights, setScoreWeights] = useState<{ rank: number; suitability: number; quality: number }>(() => {
    try {
      const saved = localStorage.getItem('workspace_score_weights');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          typeof parsed.rank === 'number' &&
          typeof parsed.suitability === 'number' &&
          typeof parsed.quality === 'number'
        ) {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
    return { rank: 50, suitability: 30, quality: 20 };
  });

  const handleUpdateScoreWeights = (next: { rank: number; suitability: number; quality: number }) => {
    setScoreWeights(next);
    try {
      localStorage.setItem('workspace_score_weights', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const getWeightedScore = (
    rawExposure: number = 0,
    rawSuitability: number = 0,
    rawQuality: number = 0,
    weights: { rank: number; suitability: number; quality: number }
  ) => {
    const exp = weights.rank === 50 ? rawExposure : Math.round((rawExposure / 50) * weights.rank);
    const suit =
      weights.suitability === 30 ? rawSuitability : Math.round((rawSuitability / 30) * weights.suitability);
    const qual = weights.quality === 20 ? rawQuality : Math.round((rawQuality / 20) * weights.quality);
    const total = exp + suit + qual;
    let grade = 'B등급';
    if (total >= 80) grade = 'S등급';
    else if (total >= 60) grade = 'A등급';
    else if (total >= 40) grade = 'B등급';
    else grade = 'C등급';

    return { exp, suit, qual, total, grade };
  };

  const showEmailSettingsRef = React.useRef(showEmailSettings);
  useEffect(() => {
    showEmailSettingsRef.current = showEmailSettings;
  }, [showEmailSettings]);

  const handleSelectTemplate = (idx: number) => {
    const updated = [...emailTemplates];
    updated[activeTemplateIdx] = {
      ...updated[activeTemplateIdx],
      name: templateNameInput,
      subject: emailSubject,
      content: emailContent
    };
    setEmailTemplates(updated);
    setActiveTemplateIdx(idx);
    setTemplateNameInput(updated[idx].name);
    setEmailSubject(updated[idx].subject);
    setEmailContent(updated[idx].content);
  };

  const handleSaveEmailSettings = async () => {
    const updated = [...emailTemplates];
    updated[activeTemplateIdx] = {
      ...updated[activeTemplateIdx],
      name: templateNameInput.trim() || updated[activeTemplateIdx].name,
      subject: emailSubject,
      content: emailContent
    };
    setEmailTemplates(updated);

    try {
      localStorage.setItem('aesthetic_templates_v3', JSON.stringify(updated));
    } catch (e) {
      console.warn('LocalStorage save warning:', e);
    }

    const activeUser = user || auth.currentUser;
    if (!activeUser) {
      setSaveSuccessToast(true);
      setTimeout(() => setSaveSuccessToast(false), 3500);
      showToast(
        '템플릿 설정 저장 완료',
        `'${updated[activeTemplateIdx].name}' 템플릿 설정이 로컬에 저장되었습니다. (클라우드 동기화는 Google 계정 연동 필요)`,
        'info'
      );
      return;
    }

    setIsSavingEmailSettings(true);
    try {
      await saveUserSettingsToDb(activeUser.uid, {
        emailTemplates: updated,
        activeTemplateIdx,
        emailSubject,
        emailContent,
        senderEmail
      });

      setSaveSuccessToast(true);
      setTimeout(() => {
        setSaveSuccessToast(false);
      }, 3500);

      showToast(
        '템플릿 설정 저장 완료',
        `'${updated[activeTemplateIdx].name}' 메일 템플릿이 Firebase 클라우드에 성공적으로 저장되었습니다.`,
        'success'
      );
    } catch (err: any) {
      console.error('Failed saving email settings:', err);
      showToast(
        '템플릿 저장 실패',
        `메일 템플릿 저장 중 오류가 발생했습니다: ${err?.message || String(err)}`,
        'error'
      );
    } finally {
      setIsSavingEmailSettings(false);
    }
  };

  const handleOpenTemplatePicker = () => {
    setDraftTemplateIdx(activeTemplateIdx);
    setShowTemplatePickerModal(true);
  };

  const handleApplyPickedTemplate = async (idx: number) => {
    const target = emailTemplates[idx];
    if (!target) return;

    setActiveTemplateIdx(idx);
    setTemplateNameInput(target.name);
    setEmailSubject(target.subject);
    setEmailContent(target.content);
    setShowTemplatePickerModal(false);

    const activeUid = auth.currentUser?.uid || user?.uid;
    if (activeUid) {
      try {
        await saveUserSettingsToDb(activeUid, {
          emailTemplates,
          activeTemplateIdx: idx,
          emailSubject: target.subject,
          emailContent: target.content,
          senderEmail
        });
      } catch (err) {
        console.error('Failed syncing selected template to Firebase:', err);
      }
    }

    showNotice(
      '메일 템플릿 적용 완료',
      `발송 메일 템플릿이 [${target.name}] 양식으로 변경되었습니다.\n전체 메일 발송 및 1:1 메일 발송 시 해당 템플릿이 사용됩니다.`,
      'success'
    );
  };

  const replaceTemplateVars = (
    text: string,
    data?: { author?: string; blog_name?: string; username?: string },
    currentKeyword?: string
  ) => {
    if (!text) return '';
    const name = data?.author && data.author !== '정보 없음' ? data.author : data?.blog_name || '블로거';
    const blog = data?.blog_name && data.blog_name !== '정보 없음' ? data.blog_name : '블로그';
    const id = data?.username || '네이버아이디';
    const kw = currentKeyword || '매장';

    return text
      .replace(/\{닉네임\}/g, name)
      .replace(/\{블로그명\}/g, blog)
      .replace(/\{아이디\}/g, id)
      .replace(/\{키워드\}/g, kw);
  };

  // 1:1 Individual & Batch Email State
  const [selectedBlogger, setSelectedBlogger] = useState<BlogResult | null>(null);
  const [individualRecipient, setIndividualRecipient] = useState('');
  const [individualSubject, setIndividualSubject] = useState('');
  const [individualContent, setIndividualContent] = useState('');
  const [individualTemplateIdx, setIndividualTemplateIdx] = useState<number>(0);
  const [isSendingIndividual, setIsSendingIndividual] = useState(false);
  const [isSendingBatch, setIsSendingBatch] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0 });
  const [batchSendIntervalSec, setBatchSendIntervalSec] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('blogger_batch_send_interval_sec');
      return saved ? Math.max(1, Math.min(30, parseInt(saved, 10) || 3)) : 3;
    } catch {
      return 3;
    }
  });
  const cancelBatchSendRef = React.useRef(false);

  // Batch Send Safety Interval Confirmation Modal State
  const [batchSendConfirmModal, setBatchSendConfirmModal] = useState<{
    show: boolean;
    historyItem?: SearchHistoryItem;
    targetCount: number;
    keyword: string;
  } | null>(null);

  const [toastInfo, setToastInfo] = useState<{
    show: boolean;
    status: 'sending' | 'completed' | 'failed';
    current: number;
    total: number;
    successCount: number;
    failCount: number;
    currentTarget: string;
    lastError: string;
    waitingCountdown?: number;
  }>({
    show: false,
    status: 'sending',
    current: 0,
    total: 0,
    successCount: 0,
    failCount: 0,
    currentTarget: '',
    lastError: '',
    waitingCountdown: 0
  });

  const [noticeModal, setNoticeModal] = useState<{
    show: boolean;
    type: 'info' | 'success' | 'error';
    title: string;
    message: string;
  } | null>(null);

  const [confirmModal, setConfirmModal] = useState<{
    show: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    isDestructive?: boolean;
    onConfirm: () => void | Promise<void>;
  } | null>(null);

  // Contact History State
  const [contactHistorySet, setContactHistorySet] = useState<Set<string>>(new Set());
  const [contactHistoryThreadIds, setContactHistoryThreadIds] = useState<Set<string>>(new Set());
  const [contactHistoryRecords, setContactHistoryRecords] = useState<ContactHistory[]>([]);
  const [gmailSyncNonce, setGmailSyncNonce] = useState(0);

  // Store Relevance State (Firebase user_settings)
  const [showStoreRelevanceModal, setShowStoreRelevanceModal] = useState(false);
  const [storeKeyword, setStoreKeyword] = useState<string>('');
  const storeKeywordRef = React.useRef<string>(storeKeyword);
  useEffect(() => {
    storeKeywordRef.current = storeKeyword;
  }, [storeKeyword]);
  const [storePlaceUrls, setStorePlaceUrls] = useState<Record<string, string>>({});
  const storePlaceUrlsRef = React.useRef<Record<string, string>>(storePlaceUrls);
  useEffect(() => {
    storePlaceUrlsRef.current = storePlaceUrls;
  }, [storePlaceUrls]);

  // Search History State (Firebase search_history)
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);
  const searchHistoryRef = React.useRef<SearchHistoryItem[]>(searchHistory);
  useEffect(() => {
    searchHistoryRef.current = searchHistory;
  }, [searchHistory]);

  // Rank Snapshots State (Firebase rank_snapshots)
  const [rankSnapshots, setRankSnapshots] = useState<RankSnapshot[]>([]);

  // Naver Search Ad API Credentials State (Synced in real-time with Firebase)
  const [naverAdCredentials, setNaverAdCredentials] = useState<NaverAdCredentials>({
    customerId: '',
    accessLicense: '',
    secretKey: ''
  });
  const [isSavingNaverApi, setIsSavingNaverApi] = useState(false);
  const [naverApiTestStatus, setNaverApiTestStatus] = useState<'idle' | 'verified' | 'error'>('idle');
  const [dbSyncError, setDbSyncError] = useState<string>('');

  // Web Competitiveness Index State (Firebase web_competitiveness_configs & web_competitiveness_snapshots)
  const [competitivenessConfig, setCompetitivenessConfig] = useState<CompetitivenessScoreConfig>(() =>
    createDefaultCompetitivenessConfig('')
  );
  const competitivenessConfigRef = React.useRef<CompetitivenessScoreConfig>(competitivenessConfig);
  useEffect(() => {
    competitivenessConfigRef.current = competitivenessConfig;
  }, [competitivenessConfig]);
  const [competitivenessSnapshots, setCompetitivenessSnapshots] = useState<WebCompetitivenessSnapshot[]>([]);
  const [isAutoSyncingWcConfig, setIsAutoSyncingWcConfig] = useState(false);

  // Place Score Index State (Firebase place_score_configs & place_score_snapshots)
  const [placeScoreConfig, setPlaceScoreConfig] = useState<PlaceScoreConfig>(() =>
    createDefaultPlaceScoreConfig('', {})
  );
  const placeScoreConfigRef = React.useRef<PlaceScoreConfig>(placeScoreConfig);
  useEffect(() => {
    placeScoreConfigRef.current = placeScoreConfig;
  }, [placeScoreConfig]);
  const [placeScoreSnapshots, setPlaceScoreSnapshots] = useState<PlaceScoreSnapshot[]>([]);
  const [isAutoSyncingPlaceConfig, setIsAutoSyncingPlaceConfig] = useState(false);

  const migratedLocalOnceRef = React.useRef(false);
  const dirtyWcConfigRef = React.useRef(false);
  const dirtyStoreKeywordSyncRef = React.useRef(false);
  const hasRemoteWcConfigRef = React.useRef(false);
  const hasRemoteStoreKeywordRef = React.useRef(false);
  const dirtyPlaceConfigRef = React.useRef(false);
  const dirtyPlaceStoreSyncRef = React.useRef(false);
  const hasRemotePlaceConfigRef = React.useRef(false);
  const hasRemotePlaceUrlsRef = React.useRef(false);

  const showNotice = (title: string, message: string, type: 'info' | 'success' | 'error' = 'info') => {
    setNoticeModal({ show: true, type, title, message });
  };

  const requestConfirm = (options: {
    title?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    isDestructive?: boolean;
    onConfirm: () => void | Promise<void>;
  }) => {
    setConfirmModal({
      show: true,
      title: options.title || '정말로 삭제하시겠습니까?',
      message: options.message,
      confirmText: options.confirmText || '삭제하기',
      cancelText: options.cancelText || '취소',
      isDestructive: options.isDestructive !== false,
      onConfirm: options.onConfirm
    });
  };

  useEffect(() => {
    let unsubSavedSearches: (() => void) | null = null;
    let unsubSearchHistory: (() => void) | null = null;
    let unsubRankSnapshots: (() => void) | null = null;
    let unsubNaverApi: (() => void) | null = null;
    let unsubRelevanceCustomers: (() => void) | null = null;
    let unsubContactHistory: (() => void) | null = null;
    let unsubCompetitivenessConfig: (() => void) | null = null;
    let unsubCompetitivenessSnapshots: (() => void) | null = null;
    let unsubPlaceScoreConfig: (() => void) | null = null;
    let unsubPlaceScoreSnapshots: (() => void) | null = null;
    let unsubUserSettings: (() => void) | null = null;
    let unsubGmailOutreachCache: (() => void) | null = null;

    const handleSyncError = (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err || 'Firestore 동기화 오류');
      setDbSyncError(msg);
    };

    const unsubscribe = initAuth(
      async (currentUser, authToken) => {
        setAuthReady(true);
        setUser(currentUser);
        if (authToken) {
          setToken(authToken);
        }
        setDbSyncError('');
        if (currentUser.email) {
          setSenderEmail(currentUser.email);
        }

        // If Firebase user is already signed in but OAuth access token is not in memory (e.g. page reload / new window),
        // check live sibling browser tabs first via BroadcastChannel, then try silent GIS token refresh.
        if (!authToken && currentUser.email && silentAutoAttemptedUidRef.current !== currentUser.uid) {
          silentAutoAttemptedUidRef.current = currentUser.uid;
          lastSilentAttemptMsRef.current = Date.now();
          setIsAutoConnectingGmail(true);
          silentGmailTokenRefresh(currentUser.email, currentUser.uid)
            .then((freshToken) => {
              if (freshToken && auth.currentUser?.uid === currentUser.uid) {
                setToken(freshToken);
                setGmailSyncNonce((n) => n + 1);
              }
            })
            .catch(() => {
              // Silent check only; button remains available if user interaction is required
            })
            .finally(() => {
              setIsAutoConnectingGmail(false);
            });
        }

        // One-time migration of any legacy browser localStorage data & pre-login session items to Firebase
        if (!migratedLocalOnceRef.current) {
          migratedLocalOnceRef.current = true;
          try {
            const migratedCount = await migrateLegacyLocalStorageToFirebase(currentUser.uid);

            // Also flush any temporary pre-login session history items into Firestore
            const sessionHistItems = searchHistoryRef.current.filter((h) => h.id.startsWith('session_'));
            for (const h of sessionHistItems) {
              await saveSearchHistoryToDb(currentUser.uid, h);
            }

            // Flush any temporary pre-login relevance customers into Firestore
            const sessionCustomers = relevanceCustomersRef.current.filter((c) => !c.id || c.id.startsWith('local_'));
            for (const c of sessionCustomers) {
              const { id: _cid, userId: _cuid, createdAt: _ca, updatedAt: _ua, ...rest } = c;
              if (c.source === 'manual') {
                await createManualRelevanceCustomerInDb(currentUser.uid, rest);
              } else {
                await upsertAutoRelevanceCustomerInDb(currentUser.uid, rest);
              }
            }

            // Flush dirty competitiveness config & synced storeKeyword edited before sign-in
            if (dirtyWcConfigRef.current) {
              await saveCompetitivenessConfigToDb(currentUser.uid, competitivenessConfigRef.current);
              dirtyWcConfigRef.current = false;
            }
            if (dirtyStoreKeywordSyncRef.current) {
              await saveUserSettingsToDb(currentUser.uid, {
                storeKeyword: formatStoreKeywords(competitivenessConfigRef.current.storeKeywords)
              });
              dirtyStoreKeywordSyncRef.current = false;
            }
            if (dirtyPlaceConfigRef.current) {
              await savePlaceScoreConfigToDb(currentUser.uid, placeScoreConfigRef.current);
              dirtyPlaceConfigRef.current = false;
            }
            if (dirtyPlaceStoreSyncRef.current) {
              const synced = placeEntriesToStoreSettings(placeScoreConfigRef.current.storePlaces);
              await saveUserSettingsToDb(currentUser.uid, synced);
              dirtyPlaceStoreSyncRef.current = false;
            }

            if (migratedCount > 0) {
              showNotice(
                'Firebase 데이터 이관 완료',
                `기존 브라우저에 임시 저장되어 있던 ${migratedCount}건의 데이터를 Firebase Firestore로 안전하게 옮겼습니다.`,
                'success'
              );
            }
          } catch (migErr) {
            console.error('Migration/flush warning:', migErr);
          }
        }

        if (unsubSavedSearches) unsubSavedSearches();
        unsubSavedSearches = subscribeSavedSearches(
          currentUser.uid,
          (searches) => {
            setDbSyncError('');
            setSavedSearchesList(searches);
          },
          handleSyncError
        );

        if (unsubSearchHistory) unsubSearchHistory();
        unsubSearchHistory = subscribeSearchHistory(
          currentUser.uid,
          (items) => {
            setDbSyncError('');
            setSearchHistory(items);
          },
          handleSyncError
        );

        if (unsubRankSnapshots) unsubRankSnapshots();
        unsubRankSnapshots = subscribeRankSnapshots(
          currentUser.uid,
          (snapshots) => {
            setDbSyncError('');
            setRankSnapshots(snapshots);
          },
          handleSyncError
        );

        if (unsubNaverApi) unsubNaverApi();
        unsubNaverApi = subscribeNaverApiSettings(
          currentUser.uid,
          (creds) => {
            setDbSyncError('');
            setNaverAdCredentials(creds || { customerId: '', accessLicense: '', secretKey: '' });
          },
          handleSyncError
        );

        if (unsubRelevanceCustomers) unsubRelevanceCustomers();
        unsubRelevanceCustomers = subscribeRelevanceCustomers(
          currentUser.uid,
          (customers) => {
            setDbSyncError('');
            setRelevanceCustomers(customers);
            setHasLoadedRelevanceCustomers(true);
          },
          handleSyncError
        );

        if (unsubCompetitivenessConfig) unsubCompetitivenessConfig();
        unsubCompetitivenessConfig = subscribeCompetitivenessConfig(
          currentUser.uid,
          (cfg) => {
            if (cfg) {
              hasRemoteWcConfigRef.current = true;
              dirtyWcConfigRef.current = false;
              dirtyStoreKeywordSyncRef.current = false;
              const currentStoreList = parseStoreKeywords(storeKeywordRef.current);
              if (cfg.storeKeywords.length === 0 && currentStoreList.length > 0 && hasRemoteStoreKeywordRef.current) {
                const hydratedCfg = { ...cfg, storeKeywords: currentStoreList };
                setCompetitivenessConfig(hydratedCfg);
                saveCompetitivenessConfigToDb(currentUser.uid, hydratedCfg).catch(handleSyncError);
              } else {
                setCompetitivenessConfig(cfg);
                if (cfg.storeKeywords.length > 0 && currentStoreList.length === 0) {
                  const syncedStr = formatStoreKeywords(cfg.storeKeywords);
                  setStoreKeyword(syncedStr);
                  saveUserSettingsToDb(currentUser.uid, { storeKeyword: syncedStr }).catch(handleSyncError);
                }
              }
            } else {
              hasRemoteWcConfigRef.current = false;
              const currentStoreList = parseStoreKeywords(storeKeywordRef.current);
              if (currentStoreList.length > 0 && !dirtyWcConfigRef.current) {
                setCompetitivenessConfig((prev) =>
                  areStringArraysEqual(prev.storeKeywords, currentStoreList)
                    ? prev
                    : { ...prev, storeKeywords: currentStoreList }
                );
              }
            }
          },
          handleSyncError
        );

        if (unsubCompetitivenessSnapshots) unsubCompetitivenessSnapshots();
        unsubCompetitivenessSnapshots = subscribeCompetitivenessSnapshots(
          currentUser.uid,
          (snaps) => {
            setCompetitivenessSnapshots(snaps);
          },
          handleSyncError
        );

        if (unsubPlaceScoreConfig) unsubPlaceScoreConfig();
        unsubPlaceScoreConfig = subscribePlaceScoreConfig(
          currentUser.uid,
          (cfg) => {
            const settingsEntries = parsePlaceEntriesFromSettings(
              storeKeywordRef.current,
              storePlaceUrlsRef.current
            );
            if (cfg) {
              hasRemotePlaceConfigRef.current = true;
              dirtyPlaceConfigRef.current = false;
              dirtyPlaceStoreSyncRef.current = false;
              if (
                cfg.storePlaces.length === 0 &&
                settingsEntries.length > 0 &&
                (hasRemoteStoreKeywordRef.current || hasRemotePlaceUrlsRef.current)
              ) {
                const hydratedCfg = { ...cfg, storePlaces: settingsEntries };
                setPlaceScoreConfig(hydratedCfg);
                savePlaceScoreConfigToDb(currentUser.uid, hydratedCfg).catch(handleSyncError);
              } else {
                setPlaceScoreConfig(cfg);
                if (cfg.storePlaces.length > 0 && settingsEntries.length === 0) {
                  const synced = placeEntriesToStoreSettings(cfg.storePlaces);
                  if (synced.storeKeyword) setStoreKeyword(synced.storeKeyword);
                  if (Object.keys(synced.storePlaceUrls).length > 0) setStorePlaceUrls(synced.storePlaceUrls);
                  saveUserSettingsToDb(currentUser.uid, synced).catch(handleSyncError);
                }
              }
            } else {
              hasRemotePlaceConfigRef.current = false;
              if (settingsEntries.length > 0 && !dirtyPlaceConfigRef.current) {
                setPlaceScoreConfig((prev) =>
                  arePlaceEntriesEqual(prev.storePlaces, settingsEntries)
                    ? prev
                    : { ...prev, storePlaces: settingsEntries }
                );
              }
            }
          },
          handleSyncError
        );

        if (unsubPlaceScoreSnapshots) unsubPlaceScoreSnapshots();
        unsubPlaceScoreSnapshots = subscribePlaceScoreSnapshots(
          currentUser.uid,
          (snaps) => {
            setPlaceScoreSnapshots(snaps);
          },
          handleSyncError
        );

        if (unsubUserSettings) unsubUserSettings();
        unsubUserSettings = subscribeUserSettings(
          currentUser.uid,
          (settings) => {
            if (!settings) return;
            const nextStoreKw =
              typeof settings.storeKeyword === 'string' ? settings.storeKeyword : storeKeywordRef.current;
            const nextUrls =
              settings.storePlaceUrls && typeof settings.storePlaceUrls === 'object'
                ? settings.storePlaceUrls
                : storePlaceUrlsRef.current;

            if (typeof settings.storeKeyword === 'string') {
              hasRemoteStoreKeywordRef.current = true;
              setStoreKeyword(settings.storeKeyword);
              const parsed = parseStoreKeywords(settings.storeKeyword);
              if (!dirtyWcConfigRef.current) {
                const currentWcList = competitivenessConfigRef.current.storeKeywords || [];
                if (!hasRemoteWcConfigRef.current || (currentWcList.length === 0 && parsed.length > 0)) {
                  setCompetitivenessConfig((prev) =>
                    areStringArraysEqual(prev.storeKeywords, parsed) ? prev : { ...prev, storeKeywords: parsed }
                  );
                }
              }
            }
            if (settings.storePlaceUrls && typeof settings.storePlaceUrls === 'object') {
              hasRemotePlaceUrlsRef.current = true;
              setStorePlaceUrls(settings.storePlaceUrls);
            }
            if (
              (typeof settings.storeKeyword === 'string' ||
                (settings.storePlaceUrls && typeof settings.storePlaceUrls === 'object')) &&
              !dirtyPlaceConfigRef.current
            ) {
              const parsedEntries = parsePlaceEntriesFromSettings(nextStoreKw, nextUrls);
              const currentPlaceEntries = placeScoreConfigRef.current.storePlaces || [];
              if (
                !hasRemotePlaceConfigRef.current ||
                (currentPlaceEntries.length === 0 && parsedEntries.length > 0)
              ) {
                setPlaceScoreConfig((prev) =>
                  arePlaceEntriesEqual(prev.storePlaces, parsedEntries)
                    ? prev
                    : { ...prev, storePlaces: parsedEntries }
                );
              }
            }
            if (Array.isArray(settings.trackedKeywords)) {
              setTrackedKeywords(settings.trackedKeywords);
            }
            if (Array.isArray(settings.emailTemplates) && settings.emailTemplates.length > 0) {
              setEmailTemplates(settings.emailTemplates);
              if (!showEmailSettingsRef.current) {
                const idx =
                  typeof settings.activeTemplateIdx === 'number' && settings.emailTemplates[settings.activeTemplateIdx]
                    ? settings.activeTemplateIdx
                    : 0;
                setActiveTemplateIdx(idx);
                setTemplateNameInput(settings.emailTemplates[idx]?.name || '');
                setEmailSubject(settings.emailSubject ?? settings.emailTemplates[idx]?.subject ?? '');
                setEmailContent(settings.emailContent ?? settings.emailTemplates[idx]?.content ?? '');
              }
            } else if (!showEmailSettingsRef.current) {
              if (settings.emailSubject) setEmailSubject(settings.emailSubject);
              if (settings.emailContent) setEmailContent(settings.emailContent);
            }
            if (settings.senderEmail && !showEmailSettingsRef.current) {
              setSenderEmail(settings.senderEmail);
            }
          },
          handleSyncError
        );

        if (unsubContactHistory) unsubContactHistory();
        unsubContactHistory = subscribeContactHistory(
          currentUser.uid,
          (records) => {
            setContactHistoryRecords(records);
            const idSet = new Set<string>();
            const tIdSet = new Set<string>();
            records.forEach((rec) => {
              if (rec.blogId) idSet.add(rec.blogId);
              if (rec.targetEmail) idSet.add(rec.targetEmail);
              if (rec.threadId) tIdSet.add(rec.threadId);
            });
            setContactHistorySet(idSet);
            setContactHistoryThreadIds(tIdSet);
          },
          handleSyncError
        );

        if (unsubGmailOutreachCache) unsubGmailOutreachCache();
        unsubGmailOutreachCache = subscribeGmailOutreachCache(
          currentUser.uid,
          (cachedStats) => {
            setCachedGmailOutreachStats(cachedStats);
          },
          (err) => {
            console.warn('Gmail outreach cache subscribe notice:', err);
          }
        );
      },
      () => {
        setAuthReady(true);
        setUser(null);
        setToken(null);
        setIsAutoConnectingGmail(false);
        silentAutoAttemptedUidRef.current = '';
        lastSilentAttemptMsRef.current = 0;
        setCachedGmailOutreachStats(null);
        setDbSyncError('');
        migratedLocalOnceRef.current = false;
        dirtyWcConfigRef.current = false;
        dirtyStoreKeywordSyncRef.current = false;
        hasRemoteWcConfigRef.current = false;
        hasRemoteStoreKeywordRef.current = false;
        dirtyPlaceConfigRef.current = false;
        dirtyPlaceStoreSyncRef.current = false;
        hasRemotePlaceConfigRef.current = false;
        hasRemotePlaceUrlsRef.current = false;
        setContactHistorySet(new Set());
        setContactHistoryThreadIds(new Set());
        setContactHistoryRecords([]);
        setSavedSearchesList([]);
        setSearchHistory([]);
        setRankSnapshots([]);
        setRelevanceCustomers([]);
        setCompetitivenessSnapshots([]);
        setCompetitivenessConfig(createDefaultCompetitivenessConfig(''));
        setPlaceScoreSnapshots([]);
        setPlaceScoreConfig(createDefaultPlaceScoreConfig('', {}));
        setNaverAdCredentials({ customerId: '', accessLicense: '', secretKey: '' });
        setTrackedKeywords([]);
        setStoreKeyword('');
        setStorePlaceUrls({});
        setEmailTemplates(DEFAULT_TEMPLATES);
        setActiveTemplateIdx(0);
        setTemplateNameInput(DEFAULT_TEMPLATES[0]?.name || '');
        setEmailSubject(DEFAULT_TEMPLATES[0]?.subject || '');
        setEmailContent(DEFAULT_TEMPLATES[0]?.content || '');

        if (unsubSavedSearches) {
          unsubSavedSearches();
          unsubSavedSearches = null;
        }
        if (unsubSearchHistory) {
          unsubSearchHistory();
          unsubSearchHistory = null;
        }
        if (unsubRankSnapshots) {
          unsubRankSnapshots();
          unsubRankSnapshots = null;
        }
        if (unsubNaverApi) {
          unsubNaverApi();
          unsubNaverApi = null;
        }
        if (unsubRelevanceCustomers) {
          unsubRelevanceCustomers();
          unsubRelevanceCustomers = null;
        }
        if (unsubContactHistory) {
          unsubContactHistory();
          unsubContactHistory = null;
        }
        if (unsubCompetitivenessConfig) {
          unsubCompetitivenessConfig();
          unsubCompetitivenessConfig = null;
        }
        if (unsubCompetitivenessSnapshots) {
          unsubCompetitivenessSnapshots();
          unsubCompetitivenessSnapshots = null;
        }
        if (unsubPlaceScoreConfig) {
          unsubPlaceScoreConfig();
          unsubPlaceScoreConfig = null;
        }
        if (unsubPlaceScoreSnapshots) {
          unsubPlaceScoreSnapshots();
          unsubPlaceScoreSnapshots = null;
        }
        if (unsubUserSettings) {
          unsubUserSettings();
          unsubUserSettings = null;
        }
        if (unsubGmailOutreachCache) {
          unsubGmailOutreachCache();
          unsubGmailOutreachCache = null;
        }
      }
    );

    return () => {
      unsubscribe();
      if (unsubSavedSearches) unsubSavedSearches();
      if (unsubSearchHistory) unsubSearchHistory();
      if (unsubRankSnapshots) unsubRankSnapshots();
      if (unsubNaverApi) unsubNaverApi();
      if (unsubRelevanceCustomers) unsubRelevanceCustomers();
      if (unsubContactHistory) unsubContactHistory();
      if (unsubCompetitivenessConfig) unsubCompetitivenessConfig();
      if (unsubCompetitivenessSnapshots) unsubCompetitivenessSnapshots();
      if (unsubPlaceScoreConfig) unsubPlaceScoreConfig();
      if (unsubPlaceScoreSnapshots) unsubPlaceScoreSnapshots();
      if (unsubUserSettings) unsubUserSettings();
      if (unsubGmailOutreachCache) unsubGmailOutreachCache();
    };
  }, []);

  // Auto-sync Web Competitiveness config & synced storeKeyword edits to Firebase Firestore when signed in
  useEffect(() => {
    const activeUid = auth.currentUser?.uid || user?.uid;
    if (!activeUid || !dirtyWcConfigRef.current) return;

    const timer = window.setTimeout(async () => {
      const shouldSyncStoreKeyword = dirtyStoreKeywordSyncRef.current;
      dirtyWcConfigRef.current = false;
      dirtyStoreKeywordSyncRef.current = false;
      setIsAutoSyncingWcConfig(true);
      try {
        const tasks: Promise<unknown>[] = [
          saveCompetitivenessConfigToDb(activeUid, {
            ...competitivenessConfig,
            updatedAt: new Date().toISOString()
          })
        ];
        if (shouldSyncStoreKeyword) {
          tasks.push(
            saveUserSettingsToDb(activeUid, {
              storeKeyword: formatStoreKeywords(competitivenessConfig.storeKeywords)
            })
          );
        }
        await Promise.all(tasks);
      } catch (err: any) {
        console.error('Auto-sync competitiveness config failed:', err);
        setDbSyncError(err?.message || '블로그 지수 설정 자동 저장 실패');
      } finally {
        setIsAutoSyncingWcConfig(false);
      }
    }, 650);

    return () => window.clearTimeout(timer);
  }, [competitivenessConfig, user]);

  // Auto-sync Place Score config & store place settings to Firebase Firestore when signed in
  useEffect(() => {
    const activeUid = auth.currentUser?.uid || user?.uid;
    if (!activeUid || !dirtyPlaceConfigRef.current) return;

    const timer = window.setTimeout(async () => {
      const shouldSyncStoreSettings = dirtyPlaceStoreSyncRef.current;
      dirtyPlaceConfigRef.current = false;
      dirtyPlaceStoreSyncRef.current = false;
      setIsAutoSyncingPlaceConfig(true);
      try {
        const tasks: Promise<unknown>[] = [
          savePlaceScoreConfigToDb(activeUid, {
            ...placeScoreConfig,
            updatedAt: new Date().toISOString()
          })
        ];
        if (shouldSyncStoreSettings) {
          const synced = placeEntriesToStoreSettings(placeScoreConfig.storePlaces);
          tasks.push(saveUserSettingsToDb(activeUid, synced));
        }
        await Promise.all(tasks);
      } catch (err: any) {
        console.error('Auto-sync place score config failed:', err);
        setDbSyncError(err?.message || '플레이스 점수 설정 자동 저장 실패');
      } finally {
        setIsAutoSyncingPlaceConfig(false);
      }
    }, 650);

    return () => window.clearTimeout(timer);
  }, [placeScoreConfig, user]);

  useEffect(() => {
    const cid = naverAdCredentials.customerId.trim();
    const lic = naverAdCredentials.accessLicense.trim();
    const sec = naverAdCredentials.secretKey.trim();

    if (!cid || !lic || !sec) {
      setNaverApiTestStatus('idle');
      return;
    }
    if (!/^\d+$/.test(cid)) {
      setNaverApiTestStatus('error');
      return;
    }

    let cancelled = false;
    axios
      .post('/api/naver-ad-test', {
        credentials: { customerId: cid, accessLicense: lic, secretKey: sec }
      })
      .then((res) => {
        if (!cancelled) {
          setNaverApiTestStatus(res.data?.ok ? 'verified' : 'error');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNaverApiTestStatus('error');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [naverAdCredentials.customerId, naverAdCredentials.accessLicense, naverAdCredentials.secretKey]);

  const ensureFirebaseUser = async (): Promise<User | null> => {
    const existing = auth.currentUser || user;
    if (existing) return existing;

    const loginRes = await handleLogin();
    return loginRes?.user || auth.currentUser || null;
  };

  const handleSaveNaverCredentials = async (next: NaverAdCredentials) => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) {
      throw new Error('Firebase 로그인이 필요합니다.');
    }
    setIsSavingNaverApi(true);
    try {
      await saveNaverApiSettingsToDb(activeUser.uid, next);
      setNaverAdCredentials(next);
    } finally {
      setIsSavingNaverApi(false);
    }
  };

  const handleDeleteNaverCredentials = async () => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) return;
    setIsSavingNaverApi(true);
    try {
      const empty: NaverAdCredentials = { customerId: '', accessLicense: '', secretKey: '' };
      await deleteNaverApiSettingsFromDb(activeUser.uid);
      setNaverAdCredentials(empty);
      setNaverApiTestStatus('idle');
    } finally {
      setIsSavingNaverApi(false);
    }
  };

  const handleSaveRankSnapshot = async (snapshot: RankSnapshot) => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) return;

    const savedDocId = await saveRankSnapshotToDb(activeUser.uid, snapshot);
    const nextSnapshot: RankSnapshot = {
      ...snapshot,
      id: savedDocId
    };
    setRankSnapshots((prev) => {
      const exists = prev.some((s) => s.id === nextSnapshot.id);
      return exists ? prev : [nextSnapshot, ...prev].slice(0, 120);
    });
  };

  const handleDeleteRankSnapshot = async (id: string) => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) return;
    await deleteRankSnapshotFromDb(id);
    setRankSnapshots((prev) => prev.filter((item) => item.id !== id));
  };

  const handleAddTrackedKeyword = async (kw: string) => {
    const clean = kw.trim();
    if (!clean || trackedKeywords.includes(clean)) return;
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) return;

    const prev = trackedKeywords;
    const next = [clean, ...trackedKeywords];
    setTrackedKeywords(next);
    try {
      await saveUserSettingsToDb(activeUser.uid, { trackedKeywords: next });
    } catch (err: any) {
      setTrackedKeywords(prev);
      showNotice('저장 실패', `고정 키워드 Firebase 저장 실패: ${err?.message || String(err)}`, 'error');
    }
  };

  const handleRemoveTrackedKeyword = (kw: string) => {
    requestConfirm({
      title: '고정 키워드 삭제 확인',
      message: `'${kw}' 키워드를 고정 키워드 목록에서 정말로 삭제하시겠습니까?`,
      confirmText: '삭제하기',
      onConfirm: async () => {
        const activeUser = await ensureFirebaseUser();
        if (!activeUser) return;

        const prev = trackedKeywords;
        const next = trackedKeywords.filter((item) => item !== kw);
        setTrackedKeywords(next);
        try {
          await saveUserSettingsToDb(activeUser.uid, { trackedKeywords: next });
          showNotice('삭제 완료', `'${kw}' 키워드가 고정 목록에서 삭제되었습니다.`, 'info');
        } catch (err: any) {
          setTrackedKeywords(prev);
          showNotice('삭제 실패', `고정 키워드 삭제 실패: ${err?.message || String(err)}`, 'error');
        }
      }
    });
  };

  const handleLogin = async () => {
    setIsLoggingIn(true);
    try {
      const result = await googleSignIn(user?.email || auth.currentUser?.email || null);
      if (result) {
        setUser(result.user);
        setToken(result.accessToken);
        setSenderEmail(result.user.email || 'cellclinic1580@gmail.com');
        const [history, threadIds] = await Promise.all([
          getUserContactHistory(result.user.uid),
          getUserContactHistoryThreadIds(result.user.uid)
        ]);
        setContactHistorySet(history);
        setContactHistoryThreadIds(threadIds);
        setGmailSyncNonce((n) => n + 1);
      }
      return result;
    } catch (err: any) {
      console.error('Login failed:', err);
      const formatted = formatAuthError(err);
      showNotice(formatted.title, formatted.message, formatted.isCancelled ? 'info' : 'error');
      return null;
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleFirebaseOnlyLogin = async () => {
    return await handleLogin();
  };

  const handleGmailTokenExpired = async (): Promise<string | null> => {
    clearAccessToken();
    const activeUser = user || auth.currentUser;
    if (activeUser?.email) {
      setIsAutoConnectingGmail(true);
      try {
        const refreshed = await silentGmailTokenRefresh(activeUser.email, activeUser.uid);
        if (refreshed) {
          setToken(refreshed);
          setGmailSyncNonce((n) => n + 1);
          return refreshed;
        }
      } finally {
        setIsAutoConnectingGmail(false);
      }
    }
    setToken(null);
    return null;
  };

  // Keep Gmail access token alive proactively across tabs, window focus, and 1-hour expiry
  useEffect(() => {
    if (!user?.uid || !user?.email) return;

    const unsubCrossTab = subscribeCrossTabTokenUpdates((payload) => {
      if (payload.uid === user.uid && payload.accessToken) {
        setToken(payload.accessToken);
        setGmailSyncNonce((n) => n + 1);
      }
    });

    const refreshIfNeeded = async (forceTabCheckOnly = false) => {
      if (token && getTokenRemainingMs() > 15 * 60 * 1000) return;

      const tabToken = await requestTokenFromOpenTabs(user.uid);
      if (tabToken && auth.currentUser?.uid === user.uid) {
        setToken(tabToken);
        setGmailSyncNonce((n) => n + 1);
        return;
      }

      if (forceTabCheckOnly) return;

      // Throttle silent GIS retries when token is missing to at most once every 20 seconds
      const now = Date.now();
      if (!token && now - lastSilentAttemptMsRef.current < 20 * 1000) return;
      lastSilentAttemptMsRef.current = now;

      const refreshed = await silentGmailTokenRefresh(user.email, user.uid);
      if (refreshed && auth.currentUser?.uid === user.uid) {
        setToken(refreshed);
        setGmailSyncNonce((n) => n + 1);
      }
    };

    const delayMs = token
      ? Math.max(60 * 1000, getTokenRemainingMs() - 10 * 60 * 1000 || 45 * 60 * 1000)
      : 0;
    const timerId = token
      ? window.setTimeout(() => {
          refreshIfNeeded(false);
        }, delayMs)
      : null;

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshIfNeeded(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);

    return () => {
      unsubCrossTab();
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, [user?.uid, user?.email, token]);

  const ensureAuth = async (): Promise<{ user: User; accessToken: string } | null> => {
    let currentToken = token;
    let currentUser = user;

    if (!currentToken || !currentUser) {
      const savedToken = await getAccessToken();
      if (savedToken && auth.currentUser) {
        currentToken = savedToken;
        currentUser = auth.currentUser;
        setToken(currentToken);
        setUser(currentUser);
        setSenderEmail(currentUser.email || 'cellclinic1580@gmail.com');
        return { user: currentUser, accessToken: currentToken };
      }

      const activeUser = currentUser || auth.currentUser;
      if (activeUser?.email) {
        setIsAutoConnectingGmail(true);
        try {
          const silentToken = await silentGmailTokenRefresh(activeUser.email, activeUser.uid);
          if (silentToken) {
            setUser(activeUser);
            setToken(silentToken);
            setSenderEmail(activeUser.email || 'cellclinic1580@gmail.com');
            setGmailSyncNonce((n) => n + 1);
            return { user: activeUser, accessToken: silentToken };
          }
        } finally {
          setIsAutoConnectingGmail(false);
        }
      }

      setIsLoggingIn(true);
      try {
        const res = await googleSignIn(activeUser?.email || null);
        if (res) {
          setUser(res.user);
          setToken(res.accessToken);
          setSenderEmail(res.user.email || 'cellclinic1580@gmail.com');
          setGmailSyncNonce((n) => n + 1);
          return res;
        }
      } catch (err: any) {
        console.error('Auto login failed:', err);
        const formatted = formatAuthError(err);
        showNotice('Gmail 연동 필요', formatted.message, 'info');
        return null;
      } finally {
        setIsLoggingIn(false);
      }
    }

    return { user: currentUser!, accessToken: currentToken! };
  };

  const handleLogout = async () => {
    silentAutoAttemptedUidRef.current = '';
    setIsAutoConnectingGmail(false);
    await logout();
    setUser(null);
    setToken(null);
  };

  const handleOpenIndividualModal = (blogger: BlogResult, keywordOverride?: string) => {
    const activeKw = keywordOverride || blogger.search_keyword || keyword;
    setSelectedBlogger(blogger);
    const myEmailLower = (user?.email || senderEmail || '').trim().toLowerCase();
    let targetEmail = blogger.contact && blogger.contact !== '정보 없음' ? blogger.contact.trim() : `${blogger.username}@naver.com`;
    // If the blogger contact was accidentally saved as the user's own email, default to blogger's Naver email
    if (myEmailLower && targetEmail.toLowerCase() === myEmailLower) {
      targetEmail = `${blogger.username}@naver.com`;
    }
    setIndividualRecipient(targetEmail);
    // Initialize 1:1 template index to current common default template (activeTemplateIdx)
    setIndividualTemplateIdx(activeTemplateIdx);
    const currentBaseTpl = emailTemplates[activeTemplateIdx] || emailTemplates[0];
    const baseSubj = currentBaseTpl?.subject || emailSubject;
    const baseCont = currentBaseTpl?.content || emailContent;
    setIndividualSubject(replaceTemplateVars(baseSubj, blogger, activeKw));
    setIndividualContent(replaceTemplateVars(baseCont, blogger, activeKw));
  };

  const handleSendIndividualEmail = async () => {
    if (!individualRecipient) {
      showNotice('입력 오류', '수신자 이메일 주소를 입력해주세요.', 'error');
      return;
    }

    const authRes = await ensureAuth();
    if (!authRes) return;

    const myEmailLower = (authRes.user?.email || senderEmail || '').trim().toLowerCase();
    const cleanRecipients = individualRecipient
      .split(/[,;\s]+/)
      .map((r) => r.replace(/^<|>$/g, '').trim())
      .filter((r) => {
        const lower = r.toLowerCase();
        return lower && (!myEmailLower || lower !== myEmailLower);
      })
      .join(', ');

    if (!cleanRecipients) {
      showNotice(
        '수신자 오류',
        '수신자 주소에 발신자 본인 이메일이 입력되었습니다. 섭외 대상 블로거의 이메일 주소를 입력해주세요.',
        'error'
      );
      return;
    }

    setIsSendingIndividual(true);
    let activeToken = authRes.accessToken;
    let activeUser = authRes.user;

    let sendResult: any = null;
    try {
      try {
        sendResult = await sendEmail(activeToken, cleanRecipients, individualSubject, individualContent, activeUser.email || senderEmail);
      } catch (err: any) {
        if (err.message && (err.message.includes('401') || err.message.includes('403') || err.message.includes('인증'))) {
          const fresh = await handleGmailTokenExpired();
          if (fresh) {
            activeToken = fresh;
            sendResult = await sendEmail(activeToken, cleanRecipients, individualSubject, individualContent, activeUser.email || senderEmail);
          } else {
            const reAuth = await googleSignIn(activeUser.email || null);
            if (reAuth) {
              setUser(reAuth.user);
              setToken(reAuth.accessToken);
              activeToken = reAuth.accessToken;
              activeUser = reAuth.user;
              sendResult = await sendEmail(activeToken, cleanRecipients, individualSubject, individualContent, activeUser.email || senderEmail);
            } else {
              throw err;
            }
          }
        } else {
          throw err;
        }
      }

      const sentTime = formatDateTime(new Date());

      setResults((prev) =>
        prev.map((item) =>
          selectedBlogger && (item.username === selectedBlogger.username || item.url === selectedBlogger.url)
            ? {
                ...item,
                sent_email: individualRecipient,
                is_sent: true,
                sent_date: sentTime,
                contact_status: '기록있음'
              }
            : item
        )
      );

      if (selectedBlogger) {
        const sentThreadId = typeof sendResult?.threadId === 'string' ? sendResult.threadId : undefined;
        await saveContactHistory(activeUser.uid, individualRecipient, selectedBlogger.username, sentThreadId);
        setContactHistorySet((prev) => new Set(prev).add(selectedBlogger.username).add(individualRecipient));
        if (sentThreadId) {
          setContactHistoryThreadIds((prev) => new Set(prev).add(sentThreadId));
        }
        setGmailSyncNonce((n) => n + 1);
        await syncEmailSentToRelevanceCustomer(selectedBlogger.username, individualRecipient, sentTime, activeUser.uid);
      }

      showNotice(
        '발송 완료',
        `[${selectedBlogger?.author || selectedBlogger?.blog_name}] 님에게 1:1 맞춤 초대장 메일이 발송되었습니다!\n\n수신자: ${individualRecipient}`,
        'success'
      );
      setSelectedBlogger(null);
    } catch (err: any) {
      console.error('Individual email failed:', err);
      showNotice('발송 실패', `메일 발송에 실패했습니다: ${err.message}`, 'error');
    } finally {
      setIsSendingIndividual(false);
    }
  };

  const handleBatchSendEmail = (historyItem?: SearchHistoryItem) => {
    const isHistory = Boolean(
      historyItem &&
      typeof historyItem === 'object' &&
      'results' in historyItem &&
      Array.isArray((historyItem as any).results)
    );
    const targetHistory = isHistory ? (historyItem as SearchHistoryItem) : null;
    const targetResults = targetHistory ? (targetHistory.results || []) : results;
    const targetKw = targetHistory ? targetHistory.keyword : keyword;

    if (targetResults.length === 0) {
      showNotice('발송 실패', '발송할 분석 결과 리스트가 없습니다. 먼저 검색을 진행해 주세요.', 'error');
      return;
    }

    setBatchSendConfirmModal({
      show: true,
      historyItem: targetHistory || undefined,
      targetCount: targetResults.length,
      keyword: targetKw
    });
  };

  const executeBatchSendEmail = async (historyItem?: SearchHistoryItem, intervalSec: number = 3) => {
    setBatchSendConfirmModal(null);
    cancelBatchSendRef.current = false;

    const isHistory = Boolean(
      historyItem &&
      typeof historyItem === 'object' &&
      'results' in historyItem &&
      Array.isArray((historyItem as any).results)
    );
    const targetHistory = isHistory ? (historyItem as SearchHistoryItem) : null;
    const targetResults = targetHistory ? (targetHistory.results || []) : results;
    const targetKw = targetHistory ? targetHistory.keyword : keyword;

    if (targetResults.length === 0) {
      showNotice('발송 실패', '발송할 분석 결과 리스트가 없습니다.', 'error');
      return;
    }

    const authRes = await ensureAuth();
    if (!authRes) return;

    setIsSendingBatch(true);
    setBatchProgress({ current: 0, total: targetResults.length });
    setToastInfo({
      show: true,
      status: 'sending',
      current: 0,
      total: targetResults.length,
      successCount: 0,
      failCount: 0,
      currentTarget: '발송 준비 중...',
      lastError: '',
      waitingCountdown: 0
    });

    let successCount = 0;
    let failCount = 0;
    let lastErrorMsg = '';

    const updatedResults = [...targetResults];
    let activeToken = authRes.accessToken;
    let activeUser = authRes.user;

    for (let i = 0; i < updatedResults.length; i++) {
      if (cancelBatchSendRef.current) {
        lastErrorMsg = '사용자에 의해 발송이 중단되었습니다.';
        break;
      }

      // Interval countdown between emails (except before the first email)
      if (i > 0 && intervalSec > 0) {
        for (let s = intervalSec; s > 0; s--) {
          if (cancelBatchSendRef.current) break;
          setToastInfo((prev) => ({
            ...prev,
            waitingCountdown: s,
            currentTarget: `구글 스팸 차단 방지 텀 대기 중 (${s}초 남음)... 다음: ${
              updatedResults[i].author || updatedResults[i].blog_name || updatedResults[i].username
            }`
          }));
          await new Promise((r) => setTimeout(r, 1000));
        }
        if (cancelBatchSendRef.current) {
          lastErrorMsg = '사용자에 의해 발송이 중단되었습니다.';
          break;
        }
      }

      const item = updatedResults[i];
      const myEmailLower = (activeUser?.email || senderEmail || '').trim().toLowerCase();
      let targetEmail =
        item.contact && item.contact !== '정보 없음' ? item.contact.trim() : `${item.username}@naver.com`;
      if (myEmailLower && targetEmail.toLowerCase() === myEmailLower) {
        targetEmail = `${item.username}@naver.com`;
      }

      const subject = replaceTemplateVars(emailSubject, item, targetKw);
      const content = replaceTemplateVars(emailContent, item, targetKw);

      setToastInfo({
        show: true,
        status: 'sending',
        current: i + 1,
        total: targetResults.length,
        successCount,
        failCount,
        currentTarget: `${item.author || item.blog_name || item.username} (${targetEmail})`,
        lastError: lastErrorMsg,
        waitingCountdown: 0
      });

      try {
        let sendResult: any = null;
        try {
          sendResult = await sendEmail(activeToken, targetEmail, subject, content, activeUser.email || senderEmail);
        } catch (sendErr: any) {
          if (sendErr.message && (sendErr.message.includes('401') || sendErr.message.includes('403') || sendErr.message.includes('인증'))) {
            const fresh = await handleGmailTokenExpired();
            if (fresh) {
              activeToken = fresh;
              sendResult = await sendEmail(activeToken, targetEmail, subject, content, activeUser.email || senderEmail);
            } else {
              const reAuth = await googleSignIn(activeUser.email || null);
              if (reAuth) {
                setUser(reAuth.user);
                setToken(reAuth.accessToken);
                activeToken = reAuth.accessToken;
                activeUser = reAuth.user;
                sendResult = await sendEmail(activeToken, targetEmail, subject, content, activeUser.email || senderEmail);
              } else {
                throw sendErr;
              }
            }
          } else {
            throw sendErr;
          }
        }

        const sentTime = formatDateTime(new Date());
        updatedResults[i] = {
          ...item,
          sent_email: targetEmail,
          is_sent: true,
          sent_date: sentTime,
          contact_status: '기록있음'
        };
        successCount++;

        const sentThreadId = typeof sendResult?.threadId === 'string' ? sendResult.threadId : undefined;
        await saveContactHistory(activeUser.uid, targetEmail, item.username, sentThreadId);
        setContactHistorySet((prev) => new Set(prev).add(item.username).add(targetEmail));
        if (sentThreadId) {
          setContactHistoryThreadIds((prev) => new Set(prev).add(sentThreadId));
        }
        await syncEmailSentToRelevanceCustomer(item.username, targetEmail, sentTime, activeUser.uid);
      } catch (err: any) {
        console.error(`Failed to send to ${targetEmail}:`, err);
        failCount++;
        lastErrorMsg = err.message || String(err);
      }

      setBatchProgress({ current: i + 1, total: targetResults.length });
      if (targetHistory) {
        setSearchHistory((prev) => {
          const next = prev.map((h) =>
            h.id === targetHistory.id ? { ...h, results: [...updatedResults] } : h
          );
          if (user?.uid) {
            saveSearchHistoryToDb(user.uid, next).catch((e) =>
              console.warn('Failed to update history batch email in db:', e)
            );
          }
          return next;
        });
      } else {
        setResults([...updatedResults]);
      }

      setToastInfo({
        show: true,
        status: 'sending',
        current: i + 1,
        total: targetResults.length,
        successCount,
        failCount,
        currentTarget: `${item.author || item.blog_name || item.username} (${targetEmail})`,
        lastError: lastErrorMsg,
        waitingCountdown: 0
      });
    }

    if (successCount > 0) {
      setGmailSyncNonce((n) => n + 1);
    }

    setIsSendingBatch(false);
    const finalStatus = cancelBatchSendRef.current
      ? (successCount > 0 ? 'completed' : 'failed')
      : (failCount > 0 && successCount === 0 ? 'failed' : 'completed');

    setToastInfo({
      show: true,
      status: finalStatus,
      current: targetResults.length,
      total: targetResults.length,
      successCount,
      failCount,
      currentTarget: '',
      lastError: lastErrorMsg,
      waitingCountdown: 0
    });
  };

  const handleTestEmail = async () => {
    if (!testEmail) {
      showNotice('입력 오류', '테스트 발송할 이메일 주소를 입력해주세요.', 'error');
      return;
    }

    const authRes = await ensureAuth();
    if (!authRes) return;

    const testSubject = replaceTemplateVars(
      emailSubject,
      { author: '행복블로거', blog_name: '맛있는일상', username: 'sample_id' },
      keyword || '강남맛집'
    );
    const testContent = replaceTemplateVars(
      emailContent,
      { author: '행복블로거', blog_name: '맛있는일상', username: 'sample_id' },
      keyword || '강남맛집'
    );

    setIsSendingTest(true);
    let activeToken = authRes.accessToken;
    let activeUser = authRes.user;

    try {
      try {
        await sendEmail(activeToken, testEmail, testSubject, testContent, activeUser.email || senderEmail);
      } catch (err: any) {
        if (err.message && (err.message.includes('401') || err.message.includes('403') || err.message.includes('인증'))) {
          const fresh = await handleGmailTokenExpired();
          if (fresh) {
            activeToken = fresh;
            await sendEmail(activeToken, testEmail, testSubject, testContent, activeUser.email || senderEmail);
          } else {
            const reAuth = await googleSignIn(activeUser.email || null);
            if (reAuth) {
              setUser(reAuth.user);
              setToken(reAuth.accessToken);
              activeToken = reAuth.accessToken;
              activeUser = reAuth.user;
              await sendEmail(activeToken, testEmail, testSubject, testContent, activeUser.email || senderEmail);
            } else {
              throw err;
            }
          }
        } else {
          throw err;
        }
      }
      showNotice(
        '테스트 발송 완료',
        `${testEmail}로 테스트 메일이 발송되었습니다!\n\n(치환 태그 {닉네임}, {블로그명}이 '행복블로거', '맛있는일상'으로 자동 적용되어 발송되었습니다)`,
        'success'
      );
    } catch (err: any) {
      console.error('Test email failed:', err);
      showNotice('발송 실패', `메일 발송에 실패했습니다: ${err.message}`, 'error');
    } finally {
      setIsSendingTest(false);
    }
  };

  const syncEmailSentToRelevanceCustomer = async (
    targetUsername: string,
    targetEmail: string,
    sentTime: string,
    uid?: string
  ) => {
    const cleanUser = (targetUsername || '').trim().toLowerCase();
    const cleanEmail = (targetEmail || '').trim().toLowerCase();
    if (!cleanUser && !cleanEmail) return;
    const existing = relevanceCustomersRef.current.find(
      (c) =>
        (cleanUser && c.username.trim().toLowerCase() === cleanUser) ||
        (cleanEmail &&
          ((c.email && c.email.trim().toLowerCase() === cleanEmail) ||
            (c.sent_email && c.sent_email.trim().toLowerCase() === cleanEmail)))
    );
    if (!existing) return;

    const updatedCustomer: Omit<RelevanceCustomer, 'id' | 'userId'> = {
      blog_name: existing.blog_name,
      author: existing.author,
      username: existing.username,
      email: existing.email,
      relevance_keyword: existing.relevance_keyword,
      search_keyword: existing.search_keyword || '',
      grade: existing.grade,
      total_score: existing.total_score || 0,
      category: existing.category,
      followers: existing.followers,
      total_posts: existing.total_posts,
      is_sent: true,
      sent_date: sentTime,
      sent_email: targetEmail,
      visit_date: existing.visit_date || '',
      visit_dates: existing.visit_dates || (existing.visit_date ? [existing.visit_date] : []),
      real_name: existing.real_name || '',
      age: existing.age || '',
      phone: existing.phone || '',
      memo: existing.memo || '',
      relevance_links: existing.relevance_links || [],
      source: existing.source || 'auto'
    };

    const activeUid = uid || auth.currentUser?.uid || user?.uid;
    if (activeUid && existing.id && !existing.id.startsWith('local_')) {
      await updateRelevanceCustomerInDb(existing.id, activeUid, updatedCustomer);
    } else {
      setRelevanceCustomers((prev) =>
        prev.map((c) => (c.id === existing.id ? { ...c, ...updatedCustomer } : c))
      );
    }
  };

  const autoRecordRelevanceCustomer = async (
    item: BlogResult,
    matchedKeywords: string[],
    fallbackStoreKeyword: string
  ) => {
    if (!item.relevance_links || item.relevance_links.length === 0) return;

    const existing = relevanceCustomersRef.current.find(
      (c) => item.username && c.username.toLowerCase() === item.username.toLowerCase()
    );

    const newKeywords = (matchedKeywords.length > 0 ? matchedKeywords : [fallbackStoreKeyword])
      .map((k) => k.trim())
      .filter(Boolean);
    const prevKeywords = existing?.relevance_keyword
      ? existing.relevance_keyword
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean)
      : [];
    const mergedKeywords = Array.from(new Set([...prevKeywords, ...newKeywords])).join(', ');

    const linkMap = new Map<string, { title: string; link: string; postDate?: string }>();
    const upsertMergedLink = (l?: { title?: string; link?: string; postDate?: string }) => {
      if (!l?.link) return;
      const prev = linkMap.get(l.link);
      const postDate = l.postDate || prev?.postDate;
      linkMap.set(l.link, {
        title: l.title || prev?.title || '',
        link: l.link,
        ...(postDate ? { postDate } : {})
      });
    };
    for (const l of existing?.relevance_links || []) {
      upsertMergedLink(l);
    }
    for (const l of item.relevance_links || []) {
      upsertMergedLink(l);
    }

    const resolvedEmail =
      item.contact && item.contact !== '정보 없음'
        ? item.contact
        : existing?.email || (item.username ? `${item.username}@naver.com` : '');

    const hasPriorContact =
      Boolean(existing?.is_sent) ||
      Boolean(item.is_sent) ||
      contactHistorySet.has(item.username) ||
      (resolvedEmail ? contactHistorySet.has(resolvedEmail) : false);

    const customerData: Omit<RelevanceCustomer, 'id' | 'userId'> = {
      blog_name: item.blog_name || existing?.blog_name || '',
      author: item.author || existing?.author || '',
      username: item.username || existing?.username || '',
      email: resolvedEmail,
      relevance_keyword: mergedKeywords || fallbackStoreKeyword,
      search_keyword: item.search_keyword || keyword.trim() || existing?.search_keyword || '',
      grade: item.grade || existing?.grade || 'B등급',
      total_score: typeof item.total_score === 'number' ? item.total_score : existing?.total_score || 0,
      category: item.category || existing?.category || '',
      followers: item.followers || existing?.followers || '0',
      total_posts: item.total_posts || existing?.total_posts || '0',
      is_sent: hasPriorContact,
      sent_date: item.sent_date || existing?.sent_date || '',
      sent_email: item.sent_email || existing?.sent_email || (hasPriorContact ? resolvedEmail : ''),
      visit_date: existing?.visit_date || '',
      visit_dates: existing?.visit_dates || (existing?.visit_date ? [existing.visit_date] : []),
      real_name: existing?.real_name || '',
      age: existing?.age || '',
      phone: existing?.phone || '',
      memo: existing?.memo || '',
      relevance_links: Array.from(linkMap.values())
        .sort((a, b) => (b.postDate || '').localeCompare(a.postDate || ''))
        .slice(0, 20),
      source: existing?.source || 'auto'
    };

    const activeUid = auth.currentUser?.uid || user?.uid;
    let savedId = existing?.id || `local_auto_${item.username || Date.now()}`;
    if (activeUid) {
      savedId = await upsertAutoRelevanceCustomerInDb(
        activeUid,
        customerData,
        existing?.id && !existing.id.startsWith('local_') ? existing.id : undefined
      );
    }

    const savedRecord: RelevanceCustomer = {
      ...customerData,
      id: savedId,
      userId: activeUid || undefined
    };

    setRelevanceCustomers((prev) => {
      const targetUserLower = (item.username || '').trim().toLowerCase();
      const filtered = prev.filter(
        (c) =>
          c.id !== savedId &&
          (!targetUserLower || (c.username || '').trim().toLowerCase() !== targetUserLower)
      );
      const next = [savedRecord, ...filtered];
      relevanceCustomersRef.current = next;
      return next;
    });
  };

  const handleCreateManualRelevanceCustomer = async (data: Omit<RelevanceCustomer, 'id' | 'userId'>) => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) {
      throw new Error('Firebase 로그인이 필요합니다.');
    }
    await createManualRelevanceCustomerInDb(activeUser.uid, data);
    showNotice('Firebase 등록 완료', '매장연관성 고객이 Firebase Firestore에 등록되었습니다.', 'success');
  };

  const handleUpdateRelevanceCustomer = async (id: string, data: Omit<RelevanceCustomer, 'id' | 'userId'>) => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) {
      throw new Error('Firebase 로그인이 필요합니다.');
    }
    await updateRelevanceCustomerInDb(id, activeUser.uid, data);
  };

  const handleApplyRelevanceSheetImport = async (options: {
    updates: Array<{ id: string; data: Omit<RelevanceCustomer, 'id' | 'userId'> }>;
    creates: Array<Omit<RelevanceCustomer, 'id' | 'userId'>>;
    onProgress?: (current: number, total: number) => void;
  }): Promise<{ updatedCount: number; createdCount: number }> => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) {
      throw new Error('Firebase 로그인이 필요합니다.');
    }
    const total = options.updates.length + options.creates.length;
    let done = 0;
    let updatedCount = 0;
    let createdCount = 0;

    for (const item of options.updates) {
      await updateRelevanceCustomerInDb(item.id, activeUser.uid, item.data);
      updatedCount++;
      done++;
      options.onProgress?.(done, total);
    }

    for (const item of options.creates) {
      await createManualRelevanceCustomerInDb(activeUser.uid, item);
      createdCount++;
      done++;
      options.onProgress?.(done, total);
    }

    setAttachedSheetBanner(null);
    return { updatedCount, createdCount };
  };

  useEffect(() => {
    if (!user?.uid || !hasLoadedRelevanceCustomers) return;
    if (attachedSheetAutoSyncedUidRef.current === user.uid) return;
    attachedSheetAutoSyncedUidRef.current = user.uid;

    const syncKey = `crm_attached_sync_${user.uid}_${ATTACHED_CRM_SYNC_VERSION}`;
    let alreadySynced = false;
    try {
      alreadySynced = Boolean(localStorage.getItem(syncKey));
    } catch {
      alreadySynced = false;
    }
    if (alreadySynced) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(ATTACHED_CRM_SHEET_URL);
        if (!res.ok || cancelled) return;
        const text = await res.text();
        if (cancelled) return;
        const records = parseCrmSheetMatrix(parseDelimitedMatrix(text));
        const plan = buildCrmImportPlan(records, relevanceCustomersRef.current, storeKeywordRef.current);

        if (plan.updates.length > 0) {
          setAttachedSheetBanner({
            isAutoSyncing: true,
            autoUpdatedCount: 0,
            pendingUpdateCount: plan.updates.length,
            pendingCreateCount: plan.newCandidates.length
          });
        }

        let updatedCount = 0;
        for (const item of plan.updates) {
          if (cancelled) return;
          if (!item.existing.id) continue;
          try {
            await updateRelevanceCustomerInDb(item.existing.id, user.uid, item.mergedData);
            updatedCount++;
          } catch (err) {
            console.error('Auto-sync customer update error:', err);
          }
        }

        try {
          localStorage.setItem(syncKey, new Date().toISOString());
        } catch {
          // ignore storage quota errors
        }

        if (cancelled) return;
        if (updatedCount > 0 || plan.newCandidates.length > 0) {
          setAttachedSheetBanner({
            isAutoSyncing: false,
            autoUpdatedCount: updatedCount,
            pendingUpdateCount: 0,
            pendingCreateCount: plan.newCandidates.length
          });
        } else {
          setAttachedSheetBanner(null);
        }
      } catch (err) {
        console.error('Attached CRM sheet auto-sync failed:', err);
        if (!cancelled) setAttachedSheetBanner(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.uid, hasLoadedRelevanceCustomers]);

  const handleDeleteRelevanceCustomer = async (id: string) => {
    const cust = relevanceCustomers.find((c) => c.id === id);
    const targetName = cust?.blog_name || cust?.author || cust?.username || '선택한 고객';
    requestConfirm({
      title: '고객 정보 삭제 확인',
      message: `'${targetName}' 고객 정보를 정말로 삭제하시겠습니까?\n삭제된 고객 정보는 복구할 수 없습니다.`,
      confirmText: '삭제하기',
      onConfirm: async () => {
        const activeUser = await ensureFirebaseUser();
        if (!activeUser) return;
        try {
          await deleteRelevanceCustomerFromDb(id);
          setRelevanceCustomers((prev) => prev.filter((c) => c.id !== id));
          showNotice('삭제 완료', `'${targetName}' 고객이 삭제되었습니다.`, 'info');
        } catch (err: any) {
          showNotice('삭제 실패', `고객 삭제 중 오류가 발생했습니다: ${err?.message || String(err)}`, 'error');
        }
      }
    });
  };

  const handleDeleteRelevanceCustomersBatch = async (ids: string[]) => {
    if (ids.length === 0) return;
    requestConfirm({
      title: '고객 일괄 삭제 확인',
      message: `선택한 ${ids.length}명의 고객 정보를 정말로 삭제하시겠습니까?\n삭제된 데이터는 복구할 수 없습니다.`,
      confirmText: '일괄 삭제',
      onConfirm: async () => {
        const activeUser = await ensureFirebaseUser();
        if (!activeUser) return;
        try {
          const remoteIds = ids.filter((id) => !id.startsWith('local_'));
          if (remoteIds.length > 0) {
            await deleteRelevanceCustomersBatchFromDb(remoteIds);
          }
          setRelevanceCustomers((prev) => {
            const idSet = new Set(ids);
            return prev.filter((c) => !c.id || !idSet.has(c.id));
          });
          showNotice('삭제 완료', `${ids.length}명의 매장연관성 고객이 Firebase에서 삭제되었습니다.`, 'info');
        } catch (err: any) {
          showNotice('삭제 실패', `일괄 삭제 중 오류가 발생했습니다: ${err?.message || String(err)}`, 'error');
        }
      }
    });
  };

  const handleScanDbForRelevance = async (selectedFilterKeywords?: string[]) => {
    const activeStoreKw = storeKeyword.trim();
    const configuredKeywords = activeStoreKw
      .split(/[\n,;]+/)
      .map((k) => k.trim())
      .filter(Boolean);

    const hasExplicitFilter = Array.isArray(selectedFilterKeywords);
    const targetSearchKeywords = hasExplicitFilter
      ? selectedFilterKeywords.map((k) => k.trim()).filter(Boolean)
      : configuredKeywords;

    if (targetSearchKeywords.length === 0) {
      if (hasExplicitFilter && configuredKeywords.length > 0) {
        showNotice(
          '체크된 연관 키워드 없음',
          '상단 [연관 키워드] 체크박스에서 검색할 키워드를 1개 이상 선택해주세요.',
          'info'
        );
        return;
      }
      showNotice(
        '매장연관성 키워드 필요',
        '매장연관성 키워드가 설정되어 있지 않습니다.\n좌측 [매장키워드 설정]에서 매장명이나 브랜드 키워드를 먼저 입력해주세요.',
        'info'
      );
      setShowStoreRelevanceModal(true);
      return;
    }

    const activeUser = await ensureFirebaseUser();
    if (!activeUser) return;

    // Keep lookup map of existing DB rows so any prior send status/metadata is preserved
    const dbRowByUser = new Map<string, DbExcelRow>();
    for (const row of allDbRows) {
      const uname = (row.username || '').trim().toLowerCase();
      if (!uname) continue;
      const prev = dbRowByUser.get(uname);
      if (!prev) {
        dbRowByUser.set(uname, row);
      } else {
        dbRowByUser.set(uname, {
          ...prev,
          is_sent: prev.is_sent || row.is_sent,
          sent_date: prev.sent_date || row.sent_date,
          sent_email: prev.sent_email || row.sent_email,
          relevance_links:
            prev.relevance_links && prev.relevance_links.length > 0 ? prev.relevance_links : row.relevance_links
        });
      }
    }

    const existingUserSet = new Set(
      relevanceCustomersRef.current.map((c) => (c.username || '').trim().toLowerCase()).filter(Boolean)
    );
    const allMatchKeywords = Array.from(new Set(targetSearchKeywords));

    setIsScanningDbRelevance(true);
    setScanDbProgress({ current: 0, total: 0 });

    let matchedTotal = 0;
    let newlyAdded = 0;
    let completed = 0;
    const saveErrors: string[] = [];

    try {
      const searchRes = await axios.post('/api/naver-store-search', {
        storeKeywords: targetSearchKeywords,
        maxPagesPerOrder: 5
      });

      const candidates: Array<{
        username: string;
        blog_name: string;
        author: string;
        bestRank: number;
        logNo: string;
        url: string;
        title: string;
        matchedKeywords: string[];
        relevance_links: Array<{ title: string; link: string }>;
      }> = Array.isArray(searchRes.data?.candidates) ? searchRes.data.candidates : [];
      const totalScannedPosts = Number(searchRes.data?.totalScannedPosts) || 0;

      if (candidates.length === 0) {
        showNotice(
          '네이버 검색 완료',
          `네이버 전체 블로그(게시글 ${totalScannedPosts}건)를 조회했지만 [${targetSearchKeywords.join(', ')}] 키워드와 연관된 블로거를 찾지 못했습니다.`,
          'info'
        );
        return;
      }

      setScanDbProgress({ current: 0, total: candidates.length });

      const batchSize = 5;
      for (let i = 0; i < candidates.length; i += batchSize) {
        const batch = candidates.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (cand) => {
            try {
              const unameLower = cand.username.toLowerCase();
              const priorDbRow = dbRowByUser.get(unameLower);

              let enriched: any = null;
              try {
                const enrichRes = await axios.post('/api/enrich-store-blogger', {
                  username: cand.username,
                  blog_name: cand.blog_name,
                  author: cand.author,
                  bestRank: cand.bestRank,
                  logNo: cand.logNo,
                  url: cand.url,
                  title: cand.title,
                  storeKeywords: allMatchKeywords,
                  existingLinks: cand.relevance_links
                });
                enriched = enrichRes.data;
              } catch (enrichErr) {
                console.warn(`Enrich warning for ${cand.username}:`, enrichErr);
              }

              const mergedLinksMap = new Map<string, { title: string; link: string; postDate?: string }>();
              const upsertCandidateLink = (l?: { title?: string; link?: string; postDate?: string }) => {
                if (!l?.link) return;
                const prev = mergedLinksMap.get(l.link);
                const postDate = l.postDate || prev?.postDate;
                mergedLinksMap.set(l.link, {
                  title: l.title || prev?.title || '',
                  link: l.link,
                  ...(postDate ? { postDate } : {})
                });
              };
              for (const l of priorDbRow?.relevance_links || []) {
                upsertCandidateLink(l);
              }
              for (const l of cand.relevance_links || []) {
                upsertCandidateLink(l);
              }
              for (const l of enriched?.relevance_links || []) {
                upsertCandidateLink(l);
              }
              const combinedLinks = Array.from(mergedLinksMap.values()).sort((a, b) =>
                (b.postDate || '').localeCompare(a.postDate || '')
              );

              if (combinedLinks.length > 0) {
                const detectedKws = new Set<string>([
                  ...(cand.matchedKeywords || []),
                  ...(Array.isArray(enriched?.extraMatchedKeywords) ? enriched.extraMatchedKeywords : [])
                ]);

                const itemRecord: BlogResult = {
                  rank: cand.bestRank,
                  blog_name: enriched?.blog_name || cand.blog_name || priorDbRow?.blog_name || cand.username,
                  author: enriched?.author || cand.author || priorDbRow?.author || cand.username,
                  username: cand.username,
                  title: cand.title || priorDbRow?.title || '',
                  url: cand.url || priorDbRow?.url || `https://blog.naver.com/${cand.username}`,
                  profile_text: priorDbRow?.profile_text || '',
                  recent_posts: priorDbRow?.recent_posts || [],
                  category: enriched?.category || priorDbRow?.category || '일반/리뷰',
                  followers: enriched?.followers || priorDbRow?.followers || '0',
                  total_posts: enriched?.total_posts || priorDbRow?.total_posts || '0',
                  update_date: priorDbRow?.update_date || '',
                  exposure_score: priorDbRow?.exposure_score || 35,
                  suitability_score: priorDbRow?.suitability_score || 20,
                  quality_score: priorDbRow?.quality_score || 15,
                  total_score:
                    typeof enriched?.total_score === 'number'
                      ? enriched.total_score
                      : priorDbRow?.total_score || 70,
                  grade: enriched?.grade || priorDbRow?.grade || 'A등급',
                  contact: enriched?.contact || priorDbRow?.contact || `${cand.username}@naver.com`,
                  ai_opinion: priorDbRow?.ai_opinion || '',
                  search_keyword: targetSearchKeywords.join(', '),
                  is_sent: priorDbRow?.is_sent || false,
                  sent_date: priorDbRow?.sent_date || '',
                  sent_email: priorDbRow?.sent_email || '',
                  relevance_links: combinedLinks
                };

                await autoRecordRelevanceCustomer(
                  itemRecord,
                  Array.from(detectedKws),
                  targetSearchKeywords[0] || activeStoreKw
                );

                matchedTotal++;
                if (!existingUserSet.has(unameLower)) {
                  newlyAdded++;
                  existingUserSet.add(unameLower);
                }
              }
            } catch (err: any) {
              console.error(`Failed saving relevance customer for ${cand.username}:`, err);
              saveErrors.push(`${cand.username}: ${err?.message || String(err)}`);
            } finally {
              completed++;
              setScanDbProgress({ current: completed, total: candidates.length });
            }
          })
        );
      }

      if (saveErrors.length > 0 && matchedTotal === 0) {
        showNotice(
          '저장 실패',
          `연관 블로거 저장 중 오류가 발생했습니다.\n\n${saveErrors[0]}`,
          'error'
        );
      } else if (matchedTotal > 0) {
        showNotice(
          '매장연관 고객 찾기 완료',
          `네이버 전체 블로그에서 [${targetSearchKeywords.join(', ')}] 관련 게시글 ${totalScannedPosts}건을 탐색해 고유 블로거 ${matchedTotal}명을 업데이트했습니다.\n(신규 등록: ${newlyAdded}명 · 기존 정보 갱신: ${matchedTotal - newlyAdded}명)`,
          'success'
        );
      } else {
        showNotice(
          '조회 완료',
          `네이버 전체 블로그에서 [${targetSearchKeywords.join(', ')}] 키워드와 연관된 블로거를 찾지 못했습니다.`,
          'info'
        );
      }
    } catch (err: any) {
      const serverMsg = err?.response?.data?.error || err?.message || String(err);
      showNotice('네이버 검색 실패', serverMsg, 'error');
    } finally {
      setIsScanningDbRelevance(false);
    }
  };

  const handleExportRelevanceExcel = (rows: RelevanceCustomer[]) => {
    if (rows.length === 0) {
      showNotice('알림', '다운로드할 매장연관성 고객 데이터가 없습니다.', 'info');
      return;
    }
    const dataToExport = rows.map((c) => {
      const sendInfo = getCustomerSendSummary(c, contactHistoryRecords, formatDateTime, {
        outreachThreads: cachedGmailOutreachStats?.threads || [],
        dbRows: allDbRows,
        searchHistory
      });
      const visitDates = Array.from(
        new Set(
          (Array.isArray(c.visit_dates) && c.visit_dates.length > 0
            ? c.visit_dates
            : c.visit_date
            ? [c.visit_date]
            : []
          )
            .map((d) => String(d || '').trim())
            .filter(Boolean)
        )
      ).sort();
      return {
        구분: c.source === 'manual' ? '수기' : '자동',
        블로그명: c.blog_name || '-',
        닉네임: c.author || '-',
        아이디: c.username || '-',
        이메일: c.email || '-',
        연관성키워드: c.relevance_keyword || '-',
        '키워드 관련 등급': c.grade || '-',
        점수: c.total_score || 0,
        카테고리: c.category || '-',
        이웃수: c.followers || '0',
        전체글: c.total_posts || '0',
        '이메일 발송기록': sendInfo.sentCount > 0 ? '발송' : '미확인',
        발송일자: sendInfo.sentDates.length > 0 ? sendInfo.sentDates.join(', ') : '-',
        발송이메일: c.sent_email || '-',
        방문횟수: visitDates.length > 0 ? `${visitDates.length}회 방문` : '미방문',
        방문일자: visitDates.length > 0 ? visitDates.join(', ') : '-',
        이름: c.real_name || '-',
        나이: c.age || '-',
        연락처: c.phone || '-',
        메모: c.memo || '-',
        '연관 포스팅':
          c.relevance_links && c.relevance_links.length > 0
            ? c.relevance_links.map((l) => `${l.title} (${l.link})`).join(' | ')
            : '-'
      };
    });
    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    worksheet['!cols'] = [
      { wch: 8 },
      { wch: 22 },
      { wch: 16 },
      { wch: 16 },
      { wch: 24 },
      { wch: 22 },
      { wch: 14 },
      { wch: 8 },
      { wch: 16 },
      { wch: 12 },
      { wch: 12 },
      { wch: 14 },
      { wch: 20 },
      { wch: 24 },
      { wch: 12 },
      { wch: 24 },
      { wch: 14 },
      { wch: 10 },
      { wch: 18 },
      { wch: 28 },
      { wch: 45 }
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Relevance_CRM');
    const nowStr = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `relevance_customers_${nowStr}_${rows.length}rows.xlsx`);
  };

  // Web Competitiveness Index Handlers (two-way synced with 매장연관성 설정)
  const handleChangeCompetitivenessConfig = (next: CompetitivenessScoreConfig) => {
    const prevStoreList = competitivenessConfigRef.current.storeKeywords || [];
    if (!areStringArraysEqual(prevStoreList, next.storeKeywords)) {
      const syncedStoreStr = formatStoreKeywords(next.storeKeywords);
      dirtyStoreKeywordSyncRef.current = true;
      setStoreKeyword(syncedStoreStr);
    }
    dirtyWcConfigRef.current = true;
    setCompetitivenessConfig(next);
  };

  const handleSaveCompetitivenessConfig = async (cfg: CompetitivenessScoreConfig) => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) {
      throw new Error('Firebase 로그인이 필요합니다.');
    }
    const syncedStoreStr = formatStoreKeywords(cfg.storeKeywords);
    dirtyWcConfigRef.current = false;
    dirtyStoreKeywordSyncRef.current = false;
    setCompetitivenessConfig(cfg);
    setStoreKeyword(syncedStoreStr);
    await Promise.all([
      saveCompetitivenessConfigToDb(activeUser.uid, cfg),
      saveUserSettingsToDb(activeUser.uid, { storeKeyword: syncedStoreStr })
    ]);
  };

  const handleSaveCompetitivenessSnapshot = async (
    snapshot: Omit<WebCompetitivenessSnapshot, 'id' | 'userId'>
  ) => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) {
      throw new Error('Firebase 로그인이 필요합니다.');
    }
    const savedId = await saveCompetitivenessSnapshotToDb(activeUser.uid, snapshot);
    const newRecord: WebCompetitivenessSnapshot = {
      ...snapshot,
      id: savedId,
      userId: activeUser.uid
    };
    setCompetitivenessSnapshots((prev) => {
      const filtered = prev.filter((s) => s.id !== savedId && s.dateKey !== snapshot.dateKey);
      return [newRecord, ...filtered].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    });
  };

  const handleDeleteCompetitivenessSnapshot = async (docId: string) => {
    const snap = competitivenessSnapshots.find((s) => s.id === docId);
    const targetDate = snap?.dateKey || '선택한';
    requestConfirm({
      title: '블로그 지수 스냅샷 삭제 확인',
      message: `${targetDate}일자 블로그 지수 측정 기록을 정말로 삭제하시겠습니까?`,
      confirmText: '삭제하기',
      onConfirm: async () => {
        const activeUser = await ensureFirebaseUser();
        if (!activeUser) return;
        try {
          await deleteCompetitivenessSnapshotFromDb(docId);
          setCompetitivenessSnapshots((prev) => prev.filter((s) => s.id !== docId));
          showNotice('삭제 완료', '선택한 블로그 지수 스냅샷이 Firebase에서 삭제되었습니다.', 'info');
        } catch (err: any) {
          showNotice('삭제 실패', `블로그 지수 스냅샷 삭제에 실패했습니다: ${err?.message || String(err)}`, 'error');
        }
      }
    });
  };

  // Place Score Index Handlers (two-way synced with 매장키워드 설정)
  const handleChangePlaceScoreConfig = (next: PlaceScoreConfig) => {
    if (!arePlaceEntriesEqual(placeScoreConfigRef.current.storePlaces || [], next.storePlaces || [])) {
      const synced = placeEntriesToStoreSettings(next.storePlaces || []);
      dirtyPlaceStoreSyncRef.current = true;
      setStoreKeyword(synced.storeKeyword);
      setStorePlaceUrls(synced.storePlaceUrls);
    }
    dirtyPlaceConfigRef.current = true;
    setPlaceScoreConfig(next);
  };

  const handleSavePlaceScoreConfig = async (cfg: PlaceScoreConfig) => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) {
      throw new Error('Firebase 로그인이 필요합니다.');
    }
    const synced = placeEntriesToStoreSettings(cfg.storePlaces || []);
    dirtyPlaceConfigRef.current = false;
    dirtyPlaceStoreSyncRef.current = false;
    setPlaceScoreConfig(cfg);
    setStoreKeyword(synced.storeKeyword);
    setStorePlaceUrls(synced.storePlaceUrls);
    await Promise.all([
      savePlaceScoreConfigToDb(activeUser.uid, cfg),
      saveUserSettingsToDb(activeUser.uid, synced)
    ]);
  };

  const handleSavePlaceScoreSnapshot = async (
    snapshot: Omit<PlaceScoreSnapshot, 'id' | 'userId'>
  ) => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) {
      throw new Error('Firebase 로그인이 필요합니다.');
    }
    const savedId = await savePlaceScoreSnapshotToDb(activeUser.uid, snapshot);
    const newRecord: PlaceScoreSnapshot = {
      ...snapshot,
      id: savedId,
      userId: activeUser.uid
    };
    setPlaceScoreSnapshots((prev) => {
      const filtered = prev.filter((s) => s.id !== savedId && s.dateKey !== snapshot.dateKey);
      return [newRecord, ...filtered].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    });
  };

  const handleDeletePlaceScoreSnapshot = async (docId: string) => {
    const snap = placeScoreSnapshots.find((s) => s.id === docId);
    const targetDate = snap?.dateKey || '선택한';
    requestConfirm({
      title: '플레이스 점수 스냅샷 삭제 확인',
      message: `${targetDate}일자 플레이스 점수 측정 기록을 정말로 삭제하시겠습니까?`,
      confirmText: '삭제하기',
      onConfirm: async () => {
        const activeUser = await ensureFirebaseUser();
        if (!activeUser) return;
        try {
          await deletePlaceScoreSnapshotFromDb(docId);
          setPlaceScoreSnapshots((prev) => prev.filter((s) => s.id !== docId));
          showNotice('삭제 완료', '선택한 플레이스 점수 스냅샷이 Firebase에서 삭제되었습니다.', 'info');
        } catch (err: any) {
          showNotice('삭제 실패', `플레이스 점수 스냅샷 삭제에 실패했습니다: ${err?.message || String(err)}`, 'error');
        }
      }
    });
  };

  const fetchRelevanceLinks = async (blogResults: BlogResult[], skeyword: string) => {
    if (!skeyword) return blogResults;
    const updated = [...blogResults];

    updated.forEach((item) => {
      item.isLoadingRelevance = true;
    });
    setResults([...updated]);

    const batchSize = 4;
    for (let i = 0; i < updated.length; i += batchSize) {
      const batch = updated.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (item) => {
          try {
            const res = await axios.post('/api/check-relevance', {
              blogId: item.username,
              storeKeyword: skeyword,
              currentPostUrl: item.url,
              currentPostTitle: item.title
            });
            item.relevance_links = res.data.links || [];
            if (item.relevance_links.length > 0) {
              const matchedKws: string[] = Array.isArray(res.data.matchedKeywords)
                ? res.data.matchedKeywords
                : [];
              await autoRecordRelevanceCustomer(item, matchedKws, skeyword);
            }
          } catch (err) {
            item.relevance_links = [];
          } finally {
            item.isLoadingRelevance = false;
          }
        })
      );
      setResults([...updated]);
    }
    return updated;
  };

  const recordSearchHistory = async (
    kw: string,
    dev: 'PC' | 'Mobile',
    sTab: 'VIEW' | '통합검색',
    lim: number,
    ai: boolean,
    res: BlogResult[]
  ) => {
    const newItem: SearchHistoryItem = {
      id: `session_${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      keyword: kw,
      device: dev,
      searchTab: sTab,
      limit: lim,
      useAiAnalysis: ai,
      timestamp: new Date().toISOString(),
      resultsCount: res.length,
      results: res
    };

    const activeUid = auth.currentUser?.uid || user?.uid;
    if (activeUid) {
      try {
        const docId = await saveSearchHistoryToDb(activeUid, newItem);
        if (docId) {
          newItem.id = docId;
        }
      } catch (err: any) {
        console.error('Search history Firebase save error:', err);
        setDbSyncError(err?.message || '검색 기록 Firebase 저장 오류');
      }
    }

    setSearchHistory((prev) => {
      const filtered = prev.filter(
        (item) =>
          !(
            item.keyword === kw &&
            item.device === dev &&
            item.searchTab === sTab &&
            Date.now() - new Date(item.timestamp).getTime() < 20000
          )
      );
      return [newItem, ...filtered].slice(0, 150);
    });
  };

  const executeSearchQuery = async (
    targetKeyword: string,
    targetDevice: 'PC' | 'Mobile',
    targetTab: 'VIEW' | '통합검색',
    targetLimit: number,
    targetAi: boolean
  ) => {
    if (!targetKeyword.trim()) return;

    setKeyword(targetKeyword.trim());
    setDevice(targetDevice);
    setSearchTab(targetTab);
    setLimit(targetLimit);
    setUseAiAnalysis(targetAi);
    setActiveView('workspace');

    setLoading(true);
    setError('');
    setResults([]);
    setCurrentSearchId(null);

    try {
      const response = await axios.post('/api/pipeline', {
        keyword: targetKeyword.trim(),
        device: targetDevice,
        searchTab: targetTab,
        limit: targetLimit,
        useAiAnalysis: targetAi
      });

      let initialResults = (response.data.results || []).map((r: BlogResult) => {
        const { sent_email: _se, sent_date: _sd, ...rest } = r;
        return {
          ...rest,
          is_sent: false
        };
      });
      setResults(initialResults);
      setWorkspaceSearchDatetime(formatDateTime(new Date()));

      const activeStoreKeyword = storeKeyword.trim();
      if (activeStoreKeyword) {
        initialResults = await fetchRelevanceLinks(initialResults, activeStoreKeyword);
      }

      recordSearchHistory(targetKeyword.trim(), targetDevice, targetTab, targetLimit, targetAi, initialResults);
    } catch (err: any) {
      setError(err.response?.data?.error || err.message || '오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSearchQuery(keyword, device, searchTab, limit, useAiAnalysis);
  };

  const handleLoadHistoryResults = (item: SearchHistoryItem) => {
    setKeyword(item.keyword);
    setDevice(item.device);
    setSearchTab(item.searchTab);
    setLimit(item.limit);
    setUseAiAnalysis(item.useAiAnalysis);
    setActiveView('workspace');
    if (item.results && item.results.length > 0) {
      setResults(item.results);
      setWorkspaceSearchDatetime(formatDateTime(item.timestamp));
      showNotice('불러오기 완료', `'${item.keyword}' 검색 결과 ${item.results.length}건을 작업실 화면에 불러왔습니다.`, 'success');
    } else {
      showNotice('키워드 설정', `'${item.keyword}' 검색 조건이 적용되었습니다. [분석 및 진단 시작] 버튼을 눌러주세요.`, 'info');
    }
  };

  const handleReSearchFromHistory = (item: SearchHistoryItem) => {
    executeSearchQuery(item.keyword, item.device, item.searchTab, item.limit, item.useAiAnalysis);
  };

  const doesSavedSearchMatchHistory = useCallback((s: SavedSearch, h: SearchHistoryItem): boolean => {
    const sKw = (s.keyword || '').trim();
    const hKw = (h.keyword || '').trim();
    if (!sKw || sKw !== hKw) return false;
    const sRes = s.results || [];
    const hRes = h.results || [];
    if (sRes.length === 0 || hRes.length === 0) return false;

    const sKeys = sRes.map((r) => (r.username || r.url || '').trim().toLowerCase()).filter(Boolean);
    const hKeys = hRes.map((r) => (r.username || r.url || '').trim().toLowerCase()).filter(Boolean);
    if (sKeys.length > 0 && sKeys.join('|') === hKeys.join('|')) {
      return true;
    }

    const toMs = (raw: any): number => {
      if (!raw) return 0;
      if (typeof raw?.toMillis === 'function') return raw.toMillis();
      if (typeof raw?.toDate === 'function') return raw.toDate().getTime();
      const ms = Date.parse(String(raw));
      return Number.isNaN(ms) ? 0 : ms;
    };
    const sMs = toMs(s.createdAt);
    const hMs = toMs(h.timestamp);
    const hSet = new Set(hKeys);
    const overlap = sKeys.filter((k) => hSet.has(k)).length;
    const minLen = Math.min(sKeys.length, hKeys.length);
    const overlapRatio = minLen > 0 ? overlap / minLen : 0;

    if (sMs > 0 && hMs > 0 && Math.abs(sMs - hMs) <= 15 * 60 * 1000 && overlapRatio >= 0.7) {
      return true;
    }
    if (sRes.length === hRes.length && overlapRatio >= 0.9) {
      return true;
    }
    return false;
  }, []);

  const handleDeleteHistoryItem = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const item = searchHistory.find((h) => h.id === id);
    const targetKeyword = item ? item.keyword : '선택한 검색';
    requestConfirm({
      title: '검색 기록 삭제 확인',
      message: `'${targetKeyword}' 검색 기록을 정말로 삭제하시겠습니까?\n삭제 시 [데이터전체보기]에서도 해당 검색 기록이 함께 삭제됩니다.`,
      confirmText: '삭제하기',
      onConfirm: async () => {
        const activeUid = auth.currentUser?.uid || user?.uid;
        if (activeUid && !id.startsWith('session_')) {
          await deleteSearchHistoryFromDb(id);
        }
        if (item) {
          const matchedSaved = savedSearchesList.filter((s) => doesSavedSearchMatchHistory(s, item));
          if (matchedSaved.length > 0) {
            const matchedIds = new Set(matchedSaved.map((s) => s.id).filter(Boolean) as string[]);
            if (activeUid) {
              await Promise.all(
                Array.from(matchedIds)
                  .filter((docId) => !docId.startsWith('local_'))
                  .map((docId) => deleteSavedSearch(docId))
              );
            }
            setSavedSearchesList((prev) => prev.filter((s) => !s.id || !matchedIds.has(s.id)));
          }
        }
        setSearchHistory((prev) => prev.filter((it) => it.id !== id));
        showNotice('삭제 완료', `'${targetKeyword}' 검색 기록이 [이전 기록] 및 [데이터전체보기]에서 삭제되었습니다.`, 'info');
      }
    });
  };

  const handleClearAllHistory = () => {
    if (searchHistory.length === 0) return;
    requestConfirm({
      title: '과거 검색 기록 전체 삭제 확인',
      message: `총 ${searchHistory.length}건의 과거 검색 기록이 영구적으로 삭제되며, [데이터전체보기]의 검색 기록에서도 함께 삭제됩니다.\n([매장방문 블로거] 목록은 유지됩니다.)\n정말로 모든 검색 기록을 삭제하시겠습니까?`,
      confirmText: '전체 삭제',
      onConfirm: async () => {
        const activeUid = auth.currentUser?.uid || user?.uid;
        if (activeUid) {
          await Promise.all([clearAllSearchHistoryFromDb(activeUid), deleteAllSavedSearches(activeUid)]);
        }
        setSearchHistory([]);
        setSavedSearchesList([]);
        showNotice('삭제 완료', '모든 검색 기록이 [이전 기록] 및 [데이터전체보기]에서 삭제되었습니다.', 'info');
      }
    });
  };

  const isItemSavedInDb = (item: SearchHistoryItem) => {
    return Boolean(item.results && item.results.length > 0);
  };

  const getItemEmailSentCount = (item: SearchHistoryItem) => {
    if (!item.results || item.results.length === 0) return 0;
    return item.results.filter(
      (r) =>
        r.is_sent ||
        (r.username && contactHistorySet.has(r.username)) ||
        (r.contact && r.contact !== '정보 없음' && contactHistorySet.has(r.contact))
    ).length;
  };

  const handleQuickSaveHistoryToDb = async (item: SearchHistoryItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item.results || item.results.length === 0) {
      showNotice('알림', '저장할 검색 결과 데이터가 없습니다.', 'info');
      return;
    }
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) return;

    try {
      const nowIso = item.timestamp || new Date().toISOString();
      const newDocId = await saveSearchResult(activeUser.uid, item.keyword || '검색어 미지정', item.results);
      const newBatch: SavedSearch = {
        id: newDocId,
        userId: activeUser.uid,
        keyword: item.keyword || '검색어 미지정',
        results: item.results,
        createdAt: nowIso
      };
      setSavedSearchesList((prev) => (prev.some((s) => s.id === newDocId) ? prev : [newBatch, ...prev]));
      showNotice('Firebase DB 저장 완료', `'${item.keyword}' ${item.results.length}건이 Firebase DB 엑셀 누적 시트에 저장되었습니다.`, 'success');
    } catch (err: any) {
      showNotice('저장 실패', `DB 저장 실패: ${err.message}`, 'error');
    }
  };

  const formatHistoryDateTime = (ts: string) => {
    try {
      const d = new Date(ts);
      if (isNaN(d.getTime())) return ts;
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      const ss = String(d.getSeconds()).padStart(2, '0');
      const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
      const dayName = dayNames[d.getDay()];
      return `${yyyy}-${mm}-${dd} (${dayName}) ${hh}:${min}:${ss}`;
    } catch {
      return ts;
    }
  };

  const handleApplyStoreKeyword = async (
    newKeyword: string,
    newPlaceUrls: Record<string, string> = storePlaceUrls
  ) => {
    const activeUser = await ensureFirebaseUser();
    if (!activeUser) return;

    const trimmedKeyword = newKeyword.trim().slice(0, 500);
    const parsedStoreKeywords = parseStoreKeywords(trimmedKeyword);
    const cleanedPlaceUrls: Record<string, string> = {};
    for (const [k, v] of Object.entries(newPlaceUrls || {})) {
      const ck = String(k || '').trim().slice(0, 100);
      const cv = String(v || '').trim().slice(0, 400);
      if (ck && cv) {
        cleanedPlaceUrls[ck] = cv;
      }
    }

    const nextWcConfig: CompetitivenessScoreConfig = {
      ...competitivenessConfigRef.current,
      storeKeywords: parsedStoreKeywords,
      updatedAt: new Date().toISOString()
    };
    const nextPlaceConfig: PlaceScoreConfig = {
      ...placeScoreConfigRef.current,
      storePlaces: parsePlaceEntriesFromSettings(trimmedKeyword, cleanedPlaceUrls),
      updatedAt: new Date().toISOString()
    };

    try {
      dirtyWcConfigRef.current = false;
      dirtyStoreKeywordSyncRef.current = false;
      dirtyPlaceConfigRef.current = false;
      dirtyPlaceStoreSyncRef.current = false;
      await Promise.all([
        saveUserSettingsToDb(activeUser.uid, {
          storeKeyword: trimmedKeyword,
          storePlaceUrls: cleanedPlaceUrls
        }),
        saveCompetitivenessConfigToDb(activeUser.uid, nextWcConfig),
        savePlaceScoreConfigToDb(activeUser.uid, nextPlaceConfig)
      ]);
      setStoreKeyword(trimmedKeyword);
      setStorePlaceUrls(cleanedPlaceUrls);
      setCompetitivenessConfig(nextWcConfig);
      setPlaceScoreConfig(nextPlaceConfig);
      setShowStoreRelevanceModal(false);
      if (results.length > 0 && trimmedKeyword) {
        await fetchRelevanceLinks(results, trimmedKeyword);
      } else if (results.length > 0 && !trimmedKeyword) {
        setResults((prev) => prev.map((r) => ({ ...r, relevance_links: [] })));
      }
      showNotice(
        'Firebase 저장 및 연동 완료',
        '매장키워드와 플레이스 주소가 Firebase에 저장되었으며 [블로그 지수순위] · [플레이스 점수]와도 연동되었습니다.',
        'success'
      );
    } catch (err: any) {
      showNotice('저장 실패', `매장키워드 설정 Firebase 저장 실패: ${err?.message || String(err)}`, 'error');
    }
  };

  const formatDateTime = (raw: any): string => {
    if (!raw) {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(
        d.getHours()
      ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    }
    if (raw.toDate && typeof raw.toDate === 'function') {
      const d = raw.toDate();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(
        d.getHours()
      ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    }
    const d = new Date(raw);
    if (isNaN(d.getTime())) return String(raw);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(
      d.getHours()
    ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  };

  const gmailRepliedEmailSet = useMemo(() => {
    const set = new Set<string>();
    const threads = cachedGmailOutreachStats?.threads || [];
    threads.forEach((t) => {
      if (t.hasReply && t.recipientEmail) {
        const cleanEmail = t.recipientEmail.trim().toLowerCase();
        set.add(cleanEmail);
        const match = cleanEmail.match(/^([^@]+)@naver\.com$/);
        if (match) {
          set.add(match[1]);
        }
      }
    });
    return set;
  }, [cachedGmailOutreachStats]);

  const { gmailBouncedEmailSet, gmailBouncedReasonMap } = useMemo(() => {
    const set = new Set<string>();
    const reasonMap = new Map<string, string>();
    const threads = cachedGmailOutreachStats?.threads || [];
    threads.forEach((t) => {
      if (t.isBounced && t.recipientEmail) {
        const cleanEmail = t.recipientEmail.trim().toLowerCase();
        set.add(cleanEmail);
        if (t.bounceReason) reasonMap.set(cleanEmail, t.bounceReason);
        const match = cleanEmail.match(/^([^@]+)@naver\.com$/);
        if (match) {
          set.add(match[1]);
          if (t.bounceReason) reasonMap.set(match[1], t.bounceReason);
        }
      }
    });
    return { gmailBouncedEmailSet: set, gmailBouncedReasonMap: reasonMap };
  }, [cachedGmailOutreachStats]);

  const [userReadEmailSet, setUserReadEmailSet] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('blog_pipeline_read_emails');
      if (saved) return new Set<string>(JSON.parse(saved));
    } catch (e) {
      // fallback
    }
    return new Set<string>();
  });

  const handleToggleReadStatus = useCallback((targetKey: string) => {
    const cleanKey = (targetKey || '').trim().toLowerCase();
    if (!cleanKey) return;
    setUserReadEmailSet((prev) => {
      const next = new Set(prev);
      if (next.has(cleanKey)) {
        next.delete(cleanKey);
      } else {
        next.add(cleanKey);
      }
      try {
        localStorage.setItem('blog_pipeline_read_emails', JSON.stringify(Array.from(next)));
      } catch (e) {}
      return next;
    });
  }, []);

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

    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    }

    return str;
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

  const contactSentDateMap = useMemo(() => {
    const map = new Map<string, string>();

    const recordDate = (key: string, dateStr: string) => {
      if (!key || !dateStr || dateStr === '-') return;
      const cleanKey = key.trim().toLowerCase();
      const existing = map.get(cleanKey);
      if (!existing) {
        map.set(cleanKey, dateStr);
      } else {
        const d1 = Date.parse(dateStr.replace(/\./g, '-')) || 0;
        const d2 = Date.parse(existing.replace(/\./g, '-')) || 0;
        if (d1 > d2) {
          map.set(cleanKey, dateStr);
        }
      }
    };

    savedSearchesList.forEach((search) => {
      (search.results || []).forEach((row) => {
        if (row.sent_date) {
          if (row.username) recordDate(row.username, row.sent_date);
          if (row.contact && row.contact.includes('@')) recordDate(row.contact, row.sent_date);
          if (row.sent_email) recordDate(row.sent_email, row.sent_date);
        }
      });
    });

    searchHistory.forEach((hist) => {
      (hist.results || []).forEach((row) => {
        if (row.sent_date) {
          if (row.username) recordDate(row.username, row.sent_date);
          if (row.contact && row.contact.includes('@')) recordDate(row.contact, row.sent_date);
          if (row.sent_email) recordDate(row.sent_email, row.sent_date);
        }
      });
    });

    relevanceCustomers.forEach((c) => {
      if (c.sent_date) {
        if (c.username) recordDate(c.username, c.sent_date);
        if (c.email) recordDate(c.email, c.sent_date);
        if (c.sent_email) recordDate(c.sent_email, c.sent_date);
      }
    });

    contactHistoryRecords.forEach((rec) => {
      let dateStr = '';
      if (rec.sentAtMs) {
        dateStr = formatDateTime(new Date(rec.sentAtMs));
      } else if (rec.sentAt) {
        const d = rec.sentAt.toDate ? rec.sentAt.toDate() : new Date(rec.sentAt);
        if (!isNaN(d.getTime())) {
          dateStr = formatDateTime(d);
        }
      }
      if (dateStr) {
        if (rec.blogId) recordDate(rec.blogId, dateStr);
        if (rec.targetEmail) recordDate(rec.targetEmail, dateStr);
      }
    });

    return map;
  }, [savedSearchesList, searchHistory, relevanceCustomers, contactHistoryRecords]);

  const integratedSearchOnlySessions: SavedSearch[] = useMemo(() => {
    const matchedSavedIds = new Set<string>();
    const sessions: Array<{ sortMs: number; session: SavedSearch }> = [];

    const toMs = (raw: any): number => {
      if (!raw) return 0;
      if (typeof raw?.toMillis === 'function') return raw.toMillis();
      if (typeof raw?.toDate === 'function') return raw.toDate().getTime();
      const ms = Date.parse(String(raw));
      return Number.isNaN(ms) ? 0 : ms;
    };

    searchHistory.forEach((h) => {
      if (!h.results || h.results.length === 0) return;
      const matchedSaved = savedSearchesList.filter((s) => doesSavedSearchMatchHistory(s, h));
      const linkedSavedIds: string[] = [];
      const savedByUser = new Map<string, BlogResult>();

      matchedSaved.forEach((s) => {
        if (s.id) {
          matchedSavedIds.add(s.id);
          linkedSavedIds.push(s.id);
        }
        (s.results || []).forEach((sr) => {
          const key = (sr.username || sr.url || '').trim().toLowerCase();
          if (key && !savedByUser.has(key)) {
            savedByUser.set(key, sr);
          }
        });
      });

      const mergedResults = h.results.map((r) => {
        const key = (r.username || r.url || '').trim().toLowerCase();
        const savedRow = key ? savedByUser.get(key) : undefined;
        if (!savedRow) return r;
        return {
          ...r,
          total_score: savedRow.total_score ?? r.total_score,
          exposure_score: savedRow.exposure_score ?? r.exposure_score,
          suitability_score: savedRow.suitability_score ?? r.suitability_score,
          quality_score: savedRow.quality_score ?? r.quality_score,
          grade: savedRow.grade || r.grade,
          is_sent: Boolean(r.is_sent || savedRow.is_sent),
          sent_date: r.sent_date || savedRow.sent_date || '',
          sent_email: r.sent_email || savedRow.sent_email || ''
        };
      });

      sessions.push({
        sortMs: toMs(h.timestamp),
        session: {
          id: h.id,
          userId: user?.uid || '',
          keyword: h.keyword || '검색어 미지정',
          createdAt: h.timestamp,
          results: mergedResults,
          sourceType: 'search_history',
          historyDocId: h.id,
          savedDocIds: linkedSavedIds
        }
      });
    });

    savedSearchesList.forEach((s) => {
      if (s.id && matchedSavedIds.has(s.id)) return;
      if (!s.results || s.results.length === 0) return;
      sessions.push({
        sortMs: toMs(s.createdAt),
        session: {
          ...s,
          sourceType: 'saved_search',
          savedDocIds: s.id ? [s.id] : []
        }
      });
    });

    sessions.sort((a, b) => b.sortMs - a.sortMs);
    return sessions.map((entry) => entry.session);
  }, [searchHistory, savedSearchesList, doesSavedSearchMatchHistory, user?.uid]);

  const crmDbRows: DbExcelRow[] = useMemo(() => {
    return relevanceCustomers.map((c, idx) => {
      const uKey = (c.username || '').trim().toLowerCase();
      const cKey = (c.email && c.email.includes('@') ? c.email : '').trim().toLowerCase();
      const sKey = (c.sent_email && c.sent_email.includes('@') ? c.sent_email : '').trim().toLowerCase();
      const resolvedSentDate =
        c.sent_date ||
        (uKey ? contactSentDateMap.get(uKey) : '') ||
        (cKey ? contactSentDateMap.get(cKey) : '') ||
        (sKey ? contactSentDateMap.get(sKey) : '') ||
        '';
      const isRowSent = Boolean(
        c.is_sent ||
          resolvedSentDate ||
          (c.username && contactHistorySet.has(c.username)) ||
          (c.email && contactHistorySet.has(c.email))
      );
      const visitDates = Array.isArray(c.visit_dates) && c.visit_dates.length > 0
        ? c.visit_dates
        : c.visit_date
        ? [c.visit_date]
        : [];
      const summaryParts: string[] = [];
      if (visitDates.length > 0) {
        summaryParts.push(`방문 ${visitDates.length}회 (${visitDates.join(', ')})`);
      }
      if (c.real_name) {
        summaryParts.push(`이름: ${c.real_name}`);
      }
      if (c.memo) {
        summaryParts.push(c.memo);
      }
      const rawCreated = c.updatedAt || c.createdAt;
      const dtStr = rawCreated
        ? formatDateTime(rawCreated)
        : visitDates[0] || '-';
      const latestLinkDate = c.relevance_links?.[0]?.postDate || visitDates[0] || '-';

      return {
        id: `crm_${c.id || c.username || idx}_${idx}`,
        dbDocId: c.id || `crm_${idx}`,
        dbSource: 'relevance_crm',
        search_datetime: dtStr,
        search_keyword: c.relevance_keyword || c.search_keyword || '매장방문 블로거',
        created_at_raw: rawCreated || visitDates[0] || '',
        rank: idx + 1,
        username: c.username || '',
        blog_name: c.blog_name || c.username || '-',
        url:
          c.relevance_links?.[0]?.link ||
          (c.username ? `https://blog.naver.com/${encodeURIComponent(c.username)}` : ''),
        author: c.author || '-',
        title: c.relevance_links?.[0]?.title || '',
        profile_text: '',
        recent_posts: [],
        contact: c.email || (c.username ? `${c.username}@naver.com` : '정보 없음'),
        category: c.category || '-',
        update_date: latestLinkDate,
        total_score: c.total_score || 0,
        exposure_score: 0,
        suitability_score: 0,
        quality_score: 0,
        grade: c.grade || 'B등급',
        ai_opinion: summaryParts.join(' · ') || '매장방문 블로거 등록 고객',
        followers: c.followers || '0',
        total_posts: c.total_posts || '0',
        sent_email: c.sent_email || c.email || (c.username ? `${c.username}@naver.com` : ''),
        is_sent: isRowSent,
        sent_date: resolvedSentDate,
        relevance_links: c.relevance_links || []
      };
    });
  }, [relevanceCustomers, contactSentDateMap, contactHistorySet]);

  const integratedDbSessions: SavedSearch[] = useMemo(() => {
    if (crmDbRows.length === 0) return integratedSearchOnlySessions;
    const latestCrmTime =
      relevanceCustomers[0]?.updatedAt || relevanceCustomers[0]?.createdAt || new Date().toISOString();
    const crmSession: SavedSearch = {
      id: '__relevance_crm__',
      userId: user?.uid || '',
      keyword: '매장방문 블로거 (통합)',
      createdAt: latestCrmTime,
      results: crmDbRows,
      sourceType: 'relevance_crm'
    };
    return [...integratedSearchOnlySessions, crmSession];
  }, [integratedSearchOnlySessions, crmDbRows, relevanceCustomers, user?.uid]);

  const allDbRows: DbExcelRow[] = useMemo(() => {
    const searchRows: DbExcelRow[] = integratedSearchOnlySessions.flatMap((search, searchIdx) => {
      const dt = formatDateTime(search.createdAt);
      return (search.results || []).map((item, itemIdx) => {
        const uKey = (item.username || '').trim().toLowerCase();
        const cKey = (item.contact && item.contact.includes('@') ? item.contact : '').trim().toLowerCase();
        const sKey = (item.sent_email && item.sent_email.includes('@') ? item.sent_email : '').trim().toLowerCase();
        const resolvedSentDate =
          item.sent_date ||
          (uKey ? contactSentDateMap.get(uKey) : '') ||
          (cKey ? contactSentDateMap.get(cKey) : '') ||
          (sKey ? contactSentDateMap.get(sKey) : '') ||
          '';
        const isRowSent = Boolean(
          item.is_sent ||
            resolvedSentDate ||
            (item.username && contactHistorySet.has(item.username)) ||
            (item.contact && item.contact !== '정보 없음' && contactHistorySet.has(item.contact))
        );
        return {
          ...item,
          is_sent: isRowSent,
          sent_date: resolvedSentDate || item.sent_date || '',
          id: `${search.id || `batch_${searchIdx}`}_${item.username || itemIdx}_${itemIdx}`,
          dbDocId: search.id || `batch_${searchIdx}`,
          dbSource: search.sourceType || 'search_history',
          historyDocId: search.historyDocId,
          savedDocIds: search.savedDocIds,
          search_datetime: dt,
          search_keyword: search.keyword,
          created_at_raw: search.createdAt
        };
      });
    });

    return [...searchRows, ...crmDbRows];
  }, [integratedSearchOnlySessions, crmDbRows, contactSentDateMap, contactHistorySet]);

  const filteredDbRows = useMemo(() => {
    return allDbRows.filter((row) => {
      if (dbSourceFilter === 'SEARCH' && row.dbSource === 'relevance_crm') return false;
      if (dbSourceFilter === 'CRM' && row.dbSource !== 'relevance_crm') return false;
      if (dbGradeFilter !== 'ALL') {
        const g = (row.grade || '').toUpperCase();
        if (dbGradeFilter === 'S' && !g.startsWith('S')) return false;
        if (dbGradeFilter === 'A' && !g.startsWith('A')) return false;
        if (dbGradeFilter === 'B' && !g.startsWith('B')) return false;
        if (dbGradeFilter === 'C' && !g.startsWith('C')) return false;
      }
      if (dbSearchFilter.trim()) {
        const q = dbSearchFilter.toLowerCase().trim();
        const matches =
          (row.search_keyword && row.search_keyword.toLowerCase().includes(q)) ||
          (row.blog_name && row.blog_name.toLowerCase().includes(q)) ||
          (row.author && row.author.toLowerCase().includes(q)) ||
          (row.username && row.username.toLowerCase().includes(q)) ||
          (row.contact && row.contact.toLowerCase().includes(q)) ||
          (row.category && row.category.toLowerCase().includes(q)) ||
          (row.ai_opinion && row.ai_opinion.toLowerCase().includes(q)) ||
          (row.search_datetime && row.search_datetime.toLowerCase().includes(q));
        if (!matches) return false;
      }
      return true;
    });
  }, [allDbRows, dbSourceFilter, dbGradeFilter, dbSearchFilter]);

  const handleSaveToDb = async () => {
    if (results.length === 0) {
      showNotice('알림', '저장할 분석 결과가 없습니다. 먼저 검색 및 분석을 진행해주세요.', 'info');
      return;
    }

    const activeUser = await ensureFirebaseUser();
    if (!activeUser) return;

    setIsSavingDb(true);
    try {
      const nowIso = new Date().toISOString();
      const weightedResults = results.map((r) => {
        const w = getWeightedScore(r.exposure_score, r.suitability_score, r.quality_score, scoreWeights);
        return {
          ...r,
          exposure_score: w.exp,
          suitability_score: w.suit,
          quality_score: w.qual,
          total_score: w.total,
          grade: w.grade
        };
      });
      const newDocId = await saveSearchResult(activeUser.uid, keyword.trim() || '검색어 미지정', weightedResults);
      const newBatch: SavedSearch = {
        id: newDocId,
        userId: activeUser.uid,
        keyword: keyword.trim() || '검색어 미지정',
        results: weightedResults,
        createdAt: nowIso
      };

      setSavedSearchesList((prev) => (prev.some((s) => s.id === newDocId) ? prev : [newBatch, ...prev]));

      const updatedRowCount = allDbRows.length + results.length;
      showToast(
        '검색내용 저장 완료',
        `현재 검색된 [${keyword.trim()}] ${results.length}건이 DB 엑셀 시트에 저장되었습니다.`,
        'success'
      );
      showNotice(
        '검색내용 저장 완료',
        `현재 검색된 [${keyword.trim()}] ${results.length}건이 검색일시와 함께 DB 엑셀 시트에 저장되었습니다.\n\n• 이번 추가: ${results.length}행\n• 총 누적 데이터: ${updatedRowCount}행 (엑셀 헤더 포함 시 ${updatedRowCount + 1}행)\n\n좌측 [데이터전체보기] 메뉴에서 전체 누적 엑셀을 확인하고 다운로드할 수 있습니다.`,
        'success'
      );
    } catch (err: any) {
      console.error(err);
      showToast('저장 실패', `검색내용 저장에 실패했습니다: ${err.message}`, 'error');
      showNotice('저장 실패', `검색내용 저장에 실패했습니다: ${err.message}`, 'error');
    } finally {
      setIsSavingDb(false);
    }
  };

  const handleOpenDatabaseView = async () => {
    setActiveView('database');
    setMobileMenuOpen(false);
    if (user) {
      setIsLoadingSearches(true);
      try {
        const searches = await getSavedSearches(user.uid);
        if (searches) {
          setSavedSearchesList(searches);
        }
      } catch (err: any) {
        console.error(err);
      } finally {
        setIsLoadingSearches(false);
      }
    }
  };

  const handleLoadSavedSearch = (search: SavedSearch) => {
    setKeyword(search.keyword);
    setResults(search.results);
    setWorkspaceSearchDatetime(formatDateTime(search.createdAt));
    setCurrentSearchId(search.id || null);
    setActiveView('workspace');
    showNotice('불러오기 완료', `[${search.keyword}] 검색 결과 ${search.results.length}건을 불러왔습니다.`, 'success');
  };

  const handleToggleSelectAllDbRows = () => {
    if (selectedDbRowIds.size === filteredDbRows.length) {
      setSelectedDbRowIds(new Set());
    } else {
      setSelectedDbRowIds(new Set(filteredDbRows.map((r) => r.id)));
    }
  };

  const handleToggleSelectDbRow = (id: string) => {
    setSelectedDbRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleLoadSelectedDbRowsToMain = (rowsToLoad: BlogResult[], label: string) => {
    if (rowsToLoad.length === 0) return;
    setResults(rowsToLoad);
    setActiveView('workspace');
    showNotice('불러오기 완료', `${label} ${rowsToLoad.length}건을 새 검사 작업실 테이블로 불러왔습니다.`, 'success');
  };

  const handleDeleteDbRow = (row: DbExcelRow) => {
    const targetLabel = row.blog_name || row.username || '선택한 행';
    const isCrmRow = row.dbSource === 'relevance_crm';
    requestConfirm({
      title: '데이터 행 삭제 확인',
      message: isCrmRow
        ? `'${targetLabel}' 데이터를 삭제하시겠습니까?\n[매장방문 블로거] 목록에서도 함께 삭제됩니다.`
        : `'${targetLabel}' 데이터를 정말로 삭제하시겠습니까?\n[이전 기록] 및 [데이터전체보기]에서 영구 제외됩니다.`,
      confirmText: '삭제하기',
      onConfirm: async () => {
        const activeUser = await ensureFirebaseUser();
        if (!activeUser) return;
        try {
          if (isCrmRow) {
            if (row.dbDocId && !row.dbDocId.startsWith('crm_')) {
              await deleteRelevanceCustomerFromDb(row.dbDocId);
            }
            setRelevanceCustomers((prev) => prev.filter((c) => c.id !== row.dbDocId));
          } else {
            const targetKey = row.username || row.url;
            if (row.historyDocId && !row.historyDocId.startsWith('session_')) {
              await deleteRowFromHistoryDoc(row.historyDocId, targetKey);
            }
            if (row.historyDocId) {
              setSearchHistory((prev) =>
                prev
                  .map((h) => {
                    if (h.id === row.historyDocId) {
                      const nextResults = (h.results || []).filter(
                        (r) => r.url !== row.url && r.username !== row.username
                      );
                      return { ...h, results: nextResults, resultsCount: nextResults.length };
                    }
                    return h;
                  })
                  .filter((h) => !h.results || h.results.length > 0)
              );
            }

            const savedIdsToClean =
              row.savedDocIds && row.savedDocIds.length > 0
                ? row.savedDocIds
                : row.dbSource === 'saved_search' && row.dbDocId
                ? [row.dbDocId]
                : [];
            if (savedIdsToClean.length > 0) {
              await Promise.all(
                savedIdsToClean
                  .filter((docId) => !docId.startsWith('local_'))
                  .map((docId) => deleteRowFromSearchDoc(docId, targetKey))
              );
              const idSet = new Set(savedIdsToClean);
              setSavedSearchesList((prev) =>
                prev
                  .map((search) => {
                    if (search.id && idSet.has(search.id)) {
                      return {
                        ...search,
                        results: search.results.filter((r) => r.url !== row.url && r.username !== row.username)
                      };
                    }
                    return search;
                  })
                  .filter((search) => search.results && search.results.length > 0)
              );
            }
          }
          showNotice('삭제 완료', `'${targetLabel}' 데이터가 삭제되었습니다.`, 'info');
        } catch (err: any) {
          console.error(err);
          showNotice('삭제 실패', `삭제에 실패했습니다: ${err.message}`, 'error');
        }
      }
    });
  };

  const handleDeleteSavedSearch = (searchId: string) => {
    if (searchId === '__relevance_crm__') {
      showNotice(
        '안내',
        '[매장방문 블로거] 데이터는 좌측 [매장방문 블로거] 메뉴에서 개별 또는 선택 삭제할 수 있습니다.',
        'info'
      );
      return;
    }
    const targetSearch = integratedDbSessions.find((s) => s.id === searchId);
    const targetName = targetSearch ? `[${targetSearch.keyword}] (${targetSearch.results.length}건)` : '선택한 회차';
    requestConfirm({
      title: '검색 회차 전체 삭제 확인',
      message: `${targetName}의 모든 데이터가 [이전 기록] 및 [데이터전체보기]에서 영구적으로 삭제됩니다.\n정말로 삭제하시겠습니까?`,
      confirmText: '회차 삭제',
      onConfirm: async () => {
        const activeUser = await ensureFirebaseUser();
        if (!activeUser) return;
        try {
          if (targetSearch?.historyDocId && !targetSearch.historyDocId.startsWith('session_')) {
            await deleteSearchHistoryFromDb(targetSearch.historyDocId);
          }
          if (targetSearch?.historyDocId) {
            setSearchHistory((prev) => prev.filter((h) => h.id !== targetSearch.historyDocId));
          }

          const savedIds =
            targetSearch?.savedDocIds && targetSearch.savedDocIds.length > 0
              ? targetSearch.savedDocIds
              : targetSearch?.sourceType === 'saved_search' && searchId
              ? [searchId]
              : [];
          if (savedIds.length > 0) {
            await Promise.all(
              savedIds
                .filter((docId) => !docId.startsWith('local_'))
                .map((docId) => deleteSavedSearch(docId))
            );
            const idSet = new Set(savedIds);
            setSavedSearchesList((prev) => prev.filter((s) => !s.id || !idSet.has(s.id)));
          }
          showNotice('삭제 완료', '선택한 검색 회차가 삭제되었습니다.', 'info');
        } catch (err: any) {
          console.error(err);
          showNotice('삭제 실패', `삭제에 실패했습니다: ${err.message}`, 'error');
        }
      }
    });
  };

  const handleClearAllDb = () => {
    if (integratedSearchOnlySessions.length === 0) {
      showNotice(
        '안내',
        '초기화할 검사 기록이 없습니다. ([매장방문 블로거] 데이터는 별도 메뉴에서 안전하게 보호됩니다.)',
        'info'
      );
      return;
    }
    const searchRowCount = allDbRows.filter((r) => r.dbSource !== 'relevance_crm').length;
    requestConfirm({
      title: '검사 기록 전체 초기화 확인',
      message: `누적된 검사 기록 총 ${searchRowCount}행(${integratedSearchOnlySessions.length}개 세션)이 [이전 기록] 및 [데이터전체보기]에서 영구 삭제됩니다.\n([매장방문 블로거] 목록 ${crmDbRows.length}명은 삭제되지 않고 유지됩니다.)\n정말로 초기화하시겠습니까?`,
      confirmText: '전체 초기화',
      onConfirm: async () => {
        const activeUser = await ensureFirebaseUser();
        if (!activeUser) return;
        try {
          await Promise.all([
            deleteAllSavedSearches(activeUser.uid),
            clearAllSearchHistoryFromDb(activeUser.uid)
          ]);
          setSavedSearchesList([]);
          setSearchHistory([]);
          setSelectedDbRowIds(new Set());
          showNotice('초기화 완료', '누적된 모든 검사 기록 데이터가 초기화되었습니다.', 'info');
        } catch (err: any) {
          console.error(err);
          showNotice('초기화 실패', `초기화 중 오류가 발생했습니다: ${err.message}`, 'error');
        }
      }
    });
  };

  const handleExportDbExcel = (customRows?: DbExcelRow[]) => {
    const rows = customRows && customRows.length > 0 ? customRows : filteredDbRows.length > 0 ? filteredDbRows : allDbRows;
    if (rows.length === 0) {
      showNotice('알림', '다운로드할 DB 데이터가 없습니다.', 'info');
      return;
    }

    const dataToExport = rows.map((r) => ({
      구분: r.dbSource === 'relevance_crm' ? '매장방문 블로거' : '검사 기록',
      검색일시: r.search_datetime || '-',
      '검색 키워드': r.search_keyword || '-',
      순위: r.rank,
      '섭외 등급': r.grade || 'B등급',
      카테고리: r.category,
      이웃수: r.followers || '0',
      전체글: r.total_posts || '0',
      블로그명: r.blog_name,
      닉네임: r.author,
      아이디: r.username,
      이메일: r.contact || '정보 없음',
      연락유무:
        r.is_sent ||
        Boolean(r.sent_date) ||
        contactHistorySet.has(r.username) ||
        (r.contact && contactHistorySet.has(r.contact))
          ? '기록있음'
          : 'NEW',
      매장연관성:
        r.relevance_links && r.relevance_links.length > 0
          ? r.relevance_links.map((l) => l.title).join(' | ')
          : storeKeyword
          ? '연관글 없음'
          : '-',
      '최종 점수': `${r.total_score || 0}점`,
      '상위 노출 점수(50만점)': r.exposure_score || 0,
      '적합도 점수(30만점)': r.suitability_score || 0,
      '퀄리티 점수(20만점)': r.quality_score || 0,
      'AI 종합 의견': r.ai_opinion || r.final_comment || '-',
      '포스팅 제목': r.title,
      '업데이트 날짜': r.update_date,
      태그: r.tags || '-',
      '블로그 URL': r.url,
      '발송 이메일 주소': r.sent_email || (r.contact && r.contact !== '정보 없음' ? r.contact : `${r.username}@naver.com`),
      '이메일 발송기록': r.is_sent ? '발송완료' : '미확인',
      발송일자: r.sent_date || '-'
    }));

    const worksheet = XLSX.utils.json_to_sheet(dataToExport);

    worksheet['!cols'] = [
      { wch: 22 },
      { wch: 18 },
      { wch: 8 },
      { wch: 12 },
      { wch: 14 },
      { wch: 12 },
      { wch: 12 },
      { wch: 22 },
      { wch: 16 },
      { wch: 16 },
      { wch: 25 },
      { wch: 12 },
      { wch: 30 },
      { wch: 14 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 55 },
      { wch: 40 },
      { wch: 15 },
      { wch: 30 },
      { wch: 40 },
      { wch: 28 },
      { wch: 15 },
      { wch: 20 }
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Cumulative_DB_Ledger');

    const nowStr = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `blog_cumulative_db_${nowStr}_${rows.length}rows.xlsx`);
  };

  const exportBlogResultsToExcel = (rowsToExport: BlogResult[], kwLabel: string) => {
    if (rowsToExport.length === 0) return;

    const dataToExport = rowsToExport.map((r) => {
      const weighted = getWeightedScore(r.exposure_score, r.suitability_score, r.quality_score, scoreWeights);
      return {
        '상위노출 순위': r.rank,
        '섭외 등급': weighted.grade || 'B등급',
        '최종 점수': `${weighted.total}점`,
        [`상위 노출 점수(${scoreWeights.rank}만점)`]: weighted.exp,
        [`적합도 점수(${scoreWeights.suitability}만점)`]: weighted.suit,
        [`퀄리티 점수(${scoreWeights.quality}만점)`]: weighted.qual,
        'AI 종합 의견': r.ai_opinion || r.final_comment || '-',
        카테고리: r.category,
        '블로그 이웃수': r.followers || '0',
        '전체글 개수': r.total_posts || '0',
        블로그명: r.blog_name,
        닉네임: r.author,
        아이디: r.username,
        '연락처(이메일)': r.contact,
        '포스팅 제목': r.title,
        '업데이트 날짜': r.update_date,
        태그: r.tags || '-',
        '블로그 URL': r.url,
        '발송 이메일 주소': r.sent_email || (r.contact && r.contact !== '정보 없음' ? r.contact : `${r.username}@naver.com`),
        '이메일 발송여부': r.is_sent ? '발송완료' : '미발송',
        발송일자: r.sent_date || '-',
        '검색 키워드': kwLabel
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(dataToExport);

    worksheet['!cols'] = [
      { wch: 10 },
      { wch: 12 },
      { wch: 12 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 55 },
      { wch: 15 },
      { wch: 15 },
      { wch: 15 },
      { wch: 20 },
      { wch: 15 },
      { wch: 15 },
      { wch: 25 },
      { wch: 40 },
      { wch: 15 },
      { wch: 30 },
      { wch: 40 },
      { wch: 28 },
      { wch: 15 },
      { wch: 20 },
      { wch: 15 }
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Hulk_Blog_Index_List');

    XLSX.writeFile(workbook, `hulk_blog_index_${kwLabel}.xlsx`);
  };

  const handleExportExcel = () => {
    exportBlogResultsToExcel(results, keyword);
  };

  const handleExportHistoryExcel = (item: SearchHistoryItem) => {
    if (!item.results || item.results.length === 0) return;
    exportBlogResultsToExcel(item.results, item.keyword);
  };

  const getGradeBadge = (grade?: string) => {
    switch (grade) {
      case 'S등급':
      case 'S':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
            S등급
          </span>
        );
      case 'A등급':
      case 'A':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-brand-50 text-brand-800 border border-brand-200">
            A등급
          </span>
        );
      case 'B등급':
      case 'B':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
            B등급
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200">
            C등급
          </span>
        );
    }
  };

  const navigateTo = (view: WorkspaceView) => {
    if (view === 'database') {
      handleOpenDatabaseView();
    } else {
      setActiveView(view);
      setMobileMenuOpen(false);
    }
  };

  const viewTitleMap: Record<WorkspaceView, string> = {
    home: '홈 대시보드',
    workspace: '새 검사 실행',
    tracker: '키워드,연관검색어',
    history: '이전 기록',
    database: '데이터전체보기',
    'relevance-crm': '매장방문 블로거',
    'web-competitiveness': '블로그 지수순위',
    'place-score': '플레이스순위'
  };

  return (
    <div
      className={cn(
        'bg-white text-slate-900 flex',
        activeView === 'relevance-crm' ? 'h-screen overflow-hidden' : 'min-h-screen'
      )}
    >
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={cn(
          'fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-200 lg:translate-x-0 shrink-0',
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
          {/* Single-line Brand Wordmark */}
          <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer text-left"
            >
              로컬 블로그 분석
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="p-1.5 text-slate-400 hover:text-slate-700 lg:hidden cursor-pointer"
              aria-label="메뉴 닫기"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Primary Navigation */}
          <div className="p-3 space-y-6">
            <div>
              <div className="px-3 mb-2 text-[13px] font-semibold text-gray-600">워크스페이스</div>
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => navigateTo('home')}
                  className={cn(
                    'w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    activeView === 'home'
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-slate-700 hover:bg-neutral-50 hover:text-slate-900'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <LayoutDashboard className="w-4 h-4 shrink-0" />
                    <span>홈 대시보드</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('workspace')}
                  className={cn(
                    'w-full flex items-center justify-between px-2 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    activeView === 'workspace'
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-slate-700 hover:bg-neutral-50 hover:text-slate-900'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Search className="w-4 h-4 shrink-0" />
                    <span>새 검사 실행</span>
                  </span>
                  {results.length > 0 && (
                    <span className="text-xs font-mono tabular-nums text-brand-600">{results.length}</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('history')}
                  className={cn(
                    'w-full flex items-center justify-between px-2 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    activeView === 'history'
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-slate-700 hover:bg-neutral-50 hover:text-slate-900'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <History className="w-4 h-4 shrink-0" />
                    <span>이전 기록</span>
                  </span>
                  <span className="text-xs font-mono tabular-nums text-gray-600">{searchHistory.length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('database')}
                  className={cn(
                    'w-full flex items-center justify-between px-2 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    activeView === 'database'
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-slate-700 hover:bg-neutral-50 hover:text-slate-900'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <FileSpreadsheet className="w-4 h-4 shrink-0" />
                    <span>데이터전체보기</span>
                  </span>
                  <span className="text-xs font-mono tabular-nums text-gray-600">{allDbRows.length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('relevance-crm')}
                  className={cn(
                    'w-full flex items-center justify-between px-2 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    activeView === 'relevance-crm'
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-slate-700 hover:bg-neutral-50 hover:text-slate-900'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Users className="w-4 h-4 shrink-0" />
                    <span>매장방문 블로거</span>
                  </span>
                  <span className="text-xs font-mono tabular-nums text-gray-600">{relevanceCustomers.length}</span>
                </button>
              </nav>
            </div>

            {/* Naver Index Section */}
            <div className="pt-4 border-t border-slate-100">
              <div className="px-3 mb-2 text-[13px] font-semibold text-gray-600">네이버 지수</div>
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => navigateTo('tracker')}
                  className={cn(
                    'w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    activeView === 'tracker'
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-slate-700 hover:bg-neutral-50 hover:text-slate-900'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <TrendingUp className="w-4 h-4 shrink-0" />
                    <span>키워드,연관검색어</span>
                  </span>
                  {rankSnapshots.length > 0 && (
                    <span className="text-xs font-mono tabular-nums text-gray-600">{rankSnapshots.length}</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('web-competitiveness')}
                  className={cn(
                    'w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    activeView === 'web-competitiveness'
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-slate-700 hover:bg-neutral-50 hover:text-slate-900'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Activity className="w-4 h-4 shrink-0" />
                    <span>블로그 지수순위</span>
                  </span>
                  {competitivenessSnapshots.length > 0 && (
                    <span className="text-xs font-mono tabular-nums text-brand-600">
                      {competitivenessSnapshots[0].overallScore}점
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('place-score')}
                  className={cn(
                    'w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    activeView === 'place-score'
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-slate-700 hover:bg-neutral-50 hover:text-slate-900'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span>플레이스순위</span>
                  </span>
                  {placeScoreSnapshots.length > 0 && (
                    <span className="text-xs font-mono tabular-nums text-brand-600">
                      {placeScoreSnapshots[0].overallScore}점
                    </span>
                  )}
                </button>
              </nav>
            </div>

            {/* Settings Section */}
            <div className="pt-4 border-t border-slate-100">
              <div className="px-3 mb-2 text-[13px] font-semibold text-gray-600">설정</div>
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowNaverApiModal(true);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <KeyRound className="w-4 h-4 shrink-0" />
                    <span>네이버 검색API</span>
                  </span>
                  <span
                    className={cn(
                      'text-xs font-medium',
                      !naverAdCredentials.customerId.trim() ||
                        !naverAdCredentials.accessLicense.trim() ||
                        !naverAdCredentials.secretKey.trim()
                        ? 'text-gray-600'
                        : !/^\d+$/.test(naverAdCredentials.customerId.trim()) || naverApiTestStatus === 'error'
                        ? 'text-rose-600'
                        : naverApiTestStatus === 'verified'
                        ? 'text-emerald-600'
                        : 'text-amber-600'
                    )}
                  >
                    {!naverAdCredentials.customerId.trim() ||
                    !naverAdCredentials.accessLicense.trim() ||
                    !naverAdCredentials.secretKey.trim()
                      ? '미설정'
                      : !/^\d+$/.test(naverAdCredentials.customerId.trim()) || naverApiTestStatus === 'error'
                      ? '연결 오류'
                      : naverApiTestStatus === 'verified'
                      ? '연동됨'
                      : '확인 중'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowStoreRelevanceModal(true);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Store className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>매장키워드 설정</span>
                  </span>
                  {storeKeyword.trim() && (
                    <span className="text-xs text-amber-700 font-medium">설정됨</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowEmailSettings(true);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Settings className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>메일 템플릿 설정</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Account & Gmail Auth Zone */}
        <div className="p-4 border-t border-slate-200 bg-white shrink-0">
          {user ? (
            <div className="space-y-2">
              <div
                className={cn(
                  'text-xs font-semibold flex items-center gap-1.5',
                  dbSyncError
                    ? 'text-rose-600'
                    : token
                    ? 'text-emerald-700'
                    : isAutoConnectingGmail || isLoggingIn
                    ? 'text-amber-700'
                    : 'text-emerald-700'
                )}
              >
                {dbSyncError ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>클라우드 동기화 오류</span>
                  </>
                ) : token ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Firebase · Gmail 연동 완료</span>
                  </>
                ) : isAutoConnectingGmail || isLoggingIn ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600 shrink-0" />
                    <span>Gmail 자동 연결 확인 중...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Firebase 클라우드 연동 완료</span>
                  </>
                )}
              </div>
              {dbSyncError && (
                <div className="text-[11px] text-rose-600 bg-rose-50 border border-rose-200 rounded-md px-2 py-1.5 break-all">
                  {dbSyncError}
                </div>
              )}
              <div className="text-xs font-semibold text-slate-900 truncate" title={user.email || ''}>
                {user.email || '연동된 계정'}
              </div>
              {!token && !isAutoConnectingGmail && (
                <button
                  type="button"
                  onClick={handleLogin}
                  disabled={isLoggingIn}
                  className="w-full h-8 px-3 bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  title="새 창이나 세션 만료로 끊긴 Gmail 실시간 연결을 즉시 복구합니다"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{isLoggingIn ? 'Gmail 연결 중...' : 'Gmail 실시간 연결'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="w-full h-8 px-3 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-medium rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>연동 해제</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-[13px] text-gray-600">클라우드 동기화 및 메일 발송</div>
              <button
                type="button"
                onClick={handleLogin}
                disabled={isLoggingIn}
                className="w-full h-9 px-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isLoggingIn ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>연동 중...</span>
                  </>
                ) : (
                  <>
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Google 로그인 (클라우드 · Gmail)</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on Left, Single Primary Action on Right */}
        <header className="h-16 shrink-0 bg-white border-b border-slate-200 sticky top-0 z-20 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="p-2 -ml-2 text-slate-600 hover:text-slate-900 lg:hidden cursor-pointer"
              aria-label="메뉴 열기"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="현재 위치" className="flex items-center gap-2.5 min-w-0">
              <span className="text-[21px] font-bold text-slate-900 tracking-tight truncate">
                {viewTitleMap[activeView]}
              </span>
              {activeView === 'tracker' && (
                <span className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full hidden sm:inline-flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-emerald-700" />
                  <span>네이버 키워드 자유 탐색</span>
                </span>
              )}
              {activeView === 'workspace' && keyword.trim() && (
                <span className="text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-1 rounded-md truncate max-w-[200px] hidden sm:inline">
                  {keyword}
                </span>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeView === 'tracker' && (
              <div className="hidden md:flex items-center gap-2 text-xs text-gray-600">
                <span className="inline-flex items-center gap-1 bg-slate-100 px-2.5 py-1 rounded-md text-slate-700 font-medium">
                  <Sparkles className="w-3.5 h-3.5 text-brand-600" />
                  <span>매장 제한 없이 쇼핑·뷰티·음식·여행 등 전 분야 인사이트 발굴</span>
                </span>
              </div>
            )}
          </div>
        </header>

        {/* Active View Viewport */}
        <main
          className={cn(
            'flex-1 min-h-0 w-full mx-auto',
            ['workspace', 'history', 'database', 'relevance-crm'].includes(activeView)
              ? 'max-w-[1536px] px-2.5 sm:px-4 lg:px-5.5'
              : 'max-w-[1440px] px-4 sm:px-6 lg:px-8',
            activeView === 'relevance-crm'
              ? 'pt-2.5 pb-2 flex flex-col overflow-hidden'
              : 'py-5'
          )}
        >
          {authReady &&
            !user &&
            activeView !== 'web-competitiveness' &&
            activeView !== 'place-score' && (
            <div className="shrink-0 mb-4 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-[13px] text-amber-900">
              <span>
                현재 <strong>Google 계정 미연동</strong> 상태입니다. 데이터를 클라우드에 실시간 저장하고 Gmail로 인플루언서를 섭외하려면 연동해주세요.
              </span>
              <button
                type="button"
                onClick={handleLogin}
                disabled={isLoggingIn}
                className="h-7 px-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {isLoggingIn ? '연동 중...' : 'Google 계정 로그인 (클라우드 · Gmail)'}
              </button>
            </div>
          )}

          {activeView === 'home' && (
            <HomeDashboard
              keyword={keyword}
              setKeyword={setKeyword}
              device={device}
              setDevice={setDevice}
              searchTab={searchTab}
              setSearchTab={setSearchTab}
              limit={limit}
              setLimit={setLimit}
              useAiAnalysis={useAiAnalysis}
              setUseAiAnalysis={setUseAiAnalysis}
              loading={loading}
              currentResults={results}
              searchHistory={searchHistory}
              savedSearchesList={integratedSearchOnlySessions}
              allDbRows={allDbRows}
              contactHistorySet={contactHistorySet}
              contactHistoryThreadIds={contactHistoryThreadIds}
              storeKeyword={storeKeyword}
              storePlaceUrls={storePlaceUrls}
              activeTemplateName={emailTemplates[activeTemplateIdx]?.name || '기본 템플릿'}
              emailTemplates={emailTemplates}
              user={user}
              token={token}
              isConnectingGmail={isLoggingIn || isAutoConnectingGmail}
              gmailSyncNonce={gmailSyncNonce}
              cachedGmailOutreachStats={cachedGmailOutreachStats}
              trackedKeywords={trackedKeywords}
              latestCompetitivenessScore={competitivenessSnapshots[0]?.overallScore ?? null}
              latestCompetitivenessGrade={competitivenessSnapshots[0]?.grade ?? null}
              latestPlaceScore={placeScoreSnapshots[0]?.overallScore ?? null}
              latestPlaceGrade={placeScoreSnapshots[0]?.grade ?? null}
              competitivenessConfig={competitivenessConfig}
              competitivenessSnapshots={competitivenessSnapshots}
              onAddTrackedKeyword={handleAddTrackedKeyword}
              onRemoveTrackedKeyword={handleRemoveTrackedKeyword}
              onStartNewSearch={executeSearchQuery}
              onLoadHistoryResults={handleLoadHistoryResults}
              onNavigateView={navigateTo}
              onOpenEmailSettings={() => setShowEmailSettings(true)}
              onConnectGmail={handleLogin}
              onGmailTokenExpired={handleGmailTokenExpired}
              onSaveGmailOutreachCache={(stats) => {
                if (user?.uid) {
                  saveGmailOutreachCacheToDb(user.uid, stats);
                }
              }}
              onOpenStoreRelevance={() => setShowStoreRelevanceModal(true)}
              onExportDbExcel={() => handleExportDbExcel()}
              userReadEmailSet={userReadEmailSet}
              onToggleReadStatus={handleToggleReadStatus}
            />
          )}

          {activeView === 'history' && (
            <HistoryView
              searchHistory={searchHistory}
              loading={loading}
              isItemSavedInDb={isItemSavedInDb}
              getItemEmailSentCount={getItemEmailSentCount}
              formatHistoryDateTime={formatHistoryDateTime}
              getGradeBadge={getGradeBadge}
              scoreWeights={scoreWeights}
              contactHistorySet={contactHistorySet}
              contactSentDateMap={contactSentDateMap}
              onLoadHistoryResults={handleLoadHistoryResults}
              onReSearchFromHistory={handleReSearchFromHistory}
              onQuickSaveHistoryToDb={handleQuickSaveHistoryToDb}
              onDeleteHistoryItem={handleDeleteHistoryItem}
              onClearAllHistory={handleClearAllHistory}
              onGoToNewSearch={() => navigateTo('workspace')}
              onOpenIndividualEmail={handleOpenIndividualModal}
              onExportHistoryExcel={handleExportHistoryExcel}
              onOpenTemplatePicker={handleOpenTemplatePicker}
              onBatchSendHistoryEmail={handleBatchSendEmail}
              isSendingBatch={isSendingBatch}
              batchProgress={batchProgress}
              activeTemplateName={emailTemplates[activeTemplateIdx]?.name || '기본 템플릿'}
              gmailRepliedEmailSet={gmailRepliedEmailSet}
              gmailBouncedEmailSet={gmailBouncedEmailSet}
              gmailBouncedReasonMap={gmailBouncedReasonMap}
              userReadEmailSet={userReadEmailSet}
              onToggleReadStatus={handleToggleReadStatus}
            />
          )}

          {activeView === 'database' && (
            <DatabaseView
              allDbRows={allDbRows}
              filteredDbRows={filteredDbRows}
              savedSearchesList={integratedDbSessions}
              isLoadingSearches={isLoadingSearches}
              dbViewMode={dbViewMode}
              setDbViewMode={setDbViewMode}
              dbSourceFilter={dbSourceFilter}
              setDbSourceFilter={setDbSourceFilter}
              dbSearchFilter={dbSearchFilter}
              setDbSearchFilter={setDbSearchFilter}
              dbGradeFilter={dbGradeFilter}
              setDbGradeFilter={setDbGradeFilter}
              selectedDbRowIds={selectedDbRowIds}
              contactHistorySet={contactHistorySet}
              contactSentDateMap={contactSentDateMap}
              formatDateTime={formatDateTime}
              getGradeBadge={getGradeBadge}
              onToggleSelectAllDbRows={handleToggleSelectAllDbRows}
              onToggleSelectDbRow={handleToggleSelectDbRow}
              onLoadSelectedDbRowsToMain={handleLoadSelectedDbRowsToMain}
              onLoadSavedSearch={handleLoadSavedSearch}
              onExportDbExcel={handleExportDbExcel}
              onDeleteDbRow={handleDeleteDbRow}
              onDeleteSavedSearch={handleDeleteSavedSearch}
              onClearAllDb={handleClearAllDb}
              onGoToNewSearch={() => navigateTo('workspace')}
            />
          )}

          {activeView === 'relevance-crm' && (
            <RelevanceCrmView
              customers={relevanceCustomers}
              contactHistoryRecords={contactHistoryRecords}
              outreachThreads={cachedGmailOutreachStats?.threads || []}
              dbRows={allDbRows}
              searchHistory={searchHistory}
              storeKeyword={storeKeyword}
              dbRowCount={allDbRows.length}
              isScanningDb={isScanningDbRelevance}
              scanProgress={scanDbProgress}
              getGradeBadge={getGradeBadge}
              formatDateTime={formatDateTime}
              onScanDbRelevance={handleScanDbForRelevance}
              onCreateManualCustomer={handleCreateManualRelevanceCustomer}
              onUpdateCustomer={handleUpdateRelevanceCustomer}
              onDeleteCustomer={handleDeleteRelevanceCustomer}
              onDeleteCustomersBatch={handleDeleteRelevanceCustomersBatch}
              onExportExcel={handleExportRelevanceExcel}
              onOpenIndividualEmail={(customer) =>
                handleOpenIndividualModal({
                  rank: 0,
                  username: customer.username,
                  blog_name: customer.blog_name,
                  url: customer.username ? `https://blog.naver.com/${customer.username}` : '',
                  author: customer.author,
                  title: '',
                  profile_text: '',
                  recent_posts: [],
                  contact: customer.email || '정보 없음',
                  category: customer.category,
                  update_date: '',
                  grade: customer.grade,
                  total_score: customer.total_score
                })
              }
              onRequestConfirm={requestConfirm}
              onApplySheetImport={handleApplyRelevanceSheetImport}
              attachedSheetBanner={attachedSheetBanner}
              onDismissAttachedBanner={() => setAttachedSheetBanner(null)}
            />
          )}

          {activeView === 'web-competitiveness' && (
            <WebCompetitivenessView
              user={user}
              isAutoSyncing={isAutoSyncingWcConfig}
              config={competitivenessConfig}
              snapshots={competitivenessSnapshots}
              storeKeywordSetting={storeKeyword}
              trackedKeywords={trackedKeywords}
              getGradeBadge={getGradeBadge}
              onChangeConfig={handleChangeCompetitivenessConfig}
              onSaveConfig={handleSaveCompetitivenessConfig}
              onSaveSnapshot={handleSaveCompetitivenessSnapshot}
              onDeleteSnapshot={handleDeleteCompetitivenessSnapshot}
              onFirebaseLogin={handleLogin}
              onShowNotice={showNotice}
            />
          )}

          {activeView === 'place-score' && (
            <PlaceScoreView
              user={user}
              isAutoSyncing={isAutoSyncingPlaceConfig}
              config={placeScoreConfig}
              snapshots={placeScoreSnapshots}
              storeKeywordSetting={storeKeyword}
              storePlaceUrlsSetting={storePlaceUrls}
              trackedKeywords={trackedKeywords}
              blogTargetKeywords={competitivenessConfig.targetKeywords}
              getGradeBadge={getGradeBadge}
              onChangeConfig={handleChangePlaceScoreConfig}
              onSaveConfig={handleSavePlaceScoreConfig}
              onSaveSnapshot={handleSavePlaceScoreSnapshot}
              onDeleteSnapshot={handleDeletePlaceScoreSnapshot}
              onFirebaseLogin={handleLogin}
              onShowNotice={showNotice}
              onRequestConfirm={requestConfirm}
            />
          )}

          {activeView === 'tracker' && (
            <RankTrackerView
              initialKeyword={keyword}
              initialTargetEntity=""
              rankSnapshots={rankSnapshots}
              searchHistory={searchHistory}
              trackedKeywords={trackedKeywords}
              naverAdCredentials={naverAdCredentials}
              onOpenNaverApiSettings={() => setShowNaverApiModal(true)}
              onSaveRankSnapshot={handleSaveRankSnapshot}
              onDeleteRankSnapshot={handleDeleteRankSnapshot}
              onAddTrackedKeyword={handleAddTrackedKeyword}
              onRunFullPipeline={(kw) => executeSearchQuery(kw, device, searchTab, limit, useAiAnalysis)}
            />
          )}

          {activeView === 'workspace' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col shadow-2xs">
                {/* 1. Header (Mirrors HistoryView Header) */}
                <div className="px-2.5 sm:px-3.5 py-3.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900">
                        로컬 맞춤형 키워드 검색 및 지수 분석
                      </h2>
                      {results.length > 0 && (
                        <span className="text-brand-600 font-mono tabular-nums font-bold text-sm">
                          ({results.length}건)
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] text-gray-600 mt-0.5 tabular-nums">
                      {results.length > 0 ? (
                        <>
                          총 {results.length}건 수집 완료 · S등급{' '}
                          <strong className="text-emerald-700 font-semibold">
                            {
                              results.filter(
                                (r) =>
                                  getWeightedScore(r.exposure_score, r.suitability_score, r.quality_score, scoreWeights)
                                    .grade.startsWith('S')
                              ).length
                            }
                            명
                          </strong>
                          {' '}· A등급{' '}
                          <strong className="text-brand-700 font-semibold">
                            {
                              results.filter(
                                (r) =>
                                  getWeightedScore(r.exposure_score, r.suitability_score, r.quality_score, scoreWeights)
                                    .grade.startsWith('A')
                              ).length
                            }
                            명
                          </strong>
                          {' '}· B/C등급{' '}
                          <span>
                            {
                              results.filter(
                                (r) =>
                                  !['S', 'A'].some((g) =>
                                    getWeightedScore(r.exposure_score, r.suitability_score, r.quality_score, scoreWeights)
                                      .grade.startsWith(g)
                                  )
                              ).length
                            }
                            명
                          </span>
                        </>
                      ) : (
                        '네이버 블로그 검색 상위 노출 순위, 로컬 적합도, 정성 퀄리티 100점 지수 분석 및 섭외'
                      )}
                    </p>
                  </div>

                  {/* Actions Bar (Top Right) */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleSaveToDb}
                      disabled={results.length === 0 || isSavingDb}
                      className="h-8.5 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed border border-transparent text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {isSavingDb ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>검색내용 저장</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenTemplatePicker}
                      title={`공통 기본 메일 템플릿(초기값): ${emailTemplates[activeTemplateIdx]?.name || '기본 템플릿'} (클릭하여 공통 초기값 선택 및 확인)`}
                      className="h-8.5 px-3 bg-white hover:bg-brand-50 text-slate-700 hover:text-brand-700 border border-slate-300 hover:border-brand-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 max-w-full sm:max-w-[260px]"
                    >
                      <Mail className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                      <span className="truncate">
                        공통 템플릿: {emailTemplates[activeTemplateIdx]?.name || '기본 템플릿'}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBatchSendEmail()}
                      disabled={results.length === 0 || isSendingBatch}
                      className="h-8.5 px-3 bg-brand-600 hover:bg-brand-700 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed border border-transparent text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {isSendingBatch ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>
                            발송 중 ({batchProgress.current}/{batchProgress.total})
                          </span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>전체 메일 발송 ({results.length}건)</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleExportExcel}
                      disabled={results.length === 0}
                      className="h-8.5 px-3 bg-transparent hover:bg-gray-50 disabled:bg-transparent text-gray-600 hover:text-gray-900 border border-gray-600 hover:border-gray-900 disabled:border-gray-300 disabled:text-gray-400 disabled:cursor-not-allowed text-xs font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>엑셀 다운로드 (.xlsx)</span>
                    </button>
                  </div>
                </div>

                {/* 2. Compact Search & Controls Bar (Mirrors HistoryView Filter Bar) */}
                <form
                  onSubmit={handleSearch}
                  className="px-2.5 sm:px-3.5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5"
                >
                  {/* Left: Keyword Search Input + 수집 수량 + Button */}
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 w-full min-w-0 sm:min-w-[280px]">
                    <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[180px]">
                      <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={keyword}
                        onChange={(e) => setKeyword(e.target.value)}
                        placeholder="검색할 키워드를 입력하세요 (예: 강남역 맛집, 성수동 카페)"
                        className="w-full h-9 sm:h-8.5 pl-9 pr-3 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-colors font-medium"
                        required
                      />
                    </div>
                    {/* 수집 수량 (키워드 입력칸과 분석 및 진단 시작 버튼 사이) */}
                    <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium whitespace-nowrap shrink-0 text-xs">
                      <span>수집 수량:</span>
                      <input
                        type="number"
                        min="1"
                        max="1000"
                        value={limit}
                        onChange={(e) => setLimit(Number(e.target.value))}
                        className="w-16 h-9 sm:h-8.5 px-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-500 text-xs font-semibold text-slate-800 text-center tabular-nums"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={loading}
                      className="h-9 sm:h-8.5 px-3.5 sm:px-4 flex-1 sm:flex-none justify-center bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>분석 중...</span>
                        </>
                      ) : (
                        <>
                          <Search className="w-3.5 h-3.5" />
                          <span>분석 및 진단 시작</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Right: Compact Controls (AI, Segmented Criteria, Quick Nav) */}
                  <div className="flex flex-wrap items-center gap-2.5 text-xs w-full sm:w-auto">

                    {/* AI 심층분석 + 상세보기 */}
                    <div className="inline-flex items-center gap-1.5">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={useAiAnalysis}
                          onChange={(e) => setUseAiAnalysis(e.target.checked)}
                          className="w-3.5 h-3.5 accent-brand-600 rounded cursor-pointer"
                        />
                        <span className="font-semibold text-slate-700">AI 심층분석</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowScoreCalcModal(true)}
                        className="h-6 px-1.5 text-[11px] font-semibold text-brand-700 hover:text-brand-800 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded transition-colors inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                        title="지수 분석 계산법 및 가중치 비율 설정"
                      >
                        <SlidersHorizontal className="w-2.5 h-2.5 text-brand-600" />
                        <span>상세보기</span>
                      </button>
                    </div>

                    <div className="h-4 w-px bg-slate-300 hidden sm:block" />

                    {/* 검색 기준 (Segmented tabs exactly like HistoryView) */}
                    <div className="flex items-center gap-0.5 p-0.5 bg-neutral-200/80 rounded-md">
                      {[
                        { key: 'PC', label: 'PC 기준', tab: '통합검색' as const, dev: 'PC' as const },
                        { key: 'VIEW', label: 'VIEW 탭', tab: 'VIEW' as const, dev: 'PC' as const },
                        { key: 'Mobile', label: '모바일 기준', tab: '통합검색' as const, dev: 'Mobile' as const }
                      ].map((t) => {
                        const isSelected =
                          t.key === 'VIEW'
                            ? searchTab === 'VIEW'
                            : searchTab === '통합검색' && device === t.dev;
                        return (
                          <button
                            key={t.key}
                            type="button"
                            onClick={() => {
                              setSearchTab(t.tab);
                              setDevice(t.dev);
                            }}
                            className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                              isSelected
                                ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {t.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="h-4 w-px bg-slate-300 hidden sm:block" />

                    {/* Quick Navigation Badges */}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => navigateTo('history')}
                        className="inline-flex items-center gap-1 h-7 px-2 bg-white hover:bg-neutral-100 border border-slate-300 text-slate-700 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        title="이전 검사 기록 이동"
                      >
                        <History className="w-3 h-3 text-brand-600" />
                        <span>이전 기록</span>
                        <span className="font-mono tabular-nums text-gray-600">{searchHistory.length}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateTo('database')}
                        className="inline-flex items-center gap-1 h-7 px-2 bg-white hover:bg-neutral-100 border border-slate-300 text-slate-700 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        title="DB 원장 데이터 이동"
                      >
                        <FileSpreadsheet className="w-3 h-3 text-emerald-600" />
                        <span>DB 원장</span>
                        <span className="font-mono tabular-nums text-gray-600">{allDbRows.length}행</span>
                      </button>
                    </div>
                  </div>
                </form>

                {error && (
                  <div className="mx-5 my-2.5 p-2.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-medium">
                    {error}
                  </div>
                )}

                {/* 3. Table Container (Taking majority of viewport height) */}
                <div className="overflow-auto custom-scrollbar max-h-[calc(100vh-210px)] flex-1 min-h-[460px]">
                  <table className="w-full text-left text-xs whitespace-nowrap relative border-collapse text-gray-700">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-800 sticky top-0 z-20 font-bold">
                      <tr>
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
                      {results.length === 0 ? (
                        <tr>
                          <td colSpan={23} className="px-4 py-16 text-center text-gray-600">
                            {loading ? (
                              <div className="flex flex-col items-center justify-center gap-3">
                                <Loader2 className="w-8 h-8 animate-spin text-brand-600" />
                                <span className="font-medium text-gray-600 text-xs sm:text-[13px]">
                                  블로그 크롤링 및 100점 만점 AI로 블로그 지수를 심층 분석 중입니다...
                                </span>
                              </div>
                            ) : (
                              <div className="flex flex-col items-center justify-center gap-2 text-gray-600">
                                <Award className="w-9 h-9 stroke-1 text-slate-300" />
                                <span className="font-medium text-gray-600 text-xs sm:text-[13px]">
                                  검색 키워드를 입력하고 파이프라인 분석을 시작하세요.
                                </span>
                              </div>
                            )}
                          </td>
                        </tr>
                      ) : (
                        results.map((r, idx) => {
                          const weighted = getWeightedScore(
                            r.exposure_score,
                            r.suitability_score,
                            r.quality_score,
                            scoreWeights
                          );
                          return (
                            <tr key={idx} className="hover:bg-neutral-50 transition-colors">
                              <td className="px-3 py-2 font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
                                {formatTimeOnly(r.search_datetime || workspaceSearchDatetime)}
                              </td>

                              <td className="px-3 py-2 border-r border-slate-100 font-semibold text-slate-900">
                                {r.search_keyword || keyword || '-'}
                              </td>

                              <td className="px-2.5 py-2 text-center font-mono tabular-nums border-r border-slate-100 font-bold text-slate-900">
                                #{r.rank}
                              </td>

                              <td className="px-3 py-2 text-center border-r border-slate-100">
                                {getGradeBadge(weighted.grade)}
                              </td>

                              <td className="px-3 py-2 border-r border-slate-100 text-gray-700 font-medium">
                                {r.category}
                              </td>

                              <td className="px-3 py-2 text-right font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
                                {r.followers || '0'}
                              </td>

                              <td className="px-3 py-2 text-right font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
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
                                  <button
                                    type="button"
                                    onClick={() => handleOpenIndividualModal(r)}
                                    className="px-2 py-0.5 bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-semibold rounded transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
                                    title={`${r.author || r.blog_name}님에게 1:1 맞춤 초대장 발송 (개별 내용 변경 가능)`}
                                  >
                                    <Send className="w-2.5 h-2.5" />
                                    <span>1:1 맞춤</span>
                                  </button>
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-center border-r border-slate-100">
                                {(() => {
                                  const uKey = (r.username || '').trim().toLowerCase();
                                  const cKey = (r.contact && r.contact.includes('@') ? r.contact : '').trim().toLowerCase();
                                  const hasContactHistory =
                                    contactHistorySet.has(r.username) ||
                                    (r.contact && contactHistorySet.has(r.contact)) ||
                                    Boolean(r.is_sent || r.sent_date);
                                  const rawSentDate =
                                    r.sent_date ||
                                    (uKey ? contactSentDateMap.get(uKey) : null) ||
                                    (cKey ? contactSentDateMap.get(cKey) : null) ||
                                    null;
                                  const formattedSentDate = formatSentDateDisplay(rawSentDate);

                                  return hasContactHistory ? (
                                    <div className="flex flex-col items-center justify-center">
                                      <span className="text-emerald-700 font-semibold leading-tight">기록있음</span>
                                      {formattedSentDate ? (
                                        <span
                                          className="text-[11px] font-mono font-medium text-emerald-800 leading-tight tabular-nums mt-0.5"
                                          title={`보낸 날짜: ${rawSentDate}`}
                                        >
                                          {formattedSentDate}
                                        </span>
                                      ) : null}
                                    </div>
                                  ) : (
                                    <span className="text-gray-600 font-semibold">NEW</span>
                                  );
                                })()}
                              </td>

                              <td className="px-3 py-2 border-r border-slate-100">
                                {r.isLoadingRelevance ? (
                                  <div className="flex items-center gap-1 text-xs text-gray-700 font-medium">
                                    <Loader2 className="w-3 h-3 animate-spin" /> 검색 중...
                                  </div>
                                ) : r.relevance_links && r.relevance_links.length > 0 ? (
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
                                  <span className="text-gray-600 font-medium">
                                    {storeKeyword ? '연관글 없음' : '-'}
                                  </span>
                                )}
                              </td>

                              <td className="px-3 py-2 text-right border-r border-slate-100 font-mono tabular-nums">
                                <div className="font-bold text-slate-900">{weighted.total}점</div>
                                <div className="text-[11px] text-gray-600 font-medium font-mono">
                                  {weighted.exp}+{weighted.suit}+{weighted.qual}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
                                {weighted.exp} / {scoreWeights.rank}
                              </td>

                              <td className="px-2.5 py-2 text-right font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
                                {weighted.suit} / {scoreWeights.suitability}
                              </td>

                              <td className="px-2.5 py-2 text-right font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
                                {weighted.qual} / {scoreWeights.quality}
                              </td>

                              <td className="px-3.5 py-2 border-r border-slate-100 whitespace-normal min-w-[240px]">
                                <p className="leading-relaxed text-[11.5px] text-gray-800 font-medium">
                                  {r.ai_opinion || r.final_comment || '-'}
                                </p>
                              </td>

                              <td className="px-3 py-2 font-mono tabular-nums border-r border-slate-100 text-gray-700 font-medium">
                                {r.update_date}
                              </td>

                              <td className="px-3 py-2 text-center border-r border-slate-100">
                                <a
                                  href={r.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex p-1 bg-neutral-100 text-gray-700 hover:text-brand-600 hover:bg-brand-50 rounded transition-colors"
                                  title="블로그 방문"
                                >
                                  <LinkIcon className="w-3.5 h-3.5" />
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
                                    contactHistorySet.has(r.username) ||
                                    (r.contact && contactHistorySet.has(r.contact)) ||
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
                                          if (!hasReplied && primaryKey) {
                                            handleToggleReadStatus(primaryKey);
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
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Email Settings Modal */}
      {showEmailSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh] border border-slate-200">
            <div className="flex items-center justify-between p-5 border-b border-slate-200">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Mail className="w-5 h-5 text-brand-600" />
                <span>자동 메일 발송 설정</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowEmailSettings(false)}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto custom-scrollbar flex flex-col gap-5">
              {saveSuccessToast && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>템플릿 설정이 완료되었습니다.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSaveSuccessToast(false)}
                    className="text-emerald-600 hover:text-emerald-800 p-0.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-2">발신자 메일 주소 (Gmail 연동)</label>
                <div className="flex gap-2 mb-2">
                  <input
                    type="email"
                    value={senderEmail}
                    onChange={(e) => setSenderEmail(e.target.value)}
                    readOnly={!!user}
                    className="flex-1 px-4 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600 font-medium text-sm text-slate-800"
                    placeholder="예: cellclinic1580@gmail.com"
                  />
                  {user ? (
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex items-center justify-center gap-2 px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors border border-slate-300 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>연동 해제</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleLogin}
                      disabled={isLoggingIn}
                      className="flex items-center justify-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-400 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {isLoggingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
                      <span>Gmail 연동하기</span>
                    </button>
                  )}
                </div>
                {user ? (
                  <p className="text-xs text-emerald-700 font-medium flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{user.email} 계정으로 정상 연동되었습니다.</span>
                  </p>
                ) : (
                  <p className="text-[13px] text-gray-600">발송 시 해당 계정의 구글 로그인이 필요합니다.</p>
                )}
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-brand-600" />
                    <span>대량 발송 시간 텀(딜레이 간격) 설정</span>
                  </label>
                  <span className="text-xs font-bold text-brand-700 bg-brand-50 border border-brand-200 px-2 py-0.5 rounded-md">
                    현재: {batchSendIntervalSec}초 간격
                  </span>
                </div>
                <p className="text-xs text-gray-600 leading-relaxed">
                  구글(Gmail)은 짧은 시간에 50통 이상의 메일을 일시에 연속 발송하면 스팸 봇으로 감지하여 &apos;발송 한도 초과&apos; 반송 오류를 발생시킵니다. 메일 1건 발송 후 다음 메일까지의 시간 텀을 두어 안전하게 발송하세요.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {[
                    { sec: 1, label: '1초 (빠름)' },
                    { sec: 2, label: '2초 (보통)' },
                    { sec: 3, label: '3초 (권장·안전)' },
                    { sec: 5, label: '5초 (대량 추천)' },
                    { sec: 10, label: '10초 (최대 분산)' }
                  ].map((opt) => (
                    <button
                      key={opt.sec}
                      type="button"
                      onClick={() => {
                        setBatchSendIntervalSec(opt.sec);
                        try {
                          localStorage.setItem('blogger_batch_send_interval_sec', String(opt.sec));
                        } catch {}
                      }}
                      className={cn(
                        'px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer',
                        batchSendIntervalSec === opt.sec
                          ? 'bg-brand-600 text-white border-brand-600 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-neutral-50'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100">
                <label className="block text-sm font-semibold text-slate-800 mb-2">테스트 메일 발송</label>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    className="flex-1 px-4 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600 text-sm text-slate-800"
                    placeholder="테스트로 받아볼 이메일 주소 입력"
                  />
                  <button
                    type="button"
                    onClick={handleTestEmail}
                    disabled={isSendingTest || !user || !testEmail}
                    className="flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {isSendingTest ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span>테스트 발송</span>
                  </button>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-brand-600" />
                    <span>초대장 템플릿 선택 및 관리 (총 {emailTemplates.length}개)</span>
                  </label>
                  <span className="text-[13px] text-gray-600">클릭하여 선택 및 편집</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
                  {emailTemplates.map((tpl: any, idx: number) => (
                    <button
                      key={tpl.id || idx}
                      type="button"
                      onClick={() => handleSelectTemplate(idx)}
                      className={cn(
                        'px-3 py-2 text-xs font-semibold rounded-lg border transition-colors text-left flex items-center justify-between gap-1.5 cursor-pointer',
                        activeTemplateIdx === idx
                          ? 'bg-brand-600 border-brand-600 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-neutral-50'
                      )}
                    >
                      <span className="truncate">{tpl.name}</span>
                      {activeTemplateIdx === idx && <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-white" />}
                    </button>
                  ))}
                </div>

                <div className="mb-4 p-3 bg-white border border-slate-200 rounded-lg">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">선택한 템플릿 이름</label>
                  <input
                    type="text"
                    value={templateNameInput}
                    onChange={(e) => {
                      setTemplateNameInput(e.target.value);
                      const updated = [...emailTemplates];
                      updated[activeTemplateIdx].name = e.target.value;
                      setEmailTemplates(updated);
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600 text-xs font-semibold text-slate-800"
                    placeholder="템플릿 이름을 입력하세요"
                  />
                </div>

                <div className="p-3 bg-brand-50/60 border border-brand-200 rounded-lg mb-3 text-xs">
                  <p className="font-semibold text-brand-900 mb-1.5">자동 치환 태그 (클릭 시 본문에 추가)</p>
                  <div className="flex flex-wrap gap-1.5">
                    {['{닉네임}', '{블로그명}', '{아이디}', '{키워드}'].map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setEmailContent((prev: string) => `${prev} ${tag}`)}
                        className="px-2.5 py-1 bg-white hover:bg-brand-100 text-brand-800 border border-brand-200 rounded-md font-semibold transition-colors cursor-pointer"
                      >
                        + {tag}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block text-sm font-semibold text-slate-800 mb-1.5">초대장 메일 제목</label>
                <input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => {
                    setEmailSubject(e.target.value);
                    const updated = [...emailTemplates];
                    updated[activeTemplateIdx].subject = e.target.value;
                    setEmailTemplates(updated);
                  }}
                  className="w-full px-4 py-2.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600 font-medium text-slate-800 text-sm"
                  placeholder="메일 제목을 입력해주세요"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">초대장 본문 내용</label>
                <textarea
                  value={emailContent}
                  onChange={(e) => {
                    setEmailContent(e.target.value);
                    const updated = [...emailTemplates];
                    updated[activeTemplateIdx].content = e.target.value;
                    setEmailTemplates(updated);
                  }}
                  className="w-full px-4 py-3 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600 text-sm text-slate-800 h-60 resize-none custom-scrollbar"
                  placeholder="블로거에게 보낼 초대장 내용을 입력해주세요."
                />
              </div>
            </div>

            <div className="p-5 border-t border-slate-200 bg-white flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowEmailSettings(false)}
                className="px-5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-neutral-50 transition-colors cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleSaveEmailSettings}
                disabled={isSavingEmailSettings}
                className="px-5 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:bg-brand-400 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                {isSavingEmailSettings ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>{isSavingEmailSettings ? '저장 중...' : '템플릿 설정 저장하기'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1:1 Individual Email Modal */}
      {selectedBlogger && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh] border border-slate-200">
            <div className="flex items-center justify-between p-5 border-b border-slate-200">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Send className="w-5 h-5 text-brand-600" />
                <span>1:1 맞춤 초대장 메일 발송</span>
              </h2>
              <button
                type="button"
                onClick={() => setSelectedBlogger(null)}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto custom-scrollbar flex flex-col gap-5">
              <div className="p-4 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-[13px]">
                <div>
                  <span className="text-gray-600 font-medium">수신 대상: </span>
                  <span className="font-bold text-slate-900 text-sm">
                    {selectedBlogger.author || selectedBlogger.blog_name}
                  </span>
                  <span className="text-gray-600 ml-1">({selectedBlogger.blog_name})</span>
                </div>
                <div className="flex items-center gap-2">
                  {getGradeBadge(selectedBlogger.grade)}
                  <span className="text-gray-600 font-mono">ID: {selectedBlogger.username}</span>
                </div>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-slate-800">
                      1:1 맞춤 적용 템플릿
                    </label>
                    <span className="text-[11px] text-gray-500">
                      (공통 기본값: {emailTemplates[activeTemplateIdx]?.name || '기본'})
                    </span>
                  </div>
                  {individualTemplateIdx !== activeTemplateIdx && (
                    <button
                      type="button"
                      onClick={() => {
                        setIndividualTemplateIdx(activeTemplateIdx);
                        const baseTpl = emailTemplates[activeTemplateIdx] || emailTemplates[0];
                        const activeKw = selectedBlogger.search_keyword || keyword;
                        setIndividualSubject(replaceTemplateVars(baseTpl.subject, selectedBlogger, activeKw));
                        setIndividualContent(replaceTemplateVars(baseTpl.content, selectedBlogger, activeKw));
                      }}
                      className="text-[11px] text-brand-700 hover:text-brand-800 hover:underline font-semibold cursor-pointer"
                    >
                      공통 기본 템플릿으로 되돌리기
                    </button>
                  )}
                </div>
                <select
                  value={individualTemplateIdx}
                  onChange={(e) => {
                    const nextIdx = Number(e.target.value);
                    const tpl = emailTemplates[nextIdx];
                    if (!tpl) return;
                    setIndividualTemplateIdx(nextIdx);
                    const activeKw = selectedBlogger.search_keyword || keyword;
                    setIndividualSubject(replaceTemplateVars(tpl.subject, selectedBlogger, activeKw));
                    setIndividualContent(replaceTemplateVars(tpl.content, selectedBlogger, activeKw));
                  }}
                  className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:border-brand-600 cursor-pointer"
                >
                  {emailTemplates.map((tpl, idx) => (
                    <option key={tpl.id || idx} value={idx}>
                      {idx + 1}. {tpl.name} {idx === activeTemplateIdx ? '(공통 기본값)' : ''}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-gray-600">
                  💡 이 모달에서 템플릿을 변경하거나 내용을 수정해도 <strong className="text-slate-700">공통 기본 템플릿은 변경되지 않으며</strong>, 오직 이 블로거에게만 맞춤 적용됩니다.
                </p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">수신 메일 주소</label>
                <input
                  type="email"
                  value={individualRecipient}
                  onChange={(e) => setIndividualRecipient(e.target.value)}
                  className="w-full px-4 py-2.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600 text-sm text-slate-800"
                  placeholder="수신자 이메일 주소"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-semibold text-slate-800">초대장 제목</label>
                  <span className="text-[11px] text-gray-500">개별 편집 가능</span>
                </div>
                <input
                  type="text"
                  value={individualSubject}
                  onChange={(e) => setIndividualSubject(e.target.value)}
                  className="w-full px-4 py-2.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600 text-sm text-slate-800"
                  placeholder="메일 제목"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                  <label className="block text-sm font-semibold text-slate-800">초대장 본문 내용</label>
                  <div className="flex items-center gap-1 text-[11px]">
                    <span className="text-gray-500 mr-0.5">치환태그 삽입:</span>
                    <button
                      type="button"
                      onClick={() => setIndividualContent((prev) => prev + '{닉네임}')}
                      className="px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-200 font-mono transition-colors cursor-pointer"
                    >
                      +{'{닉네임}'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIndividualContent((prev) => prev + '{블로그명}')}
                      className="px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-200 font-mono transition-colors cursor-pointer"
                    >
                      +{'{블로그명}'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIndividualContent((prev) => prev + '{아이디}')}
                      className="px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-200 font-mono transition-colors cursor-pointer"
                    >
                      +{'{아이디}'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIndividualContent((prev) => prev + '{키워드}')}
                      className="px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-200 font-mono transition-colors cursor-pointer"
                    >
                      +{'{키워드}'}
                    </button>
                  </div>
                </div>
                <textarea
                  value={individualContent}
                  onChange={(e) => setIndividualContent(e.target.value)}
                  className="w-full px-4 py-3 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-brand-600 text-sm text-slate-800 h-60 resize-none custom-scrollbar"
                  placeholder="초대장 본문"
                />
              </div>
            </div>

            <div className="p-5 border-t border-slate-200 bg-white flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setSelectedBlogger(null)}
                className="px-5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-neutral-50 transition-colors cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleSendIndividualEmail}
                disabled={isSendingIndividual || !user}
                className="px-5 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 disabled:bg-slate-300 transition-colors flex items-center gap-2 cursor-pointer"
              >
                {isSendingIndividual ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{user ? '1:1 초대장 메일 발송하기' : 'Gmail 로그인 필요'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Mail Template Preview & Selector Popup Modal */}
      {showTemplatePickerModal && (() => {
        const previewTpl = emailTemplates[draftTemplateIdx] || emailTemplates[0];
        const isCurrentActive = draftTemplateIdx === activeTemplateIdx;
        return (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setShowTemplatePickerModal(false)}
          >
            <div
              className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh] border border-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                    <Mail className="w-5 h-5 text-brand-600 shrink-0" />
                    <span>공통 기본 메일 템플릿(초기값) 선택 및 설정</span>
                  </h2>
                  <p className="text-xs sm:text-[13px] text-gray-600 mt-1">
                    메일 발송 시 공통으로 적용될 초기값 템플릿을 선택합니다. 개별 대상은 표의 &apos;1:1 맞춤&apos; 버튼에서 다른 내용으로 자유롭게 변경하여 발송할 수 있습니다.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTemplatePickerModal(false)}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer shrink-0"
                  aria-label="닫기"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 overflow-y-auto custom-scrollbar space-y-4">
                {/* Template Selector Dropdown */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="quick-template-select"
                      className="text-xs sm:text-sm font-semibold text-slate-800"
                    >
                      메일 템플릿 선택 (총 {emailTemplates.length}개)
                    </label>
                    <span
                      className={cn(
                        'text-xs font-semibold px-2 py-0.5 rounded-md border',
                        isCurrentActive
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                      )}
                    >
                      {isCurrentActive ? '현재 적용 중인 템플릿' : '변경 미리보기 중'}
                    </span>
                  </div>
                  <select
                    id="quick-template-select"
                    value={draftTemplateIdx}
                    onChange={(e) => setDraftTemplateIdx(Number(e.target.value))}
                    className="w-full h-10 px-3.5 bg-white border border-slate-300 rounded-lg text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600 cursor-pointer"
                  >
                    {emailTemplates.map((tpl, idx) => (
                      <option key={tpl.id || idx} value={idx}>
                        {idx + 1}. {tpl.name}
                        {idx === activeTemplateIdx ? ' (현재 적용됨)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Selected Template Preview */}
                {previewTpl && (
                  <div className="space-y-3 pt-1">
                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                      <div className="text-xs font-semibold text-gray-600">메일 제목</div>
                      <div className="text-sm font-semibold text-slate-900 leading-snug break-words">
                        {previewTpl.subject || '(제목 없음)'}
                      </div>
                    </div>

                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-gray-600">메일 본문 내용</span>
                        <span className="text-[11px] text-gray-600">
                          발송 시 {'{닉네임}'}, {'{블로그명}'}, {'{아이디}'}, {'{키워드}'} 자동 치환
                        </span>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-lg p-3.5 text-[13px] text-slate-800 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto custom-scrollbar">
                        {previewTpl.content || '(본문 내용 없음)'}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    handleSelectTemplate(draftTemplateIdx);
                    setShowTemplatePickerModal(false);
                    setShowEmailSettings(true);
                  }}
                  className="px-3.5 py-2 text-xs font-semibold text-gray-700 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>템플릿 내용 편집</span>
                </button>
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setShowTemplatePickerModal(false)}
                    className="px-4 py-2 text-xs font-semibold text-gray-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    닫기
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPickedTemplate(draftTemplateIdx)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isCurrentActive ? '현재 공통 템플릿 유지' : '이 템플릿을 공통 초기값으로 적용'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Floating Progress Toast for Batch Email Sending */}
      {toastInfo.show && (
        <div className="fixed bottom-6 right-6 z-50 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg p-4">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-2.5">
              {toastInfo.status === 'sending' ? (
                <Loader2 className="w-5 h-5 text-brand-600 animate-spin shrink-0" />
              ) : toastInfo.status === 'completed' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              )}
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  {toastInfo.status === 'sending' && '전체 이메일 발송 진행 중'}
                  {toastInfo.status === 'completed' && '전체 메일 발송 완료'}
                  {toastInfo.status === 'failed' && '메일 발송 완료 (일부 오류)'}
                </h4>
                <p className="text-[13px] text-gray-600 font-mono tabular-nums">
                  {toastInfo.status === 'sending'
                    ? `${toastInfo.current} / ${toastInfo.total}건 (${Math.round(
                        (toastInfo.current / Math.max(toastInfo.total, 1)) * 100
                      )}%)`
                    : `성공 ${toastInfo.successCount}건 · 실패 ${toastInfo.failCount}건`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setToastInfo((prev) => ({ ...prev, show: false }))}
              className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="w-full bg-neutral-100 h-2 rounded-full overflow-hidden mb-3">
            <div
              className={`h-full transition-all duration-300 ${
                toastInfo.status === 'sending'
                  ? 'bg-brand-600'
                  : toastInfo.status === 'completed'
                  ? 'bg-emerald-500'
                  : 'bg-amber-500'
              }`}
              style={{
                width: `${Math.min(100, Math.max(0, (toastInfo.current / Math.max(toastInfo.total, 1)) * 100))}%`
              }}
            />
          </div>

          {toastInfo.status === 'sending' && (
            <div className="space-y-2 mt-2">
              <div className="text-[12px] text-gray-700 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-semibold text-brand-700 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-brand-600" />
                    <span>발송 간격 {batchSendIntervalSec}초 적용 중</span>
                  </span>
                  {toastInfo.waitingCountdown ? (
                    <span className="text-amber-700 font-bold bg-amber-100/70 border border-amber-300 px-1.5 py-0.5 rounded text-[11px] animate-pulse">
                      대기 중 ({toastInfo.waitingCountdown}초)
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded text-[11px]">
                      전송 중
                    </span>
                  )}
                </div>
                <div className="truncate text-slate-800 text-[11px]">
                  {toastInfo.currentTarget}
                </div>
              </div>
              <div className="flex justify-end pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    cancelBatchSendRef.current = true;
                  }}
                  className="px-2.5 py-1 text-xs font-semibold text-rose-700 hover:text-white bg-rose-50 hover:bg-rose-600 border border-rose-200 hover:border-rose-600 rounded-md transition-colors cursor-pointer"
                >
                  발송 중단하기
                </button>
              </div>
            </div>
          )}

          {toastInfo.status !== 'sending' && (
            <div className="flex items-center justify-between text-xs pt-1">
              <span className="font-medium text-slate-700">
                {toastInfo.failCount === 0
                  ? '모든 메일이 발송 완료되었습니다.'
                  : `오류 사유: ${toastInfo.lastError || '수신처 권한 확인'}`}
              </span>
              <button
                type="button"
                onClick={() => setToastInfo((prev) => ({ ...prev, show: false }))}
                className="text-brand-600 font-semibold hover:underline ml-2 cursor-pointer shrink-0"
              >
                닫기
              </button>
            </div>
          )}
        </div>
      )}

      {/* Notice Modal */}
      {noticeModal && noticeModal.show && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              {noticeModal.type === 'success' ? (
                <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
              ) : noticeModal.type === 'error' ? (
                <div className="p-2 bg-rose-50 text-rose-600 rounded-lg shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
              ) : (
                <div className="p-2 bg-brand-50 text-brand-600 rounded-lg shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-bold text-slate-900">{noticeModal.title}</h3>
                <p className="text-sm text-gray-700 mt-1 whitespace-pre-line leading-relaxed">{noticeModal.message}</p>
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setNoticeModal(null)}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg transition-colors cursor-pointer"
              >
                확인
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Universal Confirm Modal (실수 방지 삭제 재확인 모달) */}
      {confirmModal && confirmModal.show && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="p-2.5 bg-rose-50 text-rose-600 rounded-xl shrink-0 border border-rose-100">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {confirmModal.title || '정말로 삭제하시겠습니까?'}
                </h3>
                <p className="text-[13px] sm:text-sm text-gray-700 mt-1.5 whitespace-pre-line leading-relaxed">
                  {confirmModal.message}
                </p>
                <p className="text-xs text-rose-600 font-medium mt-2">
                  * 실수로 삭제하는 것을 방지하기 위한 확인 절차입니다. 삭제 후에는 복구할 수 없습니다.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg border border-slate-300 transition-colors cursor-pointer"
              >
                {confirmModal.cancelText || '취소'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmModal.onConfirm;
                  setConfirmModal(null);
                  try {
                    await fn();
                  } catch (err: any) {
                    console.error('Confirm action error:', err);
                  }
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{confirmModal.confirmText || '삭제하기'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Store Relevance Modal */}
      {showStoreRelevanceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Store className="w-5 h-5 text-amber-600" />
                <h2 className="text-lg font-bold text-slate-900">매장키워드 설정</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowStoreRelevanceModal(false)}
                className="p-1.5 text-slate-400 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-gray-700 leading-relaxed">
              매장 이름이나 브랜드를 입력하면 연관 포스팅을 찾고 블로그 전체 글 수를 집계합니다. 각 매장의 <strong>네이버 플레이스 주소</strong>를 함께 등록하면 지도에 표시되는 리뷰 수(방문자·블로그 리뷰)도 분리해 조회합니다.
            </p>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-semibold text-slate-700">매장 / 브랜드명 (여러 개 입력 가능)</label>
                <span className="text-xs text-amber-700 font-medium">쉼표(,) 또는 줄바꿈 구분</span>
              </div>
              <textarea
                rows={3}
                value={storeKeyword}
                onChange={(e) => setStoreKeyword(e.target.value)}
                placeholder="예: 세레니끄방배, 세레니끄산본"
                className="w-full px-4 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:border-amber-600 text-sm text-slate-800 placeholder:text-gray-500 resize-none"
              />
            </div>

            <div className="pt-1 border-t border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700">
                  <MapPin className="w-4 h-4 text-brand-600" />
                  <span>네이버 플레이스 주소 연동</span>
                </label>
                <span className="text-xs text-gray-600">m.place.naver.com / map.naver.com / naver.me 지원</span>
              </div>

              {(() => {
                const modalKeywords = Array.from(
                  new Set([
                    ...parseStoreKeywords(storeKeyword),
                    ...(storeKeyword.trim() ? [] : competitivenessConfig.storeKeywords || [])
                  ])
                );
                if (modalKeywords.length === 0) {
                  return (
                    <div className="px-3.5 py-3 rounded-xl bg-neutral-50 border border-slate-200 text-[13px] text-gray-600 leading-relaxed">
                      위 입력란에 매장키워드를 입력하면 키워드별로 네이버 플레이스 주소를 연결할 수 있습니다.
                    </div>
                  );
                }
                return (
                  <div className="space-y-2">
                    {modalKeywords.map((mkw) => {
                      const val = storePlaceUrls[mkw] || '';
                      return (
                        <div key={mkw} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800">{mkw}</span>
                            {val.trim() ? (
                              <span className="text-xs font-medium text-emerald-700">주소 입력됨</span>
                            ) : (
                              <span className="text-xs text-gray-600">미연결</span>
                            )}
                          </div>
                          <div className="relative">
                            <input
                              type="text"
                              value={val}
                              onChange={(e) =>
                                setStorePlaceUrls((prev) => ({
                                  ...prev,
                                  [mkw]: e.target.value
                                }))
                              }
                              placeholder="예: https://m.place.naver.com/place/31690035 또는 https://naver.me/..."
                              className="w-full h-9 pl-3 pr-8 bg-white border border-slate-300 rounded-lg text-[13px] text-slate-800 placeholder:text-gray-500 focus:outline-none focus:border-brand-600"
                            />
                            {val && (
                              <button
                                type="button"
                                onClick={() =>
                                  requestConfirm({
                                    title: '플레이스 주소 삭제 확인',
                                    message: `'${mkw}' 매장에 등록된 플레이스 주소를 삭제하시겠습니까?`,
                                    confirmText: '삭제하기',
                                    onConfirm: () => {
                                      setStorePlaceUrls((prev) => {
                                        const next = { ...prev };
                                        delete next[mkw];
                                        return next;
                                      });
                                    }
                                  })
                                }
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                aria-label="플레이스 주소 삭제"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowStoreRelevanceModal(false)}
                className="px-4 py-2 bg-white border border-slate-300 text-slate-700 font-semibold text-xs rounded-lg hover:bg-neutral-50 cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => handleApplyStoreKeyword(storeKeyword, storePlaceUrls)}
                className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs rounded-lg transition-colors cursor-pointer"
              >
                적용
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Naver Search API Settings Modal */}
      {showNaverApiModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh] border border-slate-200">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-brand-600" />
                <h2 className="text-lg font-bold text-slate-900">네이버 검색API 설정</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowNaverApiModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                aria-label="닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 sm:p-6 overflow-y-auto custom-scrollbar">
              <NaverApiSettingsView
                isModal
                user={user}
                credentials={naverAdCredentials}
                isSaving={isSavingNaverApi}
                apiTestStatus={naverApiTestStatus}
                onTestStatusChange={(ok) =>
                  setNaverApiTestStatus(ok === null ? 'idle' : ok ? 'verified' : 'error')
                }
                onSaveCredentials={handleSaveNaverCredentials}
                onDeleteCredentials={handleDeleteNaverCredentials}
                onFirebaseLogin={handleLogin}
                onGoToTracker={() => {
                  setShowNaverApiModal(false);
                  navigateTo('tracker');
                }}
                onRequestConfirm={requestConfirm}
              />
            </div>
          </div>
        </div>
      )}

      {/* Workspace Score Calculation & Ratio Setting Modal */}
      {showScoreCalcModal && (() => {
        const total = scoreWeights.rank + scoreWeights.suitability + scoreWeights.quality;
        const rankRatio = total > 0 ? (scoreWeights.rank / total) * 100 : 0;
        const suitRatio = total > 0 ? (scoreWeights.suitability / total) * 100 : 0;
        const qualRatio = total > 0 ? (scoreWeights.quality / total) * 100 : 0;

        const handleNormalize100 = () => {
          if (total <= 0) {
            handleUpdateScoreWeights({ rank: 50, suitability: 30, quality: 20 });
            return;
          }
          const r = Math.round((scoreWeights.rank / total) * 100);
          const s = Math.round((scoreWeights.suitability / total) * 100);
          const q = Math.max(0, 100 - r - s);
          handleUpdateScoreWeights({ rank: r, suitability: s, quality: q });
        };

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setShowScoreCalcModal(false)}
          >
            <div
              className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92vh] border border-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-5 h-5 text-brand-600" />
                  <h2 className="text-lg font-bold text-slate-900">지수 분석 계산법 & 가중치 비율 설정</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowScoreCalcModal(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  aria-label="닫기"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto custom-scrollbar space-y-6">
                {/* Visual Proportional Bar Graph Card */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      가중치 비율 막대 그래프 (총 {total}점 반영)
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-mono font-semibold tabular-nums ${
                          total === 100
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        합계 {total}점 {total === 100 ? '(100점 만점 일치)' : '(100점 맞춤 권장)'}
                      </span>
                      {total !== 100 && (
                        <button
                          type="button"
                          onClick={handleNormalize100}
                          className="px-2 py-0.5 text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded transition-colors cursor-pointer whitespace-nowrap"
                        >
                          100점 맞춤 정규화
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Multi-segmented Stacked Bar */}
                  <div className="h-10 w-full rounded-xl flex overflow-hidden border border-slate-300 shadow-inner bg-slate-200">
                    <div
                      style={{ width: `${Math.max(12, rankRatio)}%` }}
                      className="bg-blue-600 text-white flex items-center justify-center font-bold text-xs truncate px-2 transition-all duration-200 select-none"
                      title={`상위 노출: ${scoreWeights.rank}점 (${Math.round(rankRatio)}%)`}
                    >
                      <span>노출 {scoreWeights.rank}점 ({Math.round(rankRatio)}%)</span>
                    </div>
                    <div
                      style={{ width: `${Math.max(12, suitRatio)}%` }}
                      className="bg-emerald-600 text-white flex items-center justify-center font-bold text-xs truncate px-2 transition-all duration-200 select-none"
                      title={`로컬/체험단 적합도: ${scoreWeights.suitability}점 (${Math.round(suitRatio)}%)`}
                    >
                      <span>적합 {scoreWeights.suitability}점 ({Math.round(suitRatio)}%)</span>
                    </div>
                    <div
                      style={{ width: `${Math.max(12, qualRatio)}%` }}
                      className="bg-purple-600 text-white flex items-center justify-center font-bold text-xs truncate px-2 transition-all duration-200 select-none"
                      title={`정성 퀄리티: ${scoreWeights.quality}점 (${Math.round(qualRatio)}%)`}
                    >
                      <span>퀄리티 {scoreWeights.quality}점 ({Math.round(qualRatio)}%)</span>
                    </div>
                  </div>

                  {/* Range Sliders Controls */}
                  <div className="pt-2 space-y-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="flex items-center gap-1.5 text-blue-700">
                          <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                          <span>상위 노출 증명 점수</span>
                        </span>
                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScoreWeights({
                                ...scoreWeights,
                                rank: Math.max(0, scoreWeights.rank - 5)
                              })
                            }
                            className="w-5 h-5 text-xs bg-white hover:bg-slate-100 border border-slate-300 rounded flex items-center justify-center cursor-pointer"
                          >
                            -
                          </button>
                          <span className="w-12 text-center font-bold text-slate-900">{scoreWeights.rank}점</span>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScoreWeights({
                                ...scoreWeights,
                                rank: Math.min(100, scoreWeights.rank + 5)
                              })
                            }
                            className="w-5 h-5 text-xs bg-white hover:bg-slate-100 border border-slate-300 rounded flex items-center justify-center cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={scoreWeights.rank}
                        onChange={(e) =>
                          handleUpdateScoreWeights({ ...scoreWeights, rank: Number(e.target.value) })
                        }
                        className="w-full h-2 bg-slate-300 rounded-lg appearance-none cursor-pointer accent-blue-600"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="flex items-center gap-1.5 text-emerald-700">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                          <span>로컬 및 체험단 적합도 점수</span>
                        </span>
                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScoreWeights({
                                ...scoreWeights,
                                suitability: Math.max(0, scoreWeights.suitability - 5)
                              })
                            }
                            className="w-5 h-5 text-xs bg-white hover:bg-slate-100 border border-slate-300 rounded flex items-center justify-center cursor-pointer"
                          >
                            -
                          </button>
                          <span className="w-12 text-center font-bold text-slate-900">
                            {scoreWeights.suitability}점
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScoreWeights({
                                ...scoreWeights,
                                suitability: Math.min(100, scoreWeights.suitability + 5)
                              })
                            }
                            className="w-5 h-5 text-xs bg-white hover:bg-slate-100 border border-slate-300 rounded flex items-center justify-center cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={scoreWeights.suitability}
                        onChange={(e) =>
                          handleUpdateScoreWeights({ ...scoreWeights, suitability: Number(e.target.value) })
                        }
                        className="w-full h-2 bg-slate-300 rounded-lg appearance-none cursor-pointer accent-emerald-600"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="flex items-center gap-1.5 text-purple-700">
                          <span className="w-2.5 h-2.5 rounded-full bg-purple-600" />
                          <span>정성 퀄리티 및 소통 점수</span>
                        </span>
                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScoreWeights({
                                ...scoreWeights,
                                quality: Math.max(0, scoreWeights.quality - 5)
                              })
                            }
                            className="w-5 h-5 text-xs bg-white hover:bg-slate-100 border border-slate-300 rounded flex items-center justify-center cursor-pointer"
                          >
                            -
                          </button>
                          <span className="w-12 text-center font-bold text-slate-900">{scoreWeights.quality}점</span>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScoreWeights({
                                ...scoreWeights,
                                quality: Math.min(100, scoreWeights.quality + 5)
                              })
                            }
                            className="w-5 h-5 text-xs bg-white hover:bg-slate-100 border border-slate-300 rounded flex items-center justify-center cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={scoreWeights.quality}
                        onChange={(e) =>
                          handleUpdateScoreWeights({ ...scoreWeights, quality: Number(e.target.value) })
                        }
                        className="w-full h-2 bg-slate-300 rounded-lg appearance-none cursor-pointer accent-purple-600"
                      />
                    </div>
                  </div>

                  {/* Preset Ratios */}
                  <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-gray-600 font-semibold mr-1">추천 프리셋:</span>
                    <button
                      type="button"
                      onClick={() => handleUpdateScoreWeights({ rank: 50, suitability: 30, quality: 20 })}
                      className="px-2 py-1 text-xs font-semibold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                    >
                      기본 (50:30:20)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateScoreWeights({ rank: 60, suitability: 20, quality: 20 })}
                      className="px-2 py-1 text-xs font-semibold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                    >
                      상위노출 집중 (60:20:20)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateScoreWeights({ rank: 40, suitability: 40, quality: 20 })}
                      className="px-2 py-1 text-xs font-semibold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                    >
                      적합도 집중 (40:40:20)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateScoreWeights({ rank: 40, suitability: 20, quality: 40 })}
                      className="px-2 py-1 text-xs font-semibold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                    >
                      퀄리티 집중 (40:20:40)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateScoreWeights({ rank: 34, suitability: 33, quality: 33 })}
                      className="px-2 py-1 text-xs font-semibold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                    >
                      균등 분배 (34:33:33)
                    </button>
                  </div>
                </div>

                {/* Score Calculation Formula Breakdown */}
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-amber-600" />
                    <span>로컬 블로그 지수 3대 핵심 산출 공식</span>
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/40 space-y-1.5">
                      <div className="font-bold text-blue-900 flex items-center justify-between">
                        <span>1. 상위 노출 증명</span>
                        <span className="font-mono text-blue-700">배점 {scoreWeights.rank}점</span>
                      </div>
                      <p className="text-gray-600 leading-relaxed text-[13px]">
                        네이버 검색 결과 순위(스마트블록/VIEW) 기준:
                      </p>
                      <ul className="text-gray-600 space-y-0.5 list-disc pl-3.5 leading-relaxed">
                        <li>1~5위 최상위 노출 (만점권 차등 가점)</li>
                        <li>6~15위 중위권 노출 차등 점수</li>
                        <li>16위 이하 순위별 기본 점수</li>
                      </ul>
                      <div className="text-[11px] font-mono text-blue-800 bg-blue-100/70 p-1.5 rounded">
                        적용 공식: (원점수 / 50) × {scoreWeights.rank}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-1.5">
                      <div className="font-bold text-emerald-900 flex items-center justify-between">
                        <span>2. 로컬·체험단 적합도</span>
                        <span className="font-mono text-emerald-700">배점 {scoreWeights.suitability}점</span>
                      </div>
                      <p className="text-gray-600 leading-relaxed text-[13px]">
                        오프라인 매장 섭외 및 마케팅 적합도:
                      </p>
                      <ul className="text-gray-600 space-y-0.5 list-disc pl-3.5 leading-relaxed">
                        <li>해당 지역/상권/역세권 오프라인 방문 패턴</li>
                        <li>지도·플레이스 첨부 및 매장 후기 작성력</li>
                        <li>체험단/협찬 호의성 및 섭외 반응도</li>
                      </ul>
                      <div className="text-[11px] font-mono text-emerald-800 bg-emerald-100/70 p-1.5 rounded">
                        적용 공식: (원점수 / 30) × {scoreWeights.suitability}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl border border-purple-200 bg-purple-50/40 space-y-1.5">
                      <div className="font-bold text-purple-900 flex items-center justify-between">
                        <span>3. 정성 퀄리티·소통</span>
                        <span className="font-mono text-purple-700">배점 {scoreWeights.quality}점</span>
                      </div>
                      <p className="text-gray-600 leading-relaxed text-[13px]">
                        콘텐츠 품질 및 블로거 신뢰도:
                      </p>
                      <ul className="text-gray-600 space-y-0.5 list-disc pl-3.5 leading-relaxed">
                        <li>본문 텍스트 분량 및 사진·동영상 풍부성</li>
                        <li>태그 완성도 및 이웃과의 소통 활성도</li>
                        <li>AI 심층 분석 기반 정성 퀄리티 평가</li>
                      </ul>
                      <div className="text-[11px] font-mono text-purple-800 bg-purple-100/70 p-1.5 rounded">
                        적용 공식: (원점수 / 20) × {scoreWeights.quality}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Grade Thresholds Guide */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-neutral-50 space-y-2">
                  <div className="text-xs font-bold text-slate-800">
                    최종 지수 합산 및 등급 판정 기준 (최종 {total}점 만점)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                      <div className="font-bold">S등급 (80점 이상)</div>
                      <div className="text-[11px] text-emerald-800 mt-0.5">상위권 노출 + 높은 적합도, 즉시 섭외 강력 추천</div>
                    </div>
                    <div className="p-2 rounded-lg bg-brand-50 border border-brand-200 text-brand-900">
                      <div className="font-bold">A등급 (60~79점)</div>
                      <div className="text-[11px] text-brand-800 mt-0.5">양호한 노출 및 콘텐츠력, 체험단 우선 제안</div>
                    </div>
                    <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                      <div className="font-bold">B등급 (40~59점)</div>
                      <div className="text-[11px] text-amber-800 mt-0.5">일반 블로그, 서브 키워드 및 보조 바이럴 활용</div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-100 border border-slate-200 text-slate-700">
                      <div className="font-bold">C등급 (40점 미만)</div>
                      <div className="text-[11px] text-slate-600 mt-0.5">지수 미흡 또는 단순 일상 기록형 블로그</div>
                    </div>
                  </div>
                  <p className="text-[11px] text-gray-600 pt-1">
                    * 가중치 비율을 조절하면 아래 검색 결과 테이블의 노출/적합/퀄리티 헤더와 각 블로거의 점수·등급이 즉시 실시간 반영됩니다.
                  </p>
                </div>
              </div>

              <div className="px-6 py-4 border-t border-slate-200 bg-white flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => handleUpdateScoreWeights({ rank: 50, suitability: 30, quality: 20 })}
                  className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  기본값 복원 (50:30:20)
                </button>
                <button
                  type="button"
                  onClick={() => setShowScoreCalcModal(false)}
                  className="px-5 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  적용 및 닫기
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Universal Floating Toast Notification (토스트창) */}
      {toastNotification && toastNotification.show && (
        <aside
          role="status"
          aria-live="polite"
          className="fixed top-5 right-5 z-[100] max-w-sm w-[calc(100vw-2.5rem)] bg-white border border-slate-200 rounded-2xl shadow-2xl p-4 flex items-start gap-3.5 animate-in slide-in-from-top-3 fade-in duration-200"
        >
          <div
            className={cn(
              'p-2 rounded-xl shrink-0 border',
              toastNotification.type === 'success' && 'bg-emerald-50 text-emerald-600 border-emerald-200',
              toastNotification.type === 'error' && 'bg-rose-50 text-rose-600 border-rose-200',
              toastNotification.type === 'info' && 'bg-brand-50 text-brand-600 border-brand-200'
            )}
          >
            {toastNotification.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            ) : toastNotification.type === 'error' ? (
              <AlertCircle className="w-5 h-5 text-rose-600" />
            ) : (
              <Sparkles className="w-5 h-5 text-brand-600" />
            )}
          </div>
          <div className="flex-1 min-w-0 pt-0.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 leading-tight">
                {toastNotification.title}
              </h4>
              <button
                type="button"
                onClick={() => setToastNotification((prev) => (prev ? { ...prev, show: false } : null))}
                className="text-slate-400 hover:text-slate-600 p-1 -mr-1 -mt-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="닫기"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-700 mt-1 leading-relaxed break-keep whitespace-pre-line">
              {toastNotification.message}
            </p>
          </div>
        </aside>
      )}
      {/* Batch Send Safety Interval Confirmation Modal */}
      {batchSendConfirmModal && batchSendConfirmModal.show && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          onClick={() => setBatchSendConfirmModal(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between p-5 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-brand-50 border border-brand-200 flex items-center justify-center shrink-0">
                  <Send className="w-4.5 h-4.5 text-brand-600" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">전체 섭외 메일 안전 발송</h3>
                  <p className="text-xs text-gray-500">스팸 차단 방지 시간 텀 설정</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBatchSendConfirmModal(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 text-xs">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-gray-600">발송 대상 블로거:</span>
                  <span className="font-bold text-slate-900 text-sm font-mono tabular-nums">
                    총 {batchSendConfirmModal.targetCount}건
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-600">적용 메일 템플릿:</span>
                  <span className="font-semibold text-brand-700 truncate max-w-[200px]">
                    {emailTemplates[activeTemplateIdx]?.name || '기본 템플릿'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-600">검색 키워드:</span>
                  <span className="font-semibold text-slate-800 truncate max-w-[200px]">
                    {batchSendConfirmModal.keyword || '(전체)'}
                  </span>
                </div>
              </div>

              {/* Interval Selection */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-brand-600" />
                    <span>발송 시간 텀(대기 간격)</span>
                  </label>
                  <span className="text-brand-700 font-bold font-mono">
                    {batchSendIntervalSec}초 간격
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { sec: 1, label: '1초' },
                    { sec: 2, label: '2초' },
                    { sec: 3, label: '3초 (권장)' },
                    { sec: 5, label: '5초 (안전)' },
                    { sec: 7, label: '7초' },
                    { sec: 10, label: '10초' }
                  ].map((opt) => (
                    <button
                      key={opt.sec}
                      type="button"
                      onClick={() => {
                        setBatchSendIntervalSec(opt.sec);
                        try {
                          localStorage.setItem('blogger_batch_send_interval_sec', String(opt.sec));
                        } catch {}
                      }}
                      className={cn(
                        'h-8 px-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer flex items-center justify-center',
                        batchSendIntervalSec === opt.sec
                          ? 'bg-brand-600 text-white border-brand-600 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-neutral-50'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-amber-900 text-[11px] leading-relaxed">
                  <p className="font-semibold text-amber-950 mb-0.5">💡 구글 발송 한도 초과 오류 방지</p>
                  구글(Gmail)은 짧은 시간에 50통 등의 메일이 급발송되면 하루 한도가 남아있어도 스팸으로 의심하여 <strong>&apos;보낼 수 있는 메일 수 한도에 도달&apos;</strong> 반송을 발생시킵니다. 3~5초의 간격을 두고 순차 발송하면 안전하게 전달됩니다.
                </div>

                <div className="flex items-center justify-between pt-1 px-1 text-slate-600 text-xs">
                  <span>예상 총 소요 시간:</span>
                  <span className="font-semibold text-slate-900 font-mono">
                    약 {Math.max(1, Math.ceil((batchSendConfirmModal.targetCount * batchSendIntervalSec) / 60))}분 내외
                  </span>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchSendConfirmModal(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() =>
                  executeBatchSendEmail(batchSendConfirmModal.historyItem, batchSendIntervalSec)
                }
                className="px-4.5 py-2 text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 rounded-lg transition-colors inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{batchSendIntervalSec}초 간격으로 안전 발송 시작</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
