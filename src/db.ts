import {
  getFirestore,
  collection,
  addDoc,
  serverTimestamp,
  query,
  where,
  getDoc,
  getDocs,
  getDocFromServer,
  deleteDoc,
  doc,
  setDoc,
  updateDoc,
  onSnapshot,
  Unsubscribe
} from 'firebase/firestore';
import { getApp, getApps } from 'firebase/app';
import firebaseConfig from '../firebase-applet-config.json';
import {
  BlogResult,
  SearchHistoryItem,
  RankSnapshot,
  NaverAdCredentials,
  RelevanceCustomer,
  CompetitivenessScoreConfig,
  WebCompetitivenessSnapshot,
  PlaceScoreConfig,
  PlaceScoreSnapshot,
  EmailTemplate
} from './types';
import { auth } from './auth';
import type { GmailOutreachStats, OutreachThreadSummary } from './gmailOutreach';

const app = getApps()[0] || getApp();
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-remixinfluencerd-70ffe12e-aec6-406e-bbff-18376d75509e';
export const db = getFirestore(app, firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map((provider) => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

function toTimestampMs(raw: any, fallbackIso?: string): number {
  if (raw) {
    if (typeof raw.toMillis === 'function') return raw.toMillis();
    if (typeof raw.seconds === 'number') return raw.seconds * 1000;
    const parsed = Date.parse(String(raw));
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (fallbackIso) {
    const parsedFallback = Date.parse(fallbackIso);
    if (!Number.isNaN(parsedFallback)) return parsedFallback;
  }
  return 0;
}

function sanitizeForFirestore<T>(val: T): T {
  if (Array.isArray(val)) {
    return val
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (val !== null && typeof val === 'object') {
    const proto = Object.getPrototypeOf(val);
    if (proto !== Object.prototype && proto !== null) {
      // Preserve Firestore FieldValue sentinels (e.g., serverTimestamp()), Date, Timestamp
      return val;
    }
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = sanitizeForFirestore(v);
      }
    }
    return cleaned as T;
  }
  return val;
}

function cleanBlogResultsForFirestore(results: BlogResult[]) {
  return (results || []).slice(0, 1000).map((item) => {
    const { isLoadingRelevance: _ignored, ...rest } = item;
    return rest;
  });
}

export interface SavedSearch {
  id?: string;
  userId: string;
  keyword: string;
  createdAt: any;
  results: BlogResult[];
  sourceType?: 'search_history' | 'saved_search' | 'relevance_crm';
  historyDocId?: string;
  savedDocIds?: string[];
}

export const saveSearchResult = async (userId: string, keyword: string, results: BlogResult[]) => {
  const path = 'saved_searches';
  try {
    const docRef = await addDoc(
      collection(db, path),
      sanitizeForFirestore({
        userId,
        keyword: String(keyword || '').trim().slice(0, 200) || '검색어 미지정',
        results: cleanBlogResultsForFirestore(results),
        createdAt: serverTimestamp()
      })
    );
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
};

export const updateSearchResult = async (docId: string, userId: string, keyword: string, results: BlogResult[]) => {
  const path = `saved_searches/${docId}`;
  try {
    await setDoc(
      doc(db, 'saved_searches', docId),
      sanitizeForFirestore({
        userId,
        keyword: String(keyword || '').trim().slice(0, 200) || '검색어 미지정',
        results: cleanBlogResultsForFirestore(results),
        updatedAt: serverTimestamp()
      }),
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
};

export const getSavedSearches = async (userId: string): Promise<SavedSearch[]> => {
  const path = 'saved_searches';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', userId)
    );
    const querySnapshot = await getDocs(q);
    const searches: SavedSearch[] = [];
    querySnapshot.forEach((docSnap) => {
      searches.push({ id: docSnap.id, ...docSnap.data() } as SavedSearch);
    });
    searches.sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
    return searches;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
};

export const subscribeSavedSearches = (
  userId: string,
  onUpdate: (searches: SavedSearch[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = 'saved_searches';
  const q = query(
    collection(db, path),
    where('userId', '==', userId)
  );
  return onSnapshot(q, (querySnapshot) => {
    const searches: SavedSearch[] = [];
    querySnapshot.forEach((docSnap) => {
      searches.push({ id: docSnap.id, ...docSnap.data() } as SavedSearch);
    });
    searches.sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
    onUpdate(searches);
  }, (err) => {
    console.error('Error in subscribeSavedSearches:', err);
    if (onError) onError(err);
  });
};

export const deleteSavedSearch = async (docId: string) => {
  const path = `saved_searches/${docId}`;
  try {
    await deleteDoc(doc(db, 'saved_searches', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

export const deleteAllSavedSearches = async (userId: string) => {
  const path = 'saved_searches';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', userId)
    );
    const snapshot = await getDocs(q);
    const promises = snapshot.docs.map(d => deleteDoc(d.ref));
    await Promise.all(promises);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

export const deleteRowFromSearchDoc = async (docId: string, itemUrlOrUsername: string) => {
  const path = `saved_searches/${docId}`;
  try {
    const docRef = doc(db, 'saved_searches', docId);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      const updatedResults = (data.results || []).filter(
        (r: BlogResult) => r.url !== itemUrlOrUsername && r.username !== itemUrlOrUsername
      );
      if (updatedResults.length === 0) {
        await deleteDoc(docRef);
      } else {
        await setDoc(docRef, sanitizeForFirestore({ ...data, results: updatedResults, updatedAt: serverTimestamp() }));
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
};

// Search History Firestore Operations
export const saveSearchHistoryToDb = async (userId: string, item: SearchHistoryItem) => {
  const path = 'search_history';
  try {
    const docRef = await addDoc(
      collection(db, path),
      sanitizeForFirestore({
        userId,
        keyword: String(item.keyword || '').trim().slice(0, 200),
        device: item.device,
        searchTab: item.searchTab,
        limit: item.limit,
        useAiAnalysis: item.useAiAnalysis,
        timestamp: item.timestamp,
        resultsCount: item.resultsCount,
        results: cleanBlogResultsForFirestore(item.results || []),
        createdAt: serverTimestamp()
      })
    );
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
};

export const getSearchHistoryFromDb = async (userId: string): Promise<SearchHistoryItem[]> => {
  const path = 'search_history';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', userId)
    );
    const querySnapshot = await getDocs(q);
    const mapped: Array<{ sortMs: number; item: SearchHistoryItem }> = [];
    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const ts = data.timestamp || new Date().toISOString();
      mapped.push({
        sortMs: toTimestampMs(data.createdAt, ts),
        item: {
          id: docSnap.id,
          keyword: data.keyword,
          device: data.device || 'PC',
          searchTab: data.searchTab || 'VIEW',
          limit: data.limit || 50,
          useAiAnalysis: !!data.useAiAnalysis,
          timestamp: ts,
          resultsCount: data.resultsCount || (data.results ? data.results.length : 0),
          results: data.results || []
        }
      });
    });
    mapped.sort((a, b) => b.sortMs - a.sortMs);
    return mapped.map((entry) => entry.item);
  } catch (error) {
    console.error('Error getting search history from DB:', error);
    return [];
  }
};

export const subscribeSearchHistory = (
  userId: string,
  onUpdate: (items: SearchHistoryItem[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = 'search_history';
  const q = query(
    collection(db, path),
    where('userId', '==', userId)
  );
  return onSnapshot(q, (querySnapshot) => {
    const mapped: Array<{ sortMs: number; item: SearchHistoryItem }> = [];
    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const ts = data.timestamp || new Date().toISOString();
      mapped.push({
        sortMs: toTimestampMs(data.createdAt, ts),
        item: {
          id: docSnap.id,
          keyword: data.keyword,
          device: data.device || 'PC',
          searchTab: data.searchTab || 'VIEW',
          limit: data.limit || 50,
          useAiAnalysis: !!data.useAiAnalysis,
          timestamp: ts,
          resultsCount: data.resultsCount || (data.results ? data.results.length : 0),
          results: data.results || []
        }
      });
    });
    mapped.sort((a, b) => b.sortMs - a.sortMs);
    onUpdate(mapped.map((entry) => entry.item));
  }, (err) => {
    console.error('Error in subscribeSearchHistory:', err);
    if (onError) onError(err);
  });
};

export const deleteSearchHistoryFromDb = async (docId: string) => {
  const path = `search_history/${docId}`;
  try {
    await deleteDoc(doc(db, 'search_history', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

export const clearAllSearchHistoryFromDb = async (userId: string) => {
  const path = 'search_history';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', userId)
    );
    const snapshot = await getDocs(q);
    const promises = snapshot.docs.map(d => deleteDoc(d.ref));
    await Promise.all(promises);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

export const deleteRowFromHistoryDoc = async (docId: string, itemUrlOrUsername: string) => {
  const path = `search_history/${docId}`;
  try {
    const docRef = doc(db, 'search_history', docId);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      const updatedResults = (data.results || []).filter(
        (r: BlogResult) => r.url !== itemUrlOrUsername && r.username !== itemUrlOrUsername
      );
      if (updatedResults.length === 0) {
        await deleteDoc(docRef);
      } else {
        await setDoc(
          docRef,
          sanitizeForFirestore({
            ...data,
            results: updatedResults,
            resultsCount: updatedResults.length
          })
        );
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
};

// User Settings in Firestore
export interface UserSettings {
  storeKeyword?: string;
  storePlaceUrls?: Record<string, string>;
  emailSubject?: string;
  emailContent?: string;
  senderEmail?: string;
  trackedKeywords?: string[];
  emailTemplates?: EmailTemplate[];
  activeTemplateIdx?: number;
}

function sanitizeUserSettingsPayload(userId: string, settings: UserSettings) {
  const payload: Record<string, unknown> = {
    userId,
    updatedAt: serverTimestamp()
  };
  if (settings.storeKeyword !== undefined) {
    payload.storeKeyword = String(settings.storeKeyword).slice(0, 500);
  }
  if (settings.storePlaceUrls !== undefined && settings.storePlaceUrls && typeof settings.storePlaceUrls === 'object') {
    const cleanMap: Record<string, string> = {};
    for (const [kw, url] of Object.entries(settings.storePlaceUrls).slice(0, 30)) {
      const cleanKw = String(kw || '').trim().slice(0, 100);
      const cleanUrl = String(url || '').trim().slice(0, 400);
      if (cleanKw && cleanUrl) {
        cleanMap[cleanKw] = cleanUrl;
      }
    }
    payload.storePlaceUrls = cleanMap;
  }
  if (settings.emailSubject !== undefined) {
    payload.emailSubject = String(settings.emailSubject).slice(0, 500);
  }
  if (settings.emailContent !== undefined) {
    payload.emailContent = String(settings.emailContent).slice(0, 20000);
  }
  if (settings.senderEmail !== undefined) {
    payload.senderEmail = String(settings.senderEmail).slice(0, 200);
  }
  if (settings.trackedKeywords !== undefined) {
    payload.trackedKeywords = (settings.trackedKeywords || [])
      .map((k) => String(k).trim().slice(0, 100))
      .filter(Boolean)
      .slice(0, 100);
  }
  if (settings.emailTemplates !== undefined) {
    payload.emailTemplates = (settings.emailTemplates || []).slice(0, 30).map((t, idx) => ({
      id: String(t?.id || `t_${idx}`).slice(0, 40),
      name: String(t?.name || `템플릿 ${idx + 1}`).slice(0, 120),
      subject: String(t?.subject || '').slice(0, 500),
      content: String(t?.content || '').slice(0, 15000)
    }));
  }
  if (settings.activeTemplateIdx !== undefined) {
    payload.activeTemplateIdx = Math.min(29, Math.max(0, Number(settings.activeTemplateIdx) || 0));
  }
  return sanitizeForFirestore(payload);
}

export const saveUserSettingsToDb = async (userId: string, settings: UserSettings) => {
  const path = `user_settings/${userId}`;
  try {
    await setDoc(
      doc(db, 'user_settings', userId),
      sanitizeUserSettingsPayload(userId, settings),
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const getUserSettingsFromDb = async (userId: string): Promise<UserSettings | null> => {
  const path = `user_settings/${userId}`;
  try {
    const directSnap = await getDoc(doc(db, 'user_settings', userId));
    if (directSnap.exists()) {
      return directSnap.data() as UserSettings;
    }
    const querySnap = await getDocs(query(collection(db, 'user_settings'), where('userId', '==', userId)));
    if (!querySnap.empty) {
      return querySnap.docs[0].data() as UserSettings;
    }
    return null;
  } catch (error) {
    console.error(`Error getting user settings from DB (${path}):`, error);
    return null;
  }
};

export const subscribeUserSettings = (
  userId: string,
  onUpdate: (settings: UserSettings | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = `user_settings/${userId}`;
  const docRef = doc(db, 'user_settings', userId);
  return onSnapshot(
    docRef,
    (docSnap) => {
      if (!docSnap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(docSnap.data() as UserSettings);
    },
    (err) => {
      console.error(`Error in subscribeUserSettings (${path}):`, err);
      if (onError) onError(err);
    }
  );
};

export interface ContactHistory {
  id?: string;
  userId: string;
  targetEmail: string;
  blogId: string;
  threadId?: string;
  sentAt: any;
  sentAtMs?: number;
}

export const saveContactHistory = async (
  userId: string,
  targetEmail: string,
  blogId: string,
  threadId?: string
) => {
  const path = 'contact_history';
  try {
    const payload: Record<string, any> = {
      userId,
      targetEmail: String(targetEmail || '').trim().slice(0, 200),
      blogId: String(blogId || '').trim().slice(0, 128),
      sentAt: serverTimestamp()
    };
    if (threadId && String(threadId).trim()) {
      payload.threadId = String(threadId).trim().slice(0, 128);
    }
    const docRef = await addDoc(
      collection(db, path),
      sanitizeForFirestore(payload)
    );
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
};

export const subscribeContactHistory = (
  userId: string,
  onUpdate: (records: ContactHistory[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = 'contact_history';
  const q = query(collection(db, path), where('userId', '==', userId));
  return onSnapshot(
    q,
    (querySnapshot) => {
      const records: ContactHistory[] = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const ms = toTimestampMs(data.sentAt);
        records.push({
          id: docSnap.id,
          userId: String(data.userId || userId),
          targetEmail: String(data.targetEmail || ''),
          blogId: String(data.blogId || ''),
          threadId: typeof data.threadId === 'string' ? data.threadId : undefined,
          sentAt: data.sentAt || new Date(),
          sentAtMs: ms || Date.now()
        });
      });
      records.sort((a, b) => (a.sentAtMs || 0) - (b.sentAtMs || 0));
      onUpdate(records);
    },
    (err) => {
      console.error(`Error in subscribeContactHistory (${path}):`, err);
      if (onError) onError(err);
    }
  );
};

export const getUserContactHistory = async (userId: string): Promise<Set<string>> => {
  const path = 'contact_history';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', userId)
    );
    const querySnapshot = await getDocs(q);
    const contactedIds = new Set<string>();
    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data();
      if (data.blogId) contactedIds.add(data.blogId);
      if (data.targetEmail) contactedIds.add(data.targetEmail);
    });
    return contactedIds;
  } catch (error) {
    console.error('Error getting contact history:', error);
    return new Set();
  }
};

export const getUserContactHistoryThreadIds = async (userId: string): Promise<Set<string>> => {
  const path = 'contact_history';
  try {
    const q = query(collection(db, path), where('userId', '==', userId));
    const querySnapshot = await getDocs(q);
    const threadIds = new Set<string>();
    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data();
      if (typeof data.threadId === 'string' && data.threadId.trim()) {
        threadIds.add(data.threadId.trim());
      }
    });
    return threadIds;
  } catch (error) {
    console.error('Error getting contact history thread IDs:', error);
    return new Set();
  }
};

// Rank Snapshots Firestore Operations
export const saveRankSnapshotToDb = async (userId: string, snapshot: RankSnapshot) => {
  const path = 'rank_snapshots';
  try {
    const docRef = await addDoc(
      collection(db, path),
      sanitizeForFirestore({
        userId,
        keyword: String(snapshot.keyword || '').trim().slice(0, 200),
        targetEntity: String(snapshot.targetEntity || '').trim().slice(0, 200),
        device: snapshot.device,
        searchTab: snapshot.searchTab,
        bestRank: snapshot.bestRank,
        matchedRanks: snapshot.matchedRanks || [],
        totalScanned: snapshot.totalScanned,
        timestamp: snapshot.timestamp,
        items: (snapshot.items || []).slice(0, 50),
        createdAt: serverTimestamp()
      })
    );
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
};

export const subscribeRankSnapshots = (
  userId: string,
  onUpdate: (snapshots: RankSnapshot[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = 'rank_snapshots';
  const q = query(
    collection(db, path),
    where('userId', '==', userId)
  );
  return onSnapshot(q, (querySnapshot) => {
    const mapped: Array<{ sortMs: number; item: RankSnapshot }> = [];
    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const ts = data.timestamp || new Date().toISOString();
      mapped.push({
        sortMs: toTimestampMs(data.createdAt, ts),
        item: {
          id: docSnap.id,
          keyword: data.keyword || '',
          targetEntity: data.targetEntity || '',
          device: data.device || 'PC',
          searchTab: data.searchTab || 'VIEW',
          bestRank: typeof data.bestRank === 'number' ? data.bestRank : null,
          matchedRanks: Array.isArray(data.matchedRanks) ? data.matchedRanks : [],
          totalScanned: data.totalScanned || 0,
          timestamp: ts,
          items: Array.isArray(data.items) ? data.items : []
        }
      });
    });
    mapped.sort((a, b) => b.sortMs - a.sortMs);
    onUpdate(mapped.map((entry) => entry.item));
  }, (err) => {
    console.error('Error in subscribeRankSnapshots:', err);
    if (onError) onError(err);
  });
};

export const deleteRankSnapshotFromDb = async (docId: string) => {
  const path = `rank_snapshots/${docId}`;
  try {
    await deleteDoc(doc(db, 'rank_snapshots', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

// Naver Search Ad API Credentials (Real-time User-Scoped Firestore Sync)
export const saveNaverApiSettingsToDb = async (userId: string, creds: NaverAdCredentials) => {
  const path = `naver_api_settings/${userId}`;
  try {
    const updatedAt = creds.updatedAt || new Date().toISOString();
    await setDoc(
      doc(db, 'naver_api_settings', userId),
      {
        userId,
        customerId: creds.customerId.trim().slice(0, 64),
        accessLicense: creds.accessLicense.trim().slice(0, 256),
        secretKey: creds.secretKey.trim().slice(0, 256),
        updatedAt
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const subscribeNaverApiSettings = (
  userId: string,
  onUpdate: (creds: NaverAdCredentials | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = `naver_api_settings/${userId}`;
  const docRef = doc(db, 'naver_api_settings', userId);
  return onSnapshot(
    docRef,
    (docSnap) => {
      if (!docSnap.exists()) {
        onUpdate(null);
        return;
      }
      const data = docSnap.data();
      onUpdate({
        customerId: String(data.customerId || ''),
        accessLicense: String(data.accessLicense || ''),
        secretKey: String(data.secretKey || ''),
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined
      });
    },
    (err) => {
      console.error(`Error in subscribeNaverApiSettings (${path}):`, err);
      if (onError) onError(err);
    }
  );
};

export const deleteNaverApiSettingsFromDb = async (userId: string) => {
  const path = `naver_api_settings/${userId}`;
  try {
    await deleteDoc(doc(db, 'naver_api_settings', userId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

// Relevance CRM (매장연관성 고객관리) Firestore Operations
function buildSafeRelevanceCustomerId(userId: string, username: string, prefix: 'auto' | 'manual'): string {
  const userPrefix = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'user';
  if (prefix === 'manual') {
    return `manual_${userPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }
  const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 64);
  if (cleanUser) {
    return `auto_${userPrefix}_${cleanUser}`;
  }
  return `auto_${userPrefix}_${Date.now()}`;
}

function buildRelevanceCustomerPayload(userId: string, data: Omit<RelevanceCustomer, 'id' | 'userId'>) {
  const clampedScore = Math.min(100, Math.max(0, Number(data.total_score) || 0));
  const links = Array.isArray(data.relevance_links)
    ? data.relevance_links
        .filter((l) => l && typeof l.title === 'string' && typeof l.link === 'string')
        .slice(0, 20)
        .map((l) => ({
          title: String(l.title).slice(0, 200),
          link: String(l.link).slice(0, 300),
          ...(l.postDate ? { postDate: String(l.postDate).trim().slice(0, 32) } : {})
        }))
    : [];

  const normalizedVisitDates = Array.from(
    new Set(
      (Array.isArray(data.visit_dates)
        ? data.visit_dates
        : data.visit_date
        ? [data.visit_date]
        : []
      )
        .map((d) => String(d || '').trim().slice(0, 32))
        .filter(Boolean)
    )
  )
    .sort()
    .slice(0, 50);

  return sanitizeForFirestore({
    userId,
    blog_name: String(data.blog_name || '').trim().slice(0, 200),
    author: String(data.author || '').trim().slice(0, 200),
    username: String(data.username || '').trim().slice(0, 128),
    email: String(data.email || '').trim().slice(0, 200),
    relevance_keyword: String(data.relevance_keyword || '').trim().slice(0, 300),
    search_keyword: String(data.search_keyword || '').trim().slice(0, 200),
    grade: String(data.grade || 'B등급').trim().slice(0, 32),
    total_score: clampedScore,
    category: String(data.category || '').trim().slice(0, 100),
    followers: String(data.followers || '0').trim().slice(0, 50),
    total_posts: String(data.total_posts || '0').trim().slice(0, 50),
    is_sent: Boolean(data.is_sent),
    sent_date: String(data.sent_date || '').trim().slice(0, 64),
    sent_email: String(data.sent_email || '').trim().slice(0, 200),
    visit_date: (normalizedVisitDates[normalizedVisitDates.length - 1] || '').slice(0, 64),
    visit_dates: normalizedVisitDates,
    real_name: String(data.real_name || '').trim().slice(0, 100),
    age: String(data.age || '').trim().slice(0, 32),
    phone: String(data.phone || '').trim().slice(0, 50),
    memo: String(data.memo || '').trim().slice(0, 1000),
    relevance_links: links,
    source: data.source === 'manual' ? 'manual' : 'auto'
  });
}

export const subscribeRelevanceCustomers = (
  userId: string,
  onUpdate: (customers: RelevanceCustomer[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = 'relevance_customers';
  const q = query(collection(db, path), where('userId', '==', userId));
  return onSnapshot(
    q,
    (querySnapshot) => {
      const mapped: Array<{ sortMs: number; item: RelevanceCustomer }> = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        mapped.push({
          sortMs: toTimestampMs(data.updatedAt || data.createdAt),
          item: {
            id: docSnap.id,
            userId: String(data.userId || userId),
            blog_name: String(data.blog_name || ''),
            author: String(data.author || ''),
            username: String(data.username || ''),
            email: String(data.email || ''),
            relevance_keyword: String(data.relevance_keyword || ''),
            search_keyword: String(data.search_keyword || ''),
            grade: String(data.grade || 'B등급'),
            total_score: typeof data.total_score === 'number' ? data.total_score : 0,
            category: String(data.category || ''),
            followers: String(data.followers || '0'),
            total_posts: String(data.total_posts || '0'),
            is_sent: Boolean(data.is_sent),
            sent_date: String(data.sent_date || ''),
            sent_email: String(data.sent_email || ''),
            visit_date: String(data.visit_date || ''),
            visit_dates: Array.isArray(data.visit_dates)
              ? data.visit_dates.map((d: unknown) => String(d || '').trim()).filter(Boolean)
              : data.visit_date
              ? [String(data.visit_date).trim()].filter(Boolean)
              : [],
            real_name: String(data.real_name || ''),
            age: String(data.age || ''),
            phone: String(data.phone || ''),
            memo: String(data.memo || ''),
            relevance_links: Array.isArray(data.relevance_links) ? data.relevance_links : [],
            source: data.source === 'manual' ? 'manual' : 'auto',
            createdAt: data.createdAt,
            updatedAt: data.updatedAt
          }
        });
      });
      mapped.sort((a, b) => b.sortMs - a.sortMs);
      onUpdate(mapped.map((m) => m.item));
    },
    (err) => {
      console.error('Error in subscribeRelevanceCustomers:', err);
      if (onError) onError(err);
    }
  );
};

export const createManualRelevanceCustomerInDb = async (
  userId: string,
  data: Omit<RelevanceCustomer, 'id' | 'userId'>
): Promise<string> => {
  const docId = buildSafeRelevanceCustomerId(userId, data.username, 'manual');
  const path = `relevance_customers/${docId}`;
  try {
    const payload = buildRelevanceCustomerPayload(userId, { ...data, source: 'manual' });
    await setDoc(doc(db, 'relevance_customers', docId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
};

export const upsertAutoRelevanceCustomerInDb = async (
  userId: string,
  data: Omit<RelevanceCustomer, 'id' | 'userId'>,
  existingDocId?: string
): Promise<string> => {
  const docId = existingDocId || buildSafeRelevanceCustomerId(userId, data.username, 'auto');
  const path = `relevance_customers/${docId}`;
  try {
    const docRef = doc(db, 'relevance_customers', docId);
    const snap = await getDoc(docRef);
    const payload = buildRelevanceCustomerPayload(userId, data);

    if (snap.exists()) {
      const { userId: _uid, source: _src, ...updatableFields } = payload;
      await updateDoc(docRef, {
        ...updatableFields,
        updatedAt: serverTimestamp()
      });
    } else {
      await setDoc(docRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const updateRelevanceCustomerInDb = async (
  docId: string,
  userId: string,
  data: Omit<RelevanceCustomer, 'id' | 'userId'>
): Promise<void> => {
  const path = `relevance_customers/${docId}`;
  try {
    const payload = buildRelevanceCustomerPayload(userId, data);
    const { userId: _uid, source: _src, ...updatableFields } = payload;
    await updateDoc(doc(db, 'relevance_customers', docId), {
      ...updatableFields,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
};

export const deleteRelevanceCustomerFromDb = async (docId: string): Promise<void> => {
  const path = `relevance_customers/${docId}`;
  try {
    await deleteDoc(doc(db, 'relevance_customers', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

export const deleteRelevanceCustomersBatchFromDb = async (docIds: string[]): Promise<void> => {
  for (const id of docIds) {
    await deleteRelevanceCustomerFromDb(id);
  }
};

// Web Competitiveness Index (웹경쟁력 지수관리) Firestore Operations
function sanitizeCompetitivenessConfigPayload(userId: string, config: CompetitivenessScoreConfig) {
  return sanitizeForFirestore({
    userId,
    storeKeywords: (config.storeKeywords || []).map((k) => String(k).trim().slice(0, 100)).filter(Boolean).slice(0, 30),
    targetKeywords: (config.targetKeywords || []).map((k) => String(k).trim().slice(0, 100)).filter(Boolean).slice(0, 30),
    exposureStartDate: String(config.exposureStartDate || '').trim().slice(0, 32),
    exposureEndDate: String(config.exposureEndDate || '').trim().slice(0, 32),
    scoringPeriodDays: Math.min(366, Math.max(0, Number(config.scoringPeriodDays) || 0)),
    pageSize: Math.min(50, Math.max(5, Number(config.pageSize) || 10)),
    maxPages: Math.min(15, Math.max(1, Number(config.maxPages) || 5)),
    weights: {
      page1Weight: Math.max(0, Number(config.weights?.page1Weight ?? 15)),
      page2Weight: Math.max(0, Number(config.weights?.page2Weight ?? 8)),
      page3PlusWeight: Math.max(0, Number(config.weights?.page3PlusWeight ?? 4)),
      dailyPostWeight: Math.max(0, Number(config.weights?.dailyPostWeight ?? 5))
    },
    gradeThresholds: {
      sMin: Math.min(100, Math.max(1, Number(config.gradeThresholds?.sMin ?? 80))),
      aMin: Math.min(100, Math.max(1, Number(config.gradeThresholds?.aMin ?? 60))),
      bMin: Math.min(100, Math.max(1, Number(config.gradeThresholds?.bMin ?? 40)))
    },
    updatedAt: config.updatedAt || new Date().toISOString()
  });
}

export const saveCompetitivenessConfigToDb = async (
  userId: string,
  config: CompetitivenessScoreConfig
): Promise<void> => {
  const path = `web_competitiveness_configs/${userId}`;
  try {
    const docRef = doc(db, 'web_competitiveness_configs', userId);
    const snap = await getDoc(docRef);
    const payload = sanitizeCompetitivenessConfigPayload(userId, config);
    if (snap.exists()) {
      const { userId: _uid, ...updatableFields } = payload;
      await updateDoc(docRef, updatableFields);
    } else {
      await setDoc(docRef, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const subscribeCompetitivenessConfig = (
  userId: string,
  onUpdate: (config: CompetitivenessScoreConfig | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = `web_competitiveness_configs/${userId}`;
  const docRef = doc(db, 'web_competitiveness_configs', userId);
  return onSnapshot(
    docRef,
    (docSnap) => {
      if (!docSnap.exists()) {
        onUpdate(null);
        return;
      }
      const data = docSnap.data();
      onUpdate({
        storeKeywords: Array.isArray(data.storeKeywords) ? data.storeKeywords.map(String) : [],
        targetKeywords: Array.isArray(data.targetKeywords) ? data.targetKeywords.map(String) : [],
        exposureStartDate: String(data.exposureStartDate || ''),
        exposureEndDate: String(data.exposureEndDate || ''),
        scoringPeriodDays: typeof data.scoringPeriodDays === 'number' ? data.scoringPeriodDays : 7,
        pageSize: typeof data.pageSize === 'number' ? data.pageSize : 10,
        maxPages: typeof data.maxPages === 'number' ? data.maxPages : 5,
        weights: {
          page1Weight: Number(data.weights?.page1Weight ?? 15),
          page2Weight: Number(data.weights?.page2Weight ?? 8),
          page3PlusWeight: Number(data.weights?.page3PlusWeight ?? 4),
          dailyPostWeight: Number(data.weights?.dailyPostWeight ?? 5)
        },
        gradeThresholds: {
          sMin: Number(data.gradeThresholds?.sMin ?? 80),
          aMin: Number(data.gradeThresholds?.aMin ?? 60),
          bMin: Number(data.gradeThresholds?.bMin ?? 40)
        },
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined
      });
    },
    (err) => {
      console.error(`Error in subscribeCompetitivenessConfig (${path}):`, err);
      if (onError) onError(err);
    }
  );
};

function buildSafeCompetitivenessSnapshotId(userId: string, dateKey: string): string {
  const userPrefix = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'user';
  const cleanDate = dateKey.replace(/[^0-9-]/g, '').slice(0, 16) || String(Date.now());
  return `wc_${userPrefix}_${cleanDate}`;
}

function sanitizeCompetitivenessSnapshotPayload(
  userId: string,
  snapshot: Omit<WebCompetitivenessSnapshot, 'id' | 'userId'>
) {
  const rawEntries = Object.entries(snapshot.dailyPostsRaw || {})
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 366);
  const compactDailyRaw: Record<
    string,
    {
      count: number;
      byKeyword?: Record<string, number>;
      posts: Array<{ title: string; url: string; blogName: string; keyword: string }>;
    }
  > = {};
  for (const [dKey, entry] of rawEntries) {
    const byKeywordClean: Record<string, number> = {};
    if (entry?.byKeyword && typeof entry.byKeyword === 'object') {
      for (const [kw, cnt] of Object.entries(entry.byKeyword).slice(0, 30)) {
        const cleanKw = String(kw || '').slice(0, 100);
        if (cleanKw) {
          byKeywordClean[cleanKw] = Math.max(0, Number(cnt) || 0);
        }
      }
    }
    compactDailyRaw[String(dKey).slice(0, 16)] = {
      count: Math.max(0, Number(entry?.count) || 0),
      ...(Object.keys(byKeywordClean).length > 0 ? { byKeyword: byKeywordClean } : {}),
      posts: Array.isArray(entry?.posts)
        ? entry.posts.slice(0, 15).map((p) => ({
            title: String(p?.title || '').slice(0, 140),
            url: String(p?.url || '').slice(0, 240),
            blogName: String(p?.blogName || '').slice(0, 80),
            keyword: String(p?.keyword || '').slice(0, 80)
          }))
        : []
    };
  }

  const compactBreakdown = (snapshot.keywordBreakdown || []).slice(0, 30).map((b) => ({
    keyword: String(b.keyword || '').slice(0, 100),
    totalSearchResults: Math.max(0, Number(b.totalSearchResults) || 0),
    totalScanned: Math.max(0, Number(b.totalScanned) || 0),
    totalMatched: Math.max(0, Number(b.totalMatched) || 0),
    bestRank: typeof b.bestRank === 'number' ? b.bestRank : null,
    bestPage: typeof b.bestPage === 'number' ? b.bestPage : null,
    pageCounts: Array.isArray(b.pageCounts) ? b.pageCounts.slice(0, 15).map((n) => Number(n) || 0) : [],
    sharePercent: Number(b.sharePercent) || 0,
    keywordScore: Math.min(100, Math.max(0, Number(b.keywordScore) || 0)),
    matchedPosts: Array.isArray(b.matchedPosts)
      ? b.matchedPosts.slice(0, 40).map((mp) => ({
          rank: Number(mp.rank) || 0,
          page: Number(mp.page) || 1,
          title: String(mp.title || '').slice(0, 140),
          url: String(mp.url || '').slice(0, 240),
          blogName: String(mp.blogName || '').slice(0, 80),
          publishDate: String(mp.publishDate || '').slice(0, 20),
          ...(Array.isArray(mp.matchedStoreKeywords) && mp.matchedStoreKeywords.length > 0
            ? {
                matchedStoreKeywords: mp.matchedStoreKeywords
                  .slice(0, 20)
                  .map((k) => String(k || '').slice(0, 100))
                  .filter(Boolean)
              }
            : {})
        }))
      : []
  }));

  const allTimeByKeywordClean: Record<string, number> = {};
  if (snapshot.allTimeByKeyword && typeof snapshot.allTimeByKeyword === 'object') {
    for (const [kw, cnt] of Object.entries(snapshot.allTimeByKeyword).slice(0, 30)) {
      const cleanKw = String(kw || '').trim().slice(0, 100);
      if (cleanKw) {
        allTimeByKeywordClean[cleanKw] = Math.max(0, Number(cnt) || 0);
      }
    }
  }

  return sanitizeForFirestore({
    userId,
    dateKey: String(snapshot.dateKey || '').slice(0, 32),
    measuredAt: String(snapshot.measuredAt || new Date().toISOString()).slice(0, 64),
    storeKeywords: (snapshot.storeKeywords || []).slice(0, 30).map((k) => String(k).slice(0, 100)),
    targetKeywords: (snapshot.targetKeywords || []).slice(0, 30).map((k) => String(k).slice(0, 100)),
    exposureStartDate: String(snapshot.exposureStartDate || '').slice(0, 32),
    exposureEndDate: String(snapshot.exposureEndDate || '').slice(0, 32),
    scoringPeriodDays: Math.min(366, Math.max(0, Number(snapshot.scoringPeriodDays) || 0)),
    pageSize: Math.min(50, Math.max(5, Number(snapshot.pageSize) || 10)),
    maxPages: Math.min(15, Math.max(1, Number(snapshot.maxPages) || 5)),
    totalAllTimeExposure: Math.max(0, Number(snapshot.totalAllTimeExposure) || 0),
    ...(Object.keys(allTimeByKeywordClean).length > 0 ? { allTimeByKeyword: allTimeByKeywordClean } : {}),
    periodTotalExposure: Math.max(0, Number(snapshot.periodTotalExposure) || 0),
    scoringWindowExposure: Math.max(0, Number(snapshot.scoringWindowExposure) || 0),
    totalTargetMatched: Math.max(0, Number(snapshot.totalTargetMatched) || 0),
    page1TotalCount: Math.max(0, Number(snapshot.page1TotalCount) || 0),
    pageScore: Math.min(100, Math.max(0, Number(snapshot.pageScore) || 0)),
    activityScore: Math.min(100, Math.max(0, Number(snapshot.activityScore) || 0)),
    overallScore: Math.min(100, Math.max(0, Number(snapshot.overallScore) || 0)),
    grade: String(snapshot.grade || 'C등급').slice(0, 32),
    keywordBreakdown: compactBreakdown,
    dailyPostsRaw: compactDailyRaw
  });
}

export const saveCompetitivenessSnapshotToDb = async (
  userId: string,
  snapshot: Omit<WebCompetitivenessSnapshot, 'id' | 'userId'>
): Promise<string> => {
  const docId = buildSafeCompetitivenessSnapshotId(userId, snapshot.dateKey);
  const path = `web_competitiveness_snapshots/${docId}`;
  try {
    const docRef = doc(db, 'web_competitiveness_snapshots', docId);
    const snap = await getDoc(docRef);
    const payload = sanitizeCompetitivenessSnapshotPayload(userId, snapshot);

    if (snap.exists()) {
      const { userId: _uid, ...updatableFields } = payload;
      await updateDoc(docRef, {
        ...updatableFields,
        updatedAt: serverTimestamp()
      });
    } else {
      await setDoc(docRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const subscribeCompetitivenessSnapshots = (
  userId: string,
  onUpdate: (snapshots: WebCompetitivenessSnapshot[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = 'web_competitiveness_snapshots';
  const q = query(collection(db, path), where('userId', '==', userId));
  return onSnapshot(
    q,
    (querySnapshot) => {
      const list: WebCompetitivenessSnapshot[] = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        list.push({
          id: docSnap.id,
          userId: String(data.userId || userId),
          dateKey: String(data.dateKey || ''),
          measuredAt: String(data.measuredAt || ''),
          storeKeywords: Array.isArray(data.storeKeywords) ? data.storeKeywords : [],
          targetKeywords: Array.isArray(data.targetKeywords) ? data.targetKeywords : [],
          exposureStartDate: String(data.exposureStartDate || ''),
          exposureEndDate: String(data.exposureEndDate || ''),
          scoringPeriodDays: Number(data.scoringPeriodDays ?? 7),
          pageSize: Number(data.pageSize ?? 10),
          maxPages: Number(data.maxPages ?? 5),
          totalAllTimeExposure: Number(data.totalAllTimeExposure ?? 0),
          ...(data.allTimeByKeyword && typeof data.allTimeByKeyword === 'object'
            ? { allTimeByKeyword: data.allTimeByKeyword }
            : {}),
          periodTotalExposure: Number(data.periodTotalExposure ?? 0),
          scoringWindowExposure: Number(data.scoringWindowExposure ?? 0),
          totalTargetMatched: Number(data.totalTargetMatched ?? 0),
          page1TotalCount: Number(data.page1TotalCount ?? 0),
          pageScore: Number(data.pageScore ?? 0),
          activityScore: Number(data.activityScore ?? 0),
          overallScore: Number(data.overallScore ?? 0),
          grade: String(data.grade || 'C등급'),
          keywordBreakdown: Array.isArray(data.keywordBreakdown) ? data.keywordBreakdown : [],
          dailyPostsRaw: data.dailyPostsRaw && typeof data.dailyPostsRaw === 'object' ? data.dailyPostsRaw : {},
          createdAt: data.createdAt,
          updatedAt: data.updatedAt
        });
      });
      list.sort((a, b) => b.dateKey.localeCompare(a.dateKey) || toTimestampMs(b.updatedAt) - toTimestampMs(a.updatedAt));
      onUpdate(list);
    },
    (err) => {
      console.error('Error in subscribeCompetitivenessSnapshots:', err);
      if (onError) onError(err);
    }
  );
};

export const deleteCompetitivenessSnapshotFromDb = async (docId: string): Promise<void> => {
  const path = `web_competitiveness_snapshots/${docId}`;
  try {
    await deleteDoc(doc(db, 'web_competitiveness_snapshots', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

// One-time migration from legacy browser localStorage to Firebase Firestore
const LEGACY_LOCAL_STORAGE_KEYS = [
  'tracked_keywords_v1',
  'blog_db_saved_searches_v1',
  'relevance_customers_v1',
  'aesthetic_templates_v3',
  'storeKeyword',
  'blog_search_history_v1',
  'rank_snapshots_v1',
  'naver_ad_credentials_v1',
  'web_competitiveness_config_v1',
  'web_competitiveness_snapshots_v1'
] as const;

export function clearLegacyDomainLocalStorage(): void {
  if (typeof window === 'undefined') return;
  for (const key of LEGACY_LOCAL_STORAGE_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
}

function readLocalJson<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export const migrateLegacyLocalStorageToFirebase = async (userId: string): Promise<number> => {
  if (typeof window === 'undefined') return 0;
  let migratedCount = 0;

  try {
    // 1. User settings (storeKeyword, trackedKeywords, emailTemplates)
    const localStoreKw = localStorage.getItem('storeKeyword') || '';
    const localTracked = readLocalJson<string[]>('tracked_keywords_v1');
    const localTemplates = readLocalJson<EmailTemplate[]>('aesthetic_templates_v3');
    if (localStoreKw || (Array.isArray(localTracked) && localTracked.length > 0) || (Array.isArray(localTemplates) && localTemplates.length > 0)) {
      const existingSettings = await getUserSettingsFromDb(userId);
      const patch: UserSettings = {};
      if (localStoreKw && !existingSettings?.storeKeyword) patch.storeKeyword = localStoreKw;
      if (Array.isArray(localTracked) && localTracked.length > 0 && (!existingSettings?.trackedKeywords || existingSettings.trackedKeywords.length === 0)) {
        patch.trackedKeywords = localTracked;
      }
      if (Array.isArray(localTemplates) && localTemplates.length > 0 && (!existingSettings?.emailTemplates || existingSettings.emailTemplates.length === 0)) {
        patch.emailTemplates = localTemplates;
      }
      if (Object.keys(patch).length > 0) {
        await saveUserSettingsToDb(userId, patch);
        migratedCount++;
      }
    }

    // 2. Naver Ad API credentials
    const localNaverCreds = readLocalJson<NaverAdCredentials>('naver_ad_credentials_v1');
    if (localNaverCreds && localNaverCreds.customerId && localNaverCreds.accessLicense && localNaverCreds.secretKey) {
      const existingNaverSnap = await getDoc(doc(db, 'naver_api_settings', userId));
      if (!existingNaverSnap.exists()) {
        await saveNaverApiSettingsToDb(userId, localNaverCreds);
        migratedCount++;
      }
    }

    // 3. Saved searches (DB Excel Ledger)
    const localSavedSearches = readLocalJson<SavedSearch[]>('blog_db_saved_searches_v1');
    if (Array.isArray(localSavedSearches) && localSavedSearches.length > 0) {
      const unsyncedBatches = localSavedSearches.filter(
        (s) => (!s.id || s.id.startsWith('local_') || s.userId === 'local_user') && Array.isArray(s.results) && s.results.length > 0
      );
      for (const batch of unsyncedBatches.slice(0, 30)) {
        await saveSearchResult(userId, batch.keyword || '검색어 미지정', batch.results);
        migratedCount++;
      }
    }

    // 4. Relevance CRM customers
    const localCustomers = readLocalJson<RelevanceCustomer[]>('relevance_customers_v1');
    if (Array.isArray(localCustomers) && localCustomers.length > 0) {
      const unsyncedCustomers = localCustomers.filter((c) => !c.id || c.id.startsWith('local_'));
      for (const cust of unsyncedCustomers.slice(0, 100)) {
        const { id: oldId, userId: _oldUid, createdAt: _ca, updatedAt: _ua, ...rest } = cust;
        if (cust.source === 'manual' || oldId?.startsWith('local_manual_')) {
          await createManualRelevanceCustomerInDb(userId, { ...rest, source: 'manual' });
        } else {
          await upsertAutoRelevanceCustomerInDb(userId, { ...rest, source: 'auto' });
        }
        migratedCount++;
      }
    }

    // 5. Web Competitiveness config
    const localWcConfig = readLocalJson<CompetitivenessScoreConfig>('web_competitiveness_config_v1');
    if (localWcConfig && (localWcConfig.storeKeywords?.length > 0 || localWcConfig.targetKeywords?.length > 0)) {
      const existingCfgSnap = await getDoc(doc(db, 'web_competitiveness_configs', userId));
      if (!existingCfgSnap.exists()) {
        await saveCompetitivenessConfigToDb(userId, localWcConfig);
        migratedCount++;
      }
    }

    // 6. Web Competitiveness snapshots
    const localWcSnapshots = readLocalJson<WebCompetitivenessSnapshot[]>('web_competitiveness_snapshots_v1');
    if (Array.isArray(localWcSnapshots) && localWcSnapshots.length > 0) {
      const unsyncedSnaps = localWcSnapshots.filter((s) => !s.id || s.id.startsWith('local_'));
      for (const snap of unsyncedSnaps.slice(0, 60)) {
        const { id: _id, userId: _uid, createdAt: _ca, updatedAt: _ua, ...rest } = snap;
        await saveCompetitivenessSnapshotToDb(userId, rest);
        migratedCount++;
      }
    }

    // 7. Rank snapshots (legacy local-only)
    const localRankSnaps = readLocalJson<RankSnapshot[]>('rank_snapshots_v1');
    if (Array.isArray(localRankSnaps) && localRankSnaps.length > 0) {
      const existingRankDocs = await getDocs(query(collection(db, 'rank_snapshots'), where('userId', '==', userId)));
      const existingKeys = new Set(
        existingRankDocs.docs.map((d) => `${d.data().keyword || ''}_${d.data().timestamp || ''}`)
      );
      for (const rs of localRankSnaps.slice(0, 30)) {
        const key = `${rs.keyword || ''}_${rs.timestamp || ''}`;
        if (!existingKeys.has(key)) {
          await saveRankSnapshotToDb(userId, rs);
          migratedCount++;
        }
      }
    }

    // 8. Search history (legacy local-only)
    const localHistory = readLocalJson<SearchHistoryItem[]>('blog_search_history_v1');
    if (Array.isArray(localHistory) && localHistory.length > 0) {
      const existingHistDocs = await getDocs(query(collection(db, 'search_history'), where('userId', '==', userId)));
      const existingKeys = new Set(
        existingHistDocs.docs.map((d) => `${d.data().keyword || ''}_${d.data().timestamp || ''}`)
      );
      for (const hist of localHistory.slice(0, 30)) {
        const key = `${hist.keyword || ''}_${hist.timestamp || ''}`;
        if (!existingKeys.has(key)) {
          await saveSearchHistoryToDb(userId, hist);
          migratedCount++;
        }
      }
    }

    clearLegacyDomainLocalStorage();
  } catch (err) {
    console.error('Legacy localStorage migration warning:', err);
  }

  return migratedCount;
};

// Place Score Index (플레이스 점수) Firestore Operations
function sanitizePlaceScoreConfigPayload(userId: string, config: PlaceScoreConfig) {
  return sanitizeForFirestore({
    userId,
    storePlaces: (config.storePlaces || [])
      .map((sp) => ({
        storeKeyword: String(sp?.storeKeyword || '').trim().slice(0, 100),
        placeUrl: String(sp?.placeUrl || '').trim().slice(0, 400)
      }))
      .filter((sp) => sp.storeKeyword || sp.placeUrl)
      .slice(0, 30),
    targetKeywords: (config.targetKeywords || [])
      .map((k) => String(k).trim().slice(0, 100))
      .filter(Boolean)
      .slice(0, 30),
    exposureStartDate: String(config.exposureStartDate || '').trim().slice(0, 32),
    exposureEndDate: String(config.exposureEndDate || '').trim().slice(0, 32),
    maxRankScan: Math.min(30, Math.max(5, Number(config.maxRankScan) || 30)),
    weights: {
      rankTop3Score: Math.min(100, Math.max(0, Number(config.weights?.rankTop3Score ?? 60))),
      rankTop5Score: Math.min(100, Math.max(0, Number(config.weights?.rankTop5Score ?? 48))),
      rankTop15Score: Math.min(100, Math.max(0, Number(config.weights?.rankTop15Score ?? 32))),
      rankTop30Score: Math.min(100, Math.max(0, Number(config.weights?.rankTop30Score ?? 16))),
      reviewCompetitivenessMax: Math.min(100, Math.max(0, Number(config.weights?.reviewCompetitivenessMax ?? 25))),
      profileQualityMax: Math.min(100, Math.max(0, Number(config.weights?.profileQualityMax ?? 15))),
      targetReviewBenchmark: Math.min(50000, Math.max(20, Number(config.weights?.targetReviewBenchmark ?? 500)))
    },
    gradeThresholds: {
      sMin: Math.min(100, Math.max(1, Number(config.gradeThresholds?.sMin ?? 80))),
      aMin: Math.min(100, Math.max(1, Number(config.gradeThresholds?.aMin ?? 60))),
      bMin: Math.min(100, Math.max(1, Number(config.gradeThresholds?.bMin ?? 40)))
    },
    updatedAt: config.updatedAt || new Date().toISOString()
  });
}

export const savePlaceScoreConfigToDb = async (
  userId: string,
  config: PlaceScoreConfig
): Promise<void> => {
  const path = `place_score_configs/${userId}`;
  try {
    const docRef = doc(db, 'place_score_configs', userId);
    const snap = await getDoc(docRef);
    const payload = sanitizePlaceScoreConfigPayload(userId, config);
    if (snap.exists()) {
      const { userId: _uid, ...updatableFields } = payload;
      await updateDoc(docRef, updatableFields);
    } else {
      await setDoc(docRef, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const subscribePlaceScoreConfig = (
  userId: string,
  onUpdate: (config: PlaceScoreConfig | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = `place_score_configs/${userId}`;
  const docRef = doc(db, 'place_score_configs', userId);
  return onSnapshot(
    docRef,
    (docSnap) => {
      if (!docSnap.exists()) {
        onUpdate(null);
        return;
      }
      const data = docSnap.data();
      onUpdate({
        storePlaces: Array.isArray(data.storePlaces)
          ? data.storePlaces.map((sp: any) => ({
              storeKeyword: String(sp?.storeKeyword || ''),
              placeUrl: String(sp?.placeUrl || '')
            }))
          : [],
        targetKeywords: Array.isArray(data.targetKeywords) ? data.targetKeywords.map(String) : [],
        exposureStartDate: String(data.exposureStartDate || ''),
        exposureEndDate: String(data.exposureEndDate || ''),
        maxRankScan: typeof data.maxRankScan === 'number' ? data.maxRankScan : 30,
        weights: {
          rankTop3Score: Number(data.weights?.rankTop3Score ?? 60),
          rankTop5Score: Number(data.weights?.rankTop5Score ?? 48),
          rankTop15Score: Number(data.weights?.rankTop15Score ?? 32),
          rankTop30Score: Number(data.weights?.rankTop30Score ?? 16),
          reviewCompetitivenessMax: Number(data.weights?.reviewCompetitivenessMax ?? 25),
          profileQualityMax: Number(data.weights?.profileQualityMax ?? 15),
          targetReviewBenchmark: Number(data.weights?.targetReviewBenchmark ?? 500)
        },
        gradeThresholds: {
          sMin: Number(data.gradeThresholds?.sMin ?? 80),
          aMin: Number(data.gradeThresholds?.aMin ?? 60),
          bMin: Number(data.gradeThresholds?.bMin ?? 40)
        },
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined
      });
    },
    (err) => {
      console.error(`Error in subscribePlaceScoreConfig (${path}):`, err);
      if (onError) onError(err);
    }
  );
};

function buildSafePlaceScoreSnapshotId(userId: string, dateKey: string): string {
  const userPrefix = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'user';
  const cleanDate = dateKey.replace(/[^0-9-]/g, '').slice(0, 16) || String(Date.now());
  return `ps_${userPrefix}_${cleanDate}`;
}

function sanitizePlaceScoreSnapshotPayload(
  userId: string,
  snapshot: Omit<PlaceScoreSnapshot, 'id' | 'userId'>
) {
  return sanitizeForFirestore({
    userId,
    dateKey: String(snapshot.dateKey || '').slice(0, 32),
    measuredAt: String(snapshot.measuredAt || new Date().toISOString()).slice(0, 64),
    storePlaces: (snapshot.storePlaces || []).slice(0, 30).map((sp) => ({
      storeKeyword: String(sp?.storeKeyword || '').slice(0, 100),
      placeUrl: String(sp?.placeUrl || '').slice(0, 400)
    })),
    targetKeywords: (snapshot.targetKeywords || []).slice(0, 30).map((k) => String(k).slice(0, 100)),
    maxRankScan: Math.min(30, Math.max(5, Number(snapshot.maxRankScan) || 30)),
    storeProfiles: (snapshot.storeProfiles || []).slice(0, 30).map((p) => ({
      storeKeyword: String(p.storeKeyword || '').slice(0, 100),
      placeUrl: String(p.placeUrl || '').slice(0, 400),
      placeId: String(p.placeId || '').slice(0, 32),
      placeName: String(p.placeName || '').slice(0, 120),
      category: String(p.category || '').slice(0, 80),
      roadAddress: String(p.roadAddress || '').slice(0, 200),
      visitorReviews: Math.max(0, Number(p.visitorReviews) || 0),
      blogReviews: Math.max(0, Number(p.blogReviews) || 0),
      totalReviews: Math.max(0, Number(p.totalReviews) || 0),
      rating: typeof p.rating === 'number' && p.rating >= 0 && p.rating <= 5 ? p.rating : null,
      textReviews: Math.max(0, Number(p.textReviews) || 0),
      hasBooking: Boolean(p.hasBooking),
      hasTalktalk: Boolean(p.hasTalktalk),
      missingFields: Array.isArray(p.missingFields) ? p.missingFields.slice(0, 10).map((m) => String(m).slice(0, 40)) : [],
      completenessPercent: Math.min(100, Math.max(0, Number(p.completenessPercent) || 0)),
      ...(p.error ? { error: String(p.error).slice(0, 200) } : {})
    })),
    keywordBreakdowns: (snapshot.keywordBreakdowns || []).slice(0, 200).map((b) => ({
      storeKeyword: String(b.storeKeyword || '').slice(0, 100),
      placeId: String(b.placeId || '').slice(0, 32),
      placeName: String(b.placeName || '').slice(0, 120),
      targetKeyword: String(b.targetKeyword || '').slice(0, 100),
      totalPlaces: Math.max(0, Number(b.totalPlaces) || 0),
      scannedCount: Math.max(0, Number(b.scannedCount) || 0),
      rank: typeof b.rank === 'number' && b.rank >= 1 ? Math.min(100, b.rank) : null,
      myVisitorReviews: Math.max(0, Number(b.myVisitorReviews) || 0),
      myBlogReviews: Math.max(0, Number(b.myBlogReviews) || 0),
      myTotalReviews: Math.max(0, Number(b.myTotalReviews) || 0),
      avgTop5Reviews: Math.max(0, Number(b.avgTop5Reviews) || 0),
      avgTop5VisitorReviews: Math.max(0, Number(b.avgTop5VisitorReviews) || 0),
      avgTop5BlogReviews: Math.max(0, Number(b.avgTop5BlogReviews) || 0),
      topCompetitors: Array.isArray(b.topCompetitors)
        ? b.topCompetitors.slice(0, 20).map((c) => ({
            rank: Number(c.rank) || 0,
            placeId: String(c.placeId || '').slice(0, 32),
            name: String(c.name || '').slice(0, 120),
            category: String(c.category || '').slice(0, 80),
            roadAddress: String(c.roadAddress || '').slice(0, 200),
            visitorReviews: Math.max(0, Number(c.visitorReviews) || 0),
            blogReviews: Math.max(0, Number(c.blogReviews) || 0),
            totalReviews: Math.max(0, Number(c.totalReviews) || 0),
            rating: typeof c.rating === 'number' && c.rating >= 0 && c.rating <= 5 ? c.rating : null
          }))
        : [],
      rankScore: Math.min(100, Math.max(0, Number(b.rankScore) || 0)),
      reviewScore: Math.min(100, Math.max(0, Number(b.reviewScore) || 0)),
      profileScore: Math.min(100, Math.max(0, Number(b.profileScore) || 0)),
      totalScore: Math.min(100, Math.max(0, Number(b.totalScore) || 0)),
      source: b.source === 'mobile_fallback' ? 'mobile_fallback' : 'graphql'
    })),
    overallRankScore: Math.min(100, Math.max(0, Number(snapshot.overallRankScore) || 0)),
    overallReviewScore: Math.min(100, Math.max(0, Number(snapshot.overallReviewScore) || 0)),
    overallProfileScore: Math.min(100, Math.max(0, Number(snapshot.overallProfileScore) || 0)),
    overallScore: Math.min(100, Math.max(0, Number(snapshot.overallScore) || 0)),
    grade: String(snapshot.grade || 'C등급').slice(0, 32),
    totalReviewsSum: Math.max(0, Number(snapshot.totalReviewsSum) || 0),
    avgRating:
      typeof snapshot.avgRating === 'number' && snapshot.avgRating >= 0 && snapshot.avgRating <= 5
        ? snapshot.avgRating
        : null,
    bestRank:
      typeof snapshot.bestRank === 'number' && snapshot.bestRank >= 1 && snapshot.bestRank <= 100
        ? snapshot.bestRank
        : null,
    top5KeywordCount: Math.max(0, Number(snapshot.top5KeywordCount) || 0)
  });
}

export const savePlaceScoreSnapshotToDb = async (
  userId: string,
  snapshot: Omit<PlaceScoreSnapshot, 'id' | 'userId'>
): Promise<string> => {
  const docId = buildSafePlaceScoreSnapshotId(userId, snapshot.dateKey);
  const path = `place_score_snapshots/${docId}`;
  try {
    const docRef = doc(db, 'place_score_snapshots', docId);
    const snap = await getDoc(docRef);
    const payload = sanitizePlaceScoreSnapshotPayload(userId, snapshot);

    if (snap.exists()) {
      const { userId: _uid, ...updatableFields } = payload;
      await updateDoc(docRef, {
        ...updatableFields,
        updatedAt: serverTimestamp()
      });
    } else {
      await setDoc(docRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const subscribePlaceScoreSnapshots = (
  userId: string,
  onUpdate: (snapshots: PlaceScoreSnapshot[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = 'place_score_snapshots';
  const q = query(collection(db, path), where('userId', '==', userId));
  return onSnapshot(
    q,
    (querySnapshot) => {
      const list: PlaceScoreSnapshot[] = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        list.push({
          id: docSnap.id,
          userId: String(data.userId || userId),
          dateKey: String(data.dateKey || ''),
          measuredAt: String(data.measuredAt || ''),
          storePlaces: Array.isArray(data.storePlaces) ? data.storePlaces : [],
          targetKeywords: Array.isArray(data.targetKeywords) ? data.targetKeywords : [],
          maxRankScan: Number(data.maxRankScan ?? 30),
          storeProfiles: Array.isArray(data.storeProfiles) ? data.storeProfiles : [],
          keywordBreakdowns: Array.isArray(data.keywordBreakdowns) ? data.keywordBreakdowns : [],
          overallRankScore: Number(data.overallRankScore ?? 0),
          overallReviewScore: Number(data.overallReviewScore ?? 0),
          overallProfileScore: Number(data.overallProfileScore ?? 0),
          overallScore: Number(data.overallScore ?? 0),
          grade: String(data.grade || 'C등급'),
          totalReviewsSum: Number(data.totalReviewsSum ?? 0),
          avgRating: typeof data.avgRating === 'number' ? data.avgRating : null,
          bestRank: typeof data.bestRank === 'number' ? data.bestRank : null,
          top5KeywordCount: Number(data.top5KeywordCount ?? 0),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt
        });
      });
      list.sort(
        (a, b) => b.dateKey.localeCompare(a.dateKey) || toTimestampMs(b.updatedAt) - toTimestampMs(a.updatedAt)
      );
      onUpdate(list);
    },
    (err) => {
      console.error('Error in subscribePlaceScoreSnapshots:', err);
      if (onError) onError(err);
    }
  );
};

export const deletePlaceScoreSnapshotFromDb = async (docId: string): Promise<void> => {
  const path = `place_score_snapshots/${docId}`;
  try {
    await deleteDoc(doc(db, 'place_score_snapshots', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

// Gmail Outreach Stats Cache (Synced Summary per User)
export const saveGmailOutreachCacheToDb = async (
  userId: string,
  stats: GmailOutreachStats
): Promise<void> => {
  const path = `gmail_outreach_cache/${userId}`;
  try {
    const cleanThreads: OutreachThreadSummary[] = (stats.threads || []).slice(0, 100).map((t) => ({
      threadId: String(t.threadId || '').slice(0, 128),
      recipientEmail: String(t.recipientEmail || '').slice(0, 200),
      recipientName: String(t.recipientName || '').slice(0, 120),
      subject: String(t.subject || '').slice(0, 300),
      sentAt: String(t.sentAt || '').slice(0, 64),
      sentAtMs: Number(t.sentAtMs) || 0,
      hasReply: Boolean(t.hasReply),
      replyCount: Math.max(0, Number(t.replyCount) || 0),
      ...(t.lastReplyAt ? { lastReplyAt: String(t.lastReplyAt).slice(0, 64) } : {}),
      ...(typeof t.lastReplyAtMs === 'number' ? { lastReplyAtMs: t.lastReplyAtMs } : {}),
      ...(t.lastReplyFrom ? { lastReplyFrom: String(t.lastReplyFrom).slice(0, 200) } : {}),
      ...(t.lastReplySnippet ? { lastReplySnippet: String(t.lastReplySnippet).slice(0, 400) } : {}),
      ...(typeof t.isBounced === 'boolean' ? { isBounced: t.isBounced } : {}),
      ...(t.bounceReason ? { bounceReason: String(t.bounceReason).slice(0, 300) } : {}),
      matchReason:
        t.matchReason === 'app-thread' || t.matchReason === 'known-blogger'
          ? t.matchReason
          : 'outreach-filter',
      gmailUrl: String(t.gmailUrl || '').slice(0, 300)
    }));

    const payload = sanitizeForFirestore({
      userId,
      sentCount: Math.min(10000, Math.max(0, Number(stats.sentCount) || 0)),
      repliedCount: Math.min(10000, Math.max(0, Number(stats.repliedCount) || 0)),
      filteredOutCount: Math.min(10000, Math.max(0, Number(stats.filteredOutCount) || 0)),
      lastSyncedAt: String(stats.lastSyncedAt || new Date().toISOString()).slice(0, 64),
      threads: cleanThreads,
      updatedAt: serverTimestamp()
    });

    await setDoc(doc(db, 'gmail_outreach_cache', userId), payload, { merge: true });
  } catch (error) {
    console.warn(`Gmail outreach cache save notice (${path}):`, error);
  }
};

export const subscribeGmailOutreachCache = (
  userId: string,
  onUpdate: (stats: GmailOutreachStats | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe => {
  const path = `gmail_outreach_cache/${userId}`;
  return onSnapshot(
    doc(db, 'gmail_outreach_cache', userId),
    (docSnap) => {
      if (!docSnap.exists()) {
        onUpdate(null);
        return;
      }
      const data = docSnap.data();
      onUpdate({
        sentCount: Number(data.sentCount) || 0,
        repliedCount: Number(data.repliedCount) || 0,
        filteredOutCount: Number(data.filteredOutCount) || 0,
        lastSyncedAt: String(data.lastSyncedAt || ''),
        threads: Array.isArray(data.threads) ? (data.threads as OutreachThreadSummary[]) : []
      });
    },
    (err) => {
      console.error(`Error in subscribeGmailOutreachCache (${path}):`, err);
      if (onError) onError(err);
    }
  );
};



