import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, User } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly'
] as const;

const createGmailProvider = (loginHint?: string | null) => {
  const provider = new GoogleAuthProvider();
  for (const scope of GMAIL_SCOPES) {
    provider.addScope(scope);
  }
  if (loginHint && loginHint.trim()) {
    provider.setCustomParameters({
      login_hint: loginHint.trim(),
      include_granted_scopes: 'true'
    });
  } else {
    provider.setCustomParameters({
      prompt: 'select_account',
      include_granted_scopes: 'true'
    });
  }
  return provider;
};

const basicGoogleProvider = new GoogleAuthProvider();
basicGoogleProvider.setCustomParameters({
  prompt: 'select_account'
});

let isSigningIn = false;
// Keep access token strictly in memory (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let tokenExpiresAtMs = 0;
let cachedTokenUid: string | null = null;

const GMAIL_GRANTED_FLAG_PREFIX = 'gmail_permission_granted_';
const TOKEN_CHANNEL_NAME = 'influencer_gmail_token_channel';

type TokenChannelMessage =
  | { type: 'TOKEN_REQUEST'; uid: string }
  | { type: 'TOKEN_READY'; uid: string; accessToken: string; expiresAtMs: number }
  | { type: 'TOKEN_CLEAR'; uid?: string };

const crossTabListeners = new Set<(payload: { uid: string; accessToken: string; expiresAtMs: number }) => void>();
let tokenChannel: BroadcastChannel | null = null;

const getTokenChannel = (): BroadcastChannel | null => {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (tokenChannel) return tokenChannel;
  try {
    tokenChannel = new BroadcastChannel(TOKEN_CHANNEL_NAME);
    tokenChannel.onmessage = (event: MessageEvent<TokenChannelMessage>) => {
      const data = event?.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'TOKEN_REQUEST') {
        const remaining = getTokenRemainingMs();
        if (cachedAccessToken && cachedTokenUid && data.uid === cachedTokenUid && remaining > 5 * 60 * 1000) {
          try {
            tokenChannel?.postMessage({
              type: 'TOKEN_READY',
              uid: cachedTokenUid,
              accessToken: cachedAccessToken,
              expiresAtMs: tokenExpiresAtMs
            } satisfies TokenChannelMessage);
          } catch {
            // ignore channel errors
          }
        }
        return;
      }

      if (data.type === 'TOKEN_READY') {
        if (!data.accessToken || !data.uid || data.expiresAtMs <= Date.now() + 60 * 1000) return;
        const currentUid = auth.currentUser?.uid;
        if (currentUid && currentUid !== data.uid) return;
        if (!cachedAccessToken || data.expiresAtMs > tokenExpiresAtMs) {
          cachedAccessToken = data.accessToken;
          tokenExpiresAtMs = data.expiresAtMs;
          cachedTokenUid = data.uid;
          markGmailPermissionGranted(data.uid);
          crossTabListeners.forEach((cb) => cb({
            uid: data.uid,
            accessToken: data.accessToken,
            expiresAtMs: data.expiresAtMs
          }));
        }
        return;
      }

      if (data.type === 'TOKEN_CLEAR') {
        if (!data.uid || data.uid === cachedTokenUid) {
          cachedAccessToken = null;
          tokenExpiresAtMs = 0;
          cachedTokenUid = null;
        }
      }
    };
  } catch {
    tokenChannel = null;
  }
  return tokenChannel;
};

// Initialize channel eagerly on client load so open tabs can respond to TOKEN_REQUEST
if (typeof window !== 'undefined') {
  getTokenChannel();
}

export const subscribeCrossTabTokenUpdates = (
  cb: (payload: { uid: string; accessToken: string; expiresAtMs: number }) => void
): (() => void) => {
  getTokenChannel();
  crossTabListeners.add(cb);
  return () => {
    crossTabListeners.delete(cb);
  };
};

const broadcastTokenUpdate = (uid: string | null, accessToken: string, expiresAtMs: number) => {
  if (!uid || !accessToken) return;
  const ch = getTokenChannel();
  if (!ch) return;
  try {
    ch.postMessage({
      type: 'TOKEN_READY',
      uid,
      accessToken,
      expiresAtMs
    } satisfies TokenChannelMessage);
  } catch {
    // ignore
  }
};

export const requestTokenFromOpenTabs = async (uid?: string | null): Promise<string | null> => {
  const targetUid = uid || auth.currentUser?.uid;
  if (!targetUid) return null;
  if (cachedAccessToken && cachedTokenUid === targetUid && getTokenRemainingMs() > 5 * 60 * 1000) {
    return cachedAccessToken;
  }
  const ch = getTokenChannel();
  if (!ch) return null;

  return await new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (tok: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timerId);
      unsub();
      resolve(tok);
    };

    const unsub = subscribeCrossTabTokenUpdates((payload) => {
      if (payload.uid === targetUid && payload.accessToken) {
        finish(payload.accessToken);
      }
    });

    const timerId = window.setTimeout(() => finish(null), 280);
    try {
      ch.postMessage({ type: 'TOKEN_REQUEST', uid: targetUid } satisfies TokenChannelMessage);
    } catch {
      finish(null);
    }
  });
};

export const markGmailPermissionGranted = (uid?: string | null) => {
  if (!uid) return;
  try {
    localStorage.setItem(`${GMAIL_GRANTED_FLAG_PREFIX}${uid}`, '1');
  } catch {
    // ignore storage quota errors
  }
};

export const clearGmailPermissionGranted = (uid?: string | null) => {
  if (!uid) return;
  try {
    localStorage.removeItem(`${GMAIL_GRANTED_FLAG_PREFIX}${uid}`);
  } catch {
    // ignore
  }
};

export const hasGmailPermissionGranted = (uid?: string | null): boolean => {
  if (!uid) return false;
  try {
    return localStorage.getItem(`${GMAIL_GRANTED_FLAG_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
};

export const getTokenRemainingMs = (): number => {
  if (!cachedAccessToken || !tokenExpiresAtMs) return 0;
  return Math.max(0, tokenExpiresAtMs - Date.now());
};

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}

interface GisWindow {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          hint?: string;
          prompt?: string;
          include_granted_scopes?: boolean;
          callback: (response: GisTokenResponse) => void;
          error_callback?: (error: { type?: string; message?: string }) => void;
        }) => {
          requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
        };
      };
    };
  };
}

let gisLoadPromise: Promise<boolean> | null = null;

const loadGisScript = (): Promise<boolean> => {
  if (typeof window === 'undefined') return Promise.resolve(false);
  const w = window as unknown as GisWindow;
  if (w.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve(true);
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearInterval(pollId);
      window.clearTimeout(timeoutId);
      if (!ok) {
        gisLoadPromise = null;
      }
      resolve(ok);
    };

    const pollId = window.setInterval(() => {
      if ((window as unknown as GisWindow).google?.accounts?.oauth2?.initTokenClient) {
        finish(true);
      }
    }, 100);

    const timeoutId = window.setTimeout(() => {
      finish(Boolean((window as unknown as GisWindow).google?.accounts?.oauth2?.initTokenClient));
    }, 5000);

    const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => {
        finish(Boolean((window as unknown as GisWindow).google?.accounts?.oauth2?.initTokenClient));
      }, { once: true });
      existing.addEventListener('error', () => finish(false), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => finish(Boolean((window as unknown as GisWindow).google?.accounts?.oauth2?.initTokenClient));
    script.onerror = () => finish(false);
    document.head.appendChild(script);
  });

  return gisLoadPromise;
};

let silentRefreshInFlight: Promise<string | null> | null = null;
let silentRefreshDisabledForSession = false;

/**
 * Attempts silent in-memory Gmail OAuth access token acquisition via sibling tabs or GIS (prompt: 'none')
 * for an already signed-in Google user who previously granted Gmail permissions.
 */
export const silentGmailTokenRefresh = async (
  email?: string | null,
  uid?: string | null
): Promise<string | null> => {
  const activeUid = uid || auth.currentUser?.uid || null;
  const cleanEmail = String(email || auth.currentUser?.email || '').trim();
  if (!cleanEmail) return null;

  if (cachedAccessToken && (!activeUid || !cachedTokenUid || cachedTokenUid === activeUid) && getTokenRemainingMs() > 5 * 60 * 1000) {
    return cachedAccessToken;
  }

  if (silentRefreshInFlight) return silentRefreshInFlight;

  silentRefreshInFlight = (async () => {
    try {
      // 1. Check if another open browser tab already holds a valid in-memory token for this uid
      if (activeUid) {
        const siblingToken = await requestTokenFromOpenTabs(activeUid);
        if (siblingToken) {
          silentRefreshDisabledForSession = false;
          return siblingToken;
        }
      }

      // Stop repeated automatic popups (e.g. origin_mismatch or closed popup) until manual sign-in succeeds
      if (silentRefreshDisabledForSession) return null;

      // 2. Try Google Identity Services silent token acquisition
      const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
      if (!clientId) return null;

      const loaded = await loadGisScript();
      const oauth2 = (window as unknown as GisWindow).google?.accounts?.oauth2;
      if (!loaded || !oauth2?.initTokenClient) return null;

      return await new Promise<string | null>((resolve) => {
        let settled = false;
        const finish = (tokenVal: string | null) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timerId);
          if (tokenVal) {
            silentRefreshDisabledForSession = false;
          } else {
            silentRefreshDisabledForSession = true;
          }
          resolve(tokenVal);
        };

        const timerId = window.setTimeout(() => finish(null), 8000);

        try {
          const client = oauth2.initTokenClient({
            client_id: clientId,
            scope: GMAIL_SCOPES.join(' '),
            hint: cleanEmail,
            prompt: 'none',
            include_granted_scopes: true,
            callback: (resp: GisTokenResponse) => {
              if (resp?.access_token && !resp.error) {
                const expiresSec = Math.max(300, Number(resp.expires_in) || 3600);
                cachedAccessToken = resp.access_token;
                tokenExpiresAtMs = Date.now() + expiresSec * 1000;
                cachedTokenUid = activeUid;
                if (activeUid) {
                  markGmailPermissionGranted(activeUid);
                  broadcastTokenUpdate(activeUid, cachedAccessToken, tokenExpiresAtMs);
                }
                finish(resp.access_token);
              } else {
                finish(null);
              }
            },
            error_callback: () => {
              finish(null);
            }
          });
          client.requestAccessToken({ prompt: 'none', hint: cleanEmail });
        } catch {
          finish(null);
        }
      });
    } catch {
      return null;
    } finally {
      silentRefreshInFlight = null;
    }
  })();

  return silentRefreshInFlight;
};

export const formatAuthError = (err: any): { title: string; message: string; isCancelled: boolean } => {
  const code = err?.code || '';
  if (code === 'auth/popup-closed-by-user') {
    return {
      title: '로그인 팝업이 닫혔습니다',
      message:
        'Google 로그인 창이 완료 전에 닫혔습니다.\n\n• 브라우저 팝업 차단이나 확장프로그램이 팝업을 닫지 않았는지 확인해주세요.\n• 구글 로그인 화면에서 Gmail 권한 체크박스를 선택한 후 계속 진행해주세요.',
      isCancelled: true
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      title: '브라우저 팝업 차단됨',
      message: '브라우저 주소창 오른쪽의 팝업 차단을 허용한 뒤 다시 로그인을 눌러주세요.',
      isCancelled: false
    };
  }
  if (code === 'auth/cancelled-popup-request') {
    return {
      title: '중복 로그인 요청',
      message: '이미 열려 있는 Google 로그인 팝업을 먼저 완료하거나 닫은 뒤 다시 시도해주세요.',
      isCancelled: true
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      title: '승인되지 않은 도메인',
      message: `현재 도메인(${window.location.hostname})이 Firebase Authentication 승인된 도메인에 등록되지 않았습니다.`,
      isCancelled: false
    };
  }
  return {
    title: '구글 로그인 실패',
    message: `구글 로그인에 실패했습니다.\n\n사유: ${err?.message || '알 수 없는 오류'}`,
    isCancelled: false
  };
};

export const initAuth = (
  onAuthSuccess?: (user: User, token: string | null) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (isSigningIn) {
        // signInWithPopup is still resolving credential.accessToken; avoid premature null-token emission
        return;
      }
      const validCachedToken =
        cachedAccessToken && (!cachedTokenUid || cachedTokenUid === user.uid) && getTokenRemainingMs() > 60 * 1000
          ? cachedAccessToken
          : null;
      if (onAuthSuccess) onAuthSuccess(user, validCachedToken);
    } else {
      cachedAccessToken = null;
      tokenExpiresAtMs = 0;
      cachedTokenUid = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const firebaseGoogleSignIn = async (): Promise<{ user: User; accessToken: string | null } | null> => {
  return await googleSignIn();
};

export const googleSignIn = async (
  preferredEmail?: string | null
): Promise<{ user: User; accessToken: string } | null> => {
  if (isSigningIn) return null;
  try {
    isSigningIn = true;
    const currentUser = auth.currentUser;
    const hintEmail = preferredEmail ?? currentUser?.email ?? null;

    // If user is already signed into Firebase and previously granted Gmail scopes,
    // try silent acquisition first inside this user-gesture call before opening Firebase Auth popup
    if (
      currentUser &&
      currentUser.email &&
      hasGmailPermissionGranted(currentUser.uid) &&
      (!hintEmail || hintEmail.toLowerCase() === currentUser.email.toLowerCase())
    ) {
      const quickToken = await silentGmailTokenRefresh(currentUser.email, currentUser.uid);
      if (quickToken) {
        return { user: currentUser, accessToken: quickToken };
      }
    }

    const provider = createGmailProvider(hintEmail);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google access token을 가져오지 못했습니다. Gmail 권한 체크박스를 선택 후 다시 로그인해주세요.');
    }

    cachedAccessToken = credential.accessToken;
    tokenExpiresAtMs = Date.now() + 55 * 60 * 1000;
    cachedTokenUid = result.user.uid;
    markGmailPermissionGranted(result.user.uid);
    broadcastTokenUpdate(result.user.uid, cachedAccessToken, tokenExpiresAtMs);
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    console.error('Sign in error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const clearAccessToken = () => {
  cachedAccessToken = null;
  tokenExpiresAtMs = 0;
  cachedTokenUid = null;
};

export const logout = async () => {
  const currentUid = auth.currentUser?.uid;
  await auth.signOut();
  cachedAccessToken = null;
  tokenExpiresAtMs = 0;
  cachedTokenUid = null;
  clearGmailPermissionGranted(currentUid);
  try {
    getTokenChannel()?.postMessage({ type: 'TOKEN_CLEAR', uid: currentUid } satisfies TokenChannelMessage);
  } catch {
    // ignore
  }
};

export const sendEmail = async (accessToken: string, to: string, subject: string, bodyText: string, fromEmail?: string) => {
  function base64UrlEncodeUtf8(str: string) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }

  function base64StandardEncodeUtf8(str: string) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  // Ensure the sender's own email is strictly filtered out so only blogger recipients are in 'To:'
  const senderLower = (fromEmail || '').replace(/^<|>$/g, '').trim().toLowerCase();
  const rawList = to.split(/[,;\s]+/).map((r) => r.replace(/^<|>$/g, '').trim()).filter(Boolean);
  const filteredList = rawList.filter((r) => {
    const lower = r.toLowerCase();
    return lower && (!senderLower || lower !== senderLower);
  });
  const cleanTo = filteredList.length > 0 ? filteredList.join(', ') : to.replace(/^<|>$/g, '').trim();

  const dateStr = new Date().toUTCString();
  const encodedSubject = `=?UTF-8?B?${base64StandardEncodeUtf8(subject)}?=`;

  const emailHeaders = [
    fromEmail ? `From: <${fromEmail.trim()}>` : '',
    `To: <${cleanTo}>`,
    `Date: ${dateStr}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    `Subject: ${encodedSubject}`,
    '',
    bodyText
  ].filter(line => line !== '');

  const rawEmail = emailHeaders.join('\r\n');
  const base64UrlEmail = base64UrlEncodeUtf8(rawEmail);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      raw: base64UrlEmail,
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const errorMessage = errorData.error?.message || response.statusText || `HTTP ${response.status}`;
    if (response.status === 401 || response.status === 403) {
      cachedAccessToken = null;
      tokenExpiresAtMs = 0;
      cachedTokenUid = null;
      throw new Error(`Gmail 권한 인증에 실패했습니다 (${response.status}: ${errorMessage}). [Gmail 연동]을 다시 클릭해 권한을 승인해주세요.`);
    }
    throw new Error(`이메일 발송에 실패했습니다: ${errorMessage}`);
  }
  return await response.json();
};
