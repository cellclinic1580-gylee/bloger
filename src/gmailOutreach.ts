export interface OutreachThreadSummary {
  threadId: string;
  recipientEmail: string;
  recipientName: string;
  subject: string;
  sentAt: string; // ISO string
  sentAtMs: number;
  hasReply: boolean;
  replyCount: number;
  lastReplyAt?: string;
  lastReplyAtMs?: number;
  lastReplyFrom?: string;
  lastReplySnippet?: string;
  isBounced?: boolean;
  bounceReason?: string;
  matchReason: 'app-thread' | 'known-blogger' | 'outreach-filter';
  gmailUrl: string;
}

export interface GmailOutreachStats {
  sentCount: number;
  repliedCount: number;
  threads: OutreachThreadSummary[];
  filteredOutCount: number;
  lastSyncedAt: string;
}

export class GmailOutreachAuthError extends Error {
  code: 'UNAUTHORIZED' | 'INSUFFICIENT_SCOPE';
  constructor(message: string, code: 'UNAUTHORIZED' | 'INSUFFICIENT_SCOPE') {
    super(message);
    this.name = 'GmailOutreachAuthError';
    this.code = code;
  }
}

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: {
    headers?: GmailHeader[];
  };
}

interface GmailThread {
  id: string;
  messages?: GmailMessage[];
}

const SYSTEM_LOCAL_PARTS = new Set([
  'noreply',
  'no-reply',
  'no_reply',
  'donotreply',
  'do-not-reply',
  'do_not_reply',
  'mailer-daemon',
  'postmaster',
  'bounce',
  'bounces',
  'notifications',
  'notification',
  'notify',
  'alert',
  'alerts',
  'security',
  'security-noreply',
  'verify',
  'verification',
  'billing',
  'invoice',
  'receipt',
  'newsletter',
  'marketing',
  'promo',
  'promotions',
  'updates',
  'daemon',
  'auto-reply',
  'autoreply',
  'autorespond',
  'system',
  'support',
  'help',
  'admin',
  'feedback',
  'webmaster'
]);

const SYSTEM_DOMAINS = new Set([
  'google.com',
  'accounts.google.com',
  'googlemail.com',
  'youtube.com',
  'googlegroups.com',
  'docs.google.com',
  'calendar.google.com',
  'firebase.google.com',
  'facebookmail.com',
  'mail.instagram.com',
  'github.com',
  'stripe.com',
  'vercel.com',
  'notion.so',
  'slack.com',
  'figma.com',
  'openai.com',
  'anthropic.com',
  'mailchimp.com',
  'sendgrid.net'
]);

const BLOGGER_PORTAL_DOMAINS = new Set([
  'naver.com',
  'daum.net',
  'hanmail.net',
  'nate.com',
  'tistory.com',
  'kakao.com'
]);

const DEFAULT_OUTREACH_KEYWORDS = [
  '블로그',
  '체험단',
  '협찬',
  '섭외',
  '초대',
  '원고',
  '포스팅',
  '리뷰',
  '방문',
  '기자단',
  '인플루언서',
  '서포터즈',
  '제안',
  '콜라보',
  '시술'
];

const TRANSACTIONAL_NOISE_REGEX =
  /(인증번호|비밀번호|영수증|결제\s*내역|세금계산서|verification\s*code|password\s*reset|one-time\s*password|\botp\b|security\s*alert|보안\s*알림|로그인\s*알림)/i;

const BOUNCE_OR_AUTOREPLY_SUBJECT_REGEX =
  /(delivery\s*status\s*notification|undelivered\s*mail|mail\s*delivery\s*subsystem|returned\s*mail|failure\s*notice|전송\s*실패|발송\s*실패|수신\s*거부|부재중|자동\s*응답|out\s*of\s*office|automatic\s*reply|auto\s*reply|security\s*alert|보안\s*알림)/i;

function getHeader(msg: GmailMessage, headerName: string): string {
  const headers = msg.payload?.headers || [];
  const lower = headerName.toLowerCase();
  const found = headers.find((h) => (h.name || '').toLowerCase() === lower);
  return (found?.value || '').trim();
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function parseAddresses(rawHeader: string): Array<{ name: string; email: string }> {
  if (!rawHeader) return [];
  const results: Array<{ name: string; email: string }> = [];
  const parts = rawHeader.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const angleMatch = trimmed.match(/^(?:"?([^"<]*?)"?\s*)?<([^>\s]+@[^>\s]+)>$/);
    if (angleMatch) {
      results.push({
        name: (angleMatch[1] || '').trim(),
        email: angleMatch[2].trim().toLowerCase()
      });
      continue;
    }
    const bareMatch = trimmed.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    if (bareMatch) {
      results.push({
        name: '',
        email: bareMatch[1].trim().toLowerCase()
      });
    }
  }
  return results;
}

function isAutomatedOrSystemEmail(email: string): boolean {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return true;
  const [localPart, domain] = normalized.split('@');
  if (!localPart || !domain) return true;

  if (SYSTEM_DOMAINS.has(domain)) return true;
  if (SYSTEM_LOCAL_PARTS.has(localPart)) return true;
  if (/^(no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer[-_.]?daemon|bounce|auto[-_.]?reply)/i.test(localPart)) {
    return true;
  }
  if (domain.endsWith('.google.com') || domain.endsWith('.amazonses.com')) {
    return true;
  }
  return false;
}

function isValidHumanReplyMessage(
  msg: GmailMessage,
  userEmailLower: string,
  primaryRecipientEmail: string
): boolean {
  const labels = new Set(msg.labelIds || []);
  if (labels.has('SPAM') || labels.has('TRASH') || labels.has('DRAFT')) return false;
  if (labels.has('SENT')) return false;

  const fromAddrs = parseAddresses(getHeader(msg, 'From'));
  const fromEmail = fromAddrs[0]?.email || '';
  if (!fromEmail || fromEmail === userEmailLower) return false;
  if (isAutomatedOrSystemEmail(fromEmail)) return false;

  // Exclude RFC automated / bulk / newsletter headers
  const autoSubmitted = getHeader(msg, 'Auto-Submitted').toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') return false;

  const precedence = getHeader(msg, 'Precedence');
  if (precedence && /(bulk|junk|list|auto_reply|auto-reply)/i.test(precedence)) return false;

  if (getHeader(msg, 'X-Autoreply') || getHeader(msg, 'X-Autorespond')) return false;
  if (getHeader(msg, 'List-Unsubscribe')) return false;

  const subject = getHeader(msg, 'Subject');
  if (subject && BOUNCE_OR_AUTOREPLY_SUBJECT_REGEX.test(subject)) return false;

  // Exclude promotional/forum/update category mail unless it came directly from the emailed recipient
  const isFromPrimaryRecipient = primaryRecipientEmail && fromEmail === primaryRecipientEmail;
  if (
    !isFromPrimaryRecipient &&
    (labels.has('CATEGORY_PROMOTIONS') ||
      labels.has('CATEGORY_FORUMS') ||
      labels.has('CATEGORY_SOCIAL') ||
      labels.has('CATEGORY_UPDATES'))
  ) {
    return false;
  }

  return true;
}

async function gmailFetchJson<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg = body?.error?.message || res.statusText || `HTTP ${res.status}`;
    if (res.status === 401) {
      throw new GmailOutreachAuthError(`Gmail 인증이 만료되었습니다 (${msg})`, 'UNAUTHORIZED');
    }
    if (res.status === 403) {
      throw new GmailOutreachAuthError(
        `Gmail 읽기 권한(gmail.readonly)이 필요합니다 (${msg})`,
        'INSUFFICIENT_SCOPE'
      );
    }
    throw new Error(`Gmail API 요청 실패: ${msg}`);
  }

  return (await res.json()) as T;
}

export interface FetchGmailOutreachParams {
  accessToken: string;
  userEmail: string;
  knownRecipientEmails: Set<string>;
  knownThreadIds: Set<string>;
  extraOutreachKeywords?: string[];
  maxThreads?: number;
}

export async function fetchGmailOutreachStats({
  accessToken,
  userEmail,
  knownRecipientEmails,
  knownThreadIds,
  extraOutreachKeywords = [],
  maxThreads = 120
}: FetchGmailOutreachParams): Promise<GmailOutreachStats> {
  const userEmailLower = (userEmail || '').trim().toLowerCase();
  const normalizedKnownEmails = new Set(
    Array.from(knownRecipientEmails)
      .map((e) => (e || '').trim().toLowerCase())
      .filter((e) => e.includes('@'))
  );

  const outreachKeywords = Array.from(
    new Set([
      ...DEFAULT_OUTREACH_KEYWORDS,
      ...extraOutreachKeywords.map((k) => k.trim()).filter((k) => k.length >= 2)
    ])
  ).map((k) => k.toLowerCase());

  // Query ONLY threads where user sent a message, excluding spam/trash/drafts
  const threadIds: string[] = [];
  let pageToken: string | undefined;
  const queryStr = 'in:sent -in:spam -in:trash -in:draft';

  while (threadIds.length < maxThreads) {
    const pageLimit = Math.min(100, maxThreads - threadIds.length);
    const params = new URLSearchParams({
      q: queryStr,
      maxResults: String(pageLimit)
    });
    if (pageToken) params.set('pageToken', pageToken);

    const listRes = await gmailFetchJson<{
      threads?: Array<{ id: string }>;
      nextPageToken?: string;
    }>(`https://gmail.googleapis.com/gmail/v1/users/me/threads?${params.toString()}`, accessToken);

    for (const t of listRes.threads || []) {
      if (t.id && !threadIds.includes(t.id)) {
        threadIds.push(t.id);
      }
    }

    if (!listRes.nextPageToken || threadIds.length >= maxThreads) break;
    pageToken = listRes.nextPageToken;
  }

  // Ensure any app-saved threadIds are also checked
  for (const tid of knownThreadIds) {
    if (tid && !threadIds.includes(tid) && threadIds.length < maxThreads + 30) {
      threadIds.push(tid);
    }
  }

  const metadataHeaders = [
    'From',
    'To',
    'Cc',
    'Subject',
    'Date',
    'Auto-Submitted',
    'Precedence',
    'X-Autoreply',
    'X-Autorespond',
    'List-Unsubscribe'
  ];
  const headerParams = metadataHeaders.map((h) => `metadataHeaders=${encodeURIComponent(h)}`).join('&');

  const threadsDetail: GmailThread[] = [];
  const CONCURRENCY = 10;

  for (let i = 0; i < threadIds.length; i += CONCURRENCY) {
    const chunk = threadIds.slice(i, i + CONCURRENCY);
    const settled = await Promise.all(
      chunk.map(async (tid) => {
        try {
          return await gmailFetchJson<GmailThread>(
            `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(tid)}?format=metadata&${headerParams}`,
            accessToken
          );
        } catch (err) {
          if (err instanceof GmailOutreachAuthError) throw err;
          return null;
        }
      })
    );
    for (const item of settled) {
      if (item) threadsDetail.push(item);
    }
  }

  const outreachThreads: OutreachThreadSummary[] = [];
  let filteredOutCount = 0;

  for (const thread of threadsDetail) {
    const validMessages = (thread.messages || [])
      .filter((m) => {
        const labels = new Set(m.labelIds || []);
        return !labels.has('SPAM') && !labels.has('TRASH') && !labels.has('DRAFT');
      })
      .sort((a, b) => Number(a.internalDate || 0) - Number(b.internalDate || 0));

    if (validMessages.length === 0) {
      filteredOutCount++;
      continue;
    }

    const sentMessages = validMessages.filter((m) => {
      const labels = new Set(m.labelIds || []);
      if (labels.has('SENT')) return true;
      const from = parseAddresses(getHeader(m, 'From'))[0]?.email || '';
      return Boolean(userEmailLower && from === userEmailLower);
    });

    if (sentMessages.length === 0) {
      filteredOutCount++;
      continue;
    }

    const firstSentMsg = sentMessages[0];
    const firstSentMs = Number(firstSentMsg.internalDate || 0);
    const sentToAddrs = [
      ...parseAddresses(getHeader(firstSentMsg, 'To')),
      ...parseAddresses(getHeader(firstSentMsg, 'Cc'))
    ].filter((addr) => addr.email !== userEmailLower && !isAutomatedOrSystemEmail(addr.email));

    if (sentToAddrs.length === 0) {
      filteredOutCount++;
      continue;
    }

    const primaryRecipient = sentToAddrs[0];
    const subject = decodeHtmlEntities(getHeader(firstSentMsg, 'Subject') || getHeader(validMessages[0], 'Subject') || '(제목 없음)');
    const sentSnippet = decodeHtmlEntities(firstSentMsg.snippet || '');
    const combinedTextLower = `${subject} ${sentSnippet}`.toLowerCase();

    const isKnownThread = knownThreadIds.has(thread.id);
    const isKnownRecipient = sentToAddrs.some((addr) => normalizedKnownEmails.has(addr.email));

    let matchReason: OutreachThreadSummary['matchReason'] | null = null;
    if (isKnownThread) {
      matchReason = 'app-thread';
    } else if (isKnownRecipient) {
      matchReason = 'known-blogger';
    } else {
      const isNoise = TRANSACTIONAL_NOISE_REGEX.test(combinedTextLower);
      const hasOutreachKeyword = outreachKeywords.some((kw) => combinedTextLower.includes(kw));
      const isUserInitiated = validMessages[0].id === firstSentMsg.id;
      const recipientDomain = primaryRecipient.email.split('@')[1] || '';
      const isBloggerPortalDomain = BLOGGER_PORTAL_DOMAINS.has(recipientDomain);

      if (!isNoise && (hasOutreachKeyword || (isUserInitiated && isBloggerPortalDomain))) {
        matchReason = 'outreach-filter';
      }
    }

    if (!matchReason) {
      filteredOutCount++;
      continue;
    }

    // Find genuine replies arriving AFTER the user's first sent email in this thread
    const validReplies = validMessages.filter(
      (m) =>
        Number(m.internalDate || 0) > firstSentMs &&
        isValidHumanReplyMessage(m, userEmailLower, primaryRecipient.email)
    );

    const lastReply = validReplies.length > 0 ? validReplies[validReplies.length - 1] : null;
    const lastReplyFromAddr = lastReply ? parseAddresses(getHeader(lastReply, 'From'))[0] : null;
    const lastReplyAtMs = lastReply ? Number(lastReply.internalDate || 0) : undefined;

    // Detect bounce, mail quota limit, or delivery failure messages in this thread
    const bounceMsg = validMessages.find((m) => {
      const from = (getHeader(m, 'From') || '').toLowerCase();
      const sub = (getHeader(m, 'Subject') || '').toLowerCase();
      const snip = (m.snippet || '').toLowerCase();
      return (
        from.includes('mailer-daemon') ||
        from.includes('mail delivery subsystem') ||
        from.includes('postmaster@') ||
        sub.includes('delivery status notification') ||
        sub.includes('undelivered mail') ||
        sub.includes('failure') ||
        snip.includes('한도에 도달하여') ||
        snip.includes('보내지 못했습니다') ||
        snip.includes('delivery incomplete') ||
        snip.includes('could not be delivered') ||
        snip.includes('address not found') ||
        snip.includes('550 ')
      );
    });

    const isBounced = Boolean(bounceMsg);
    let bounceReason: string | undefined = undefined;
    if (bounceMsg) {
      const rawSnip = decodeHtmlEntities(bounceMsg.snippet || '');
      if (rawSnip.includes('한도에 도달하여')) {
        bounceReason = '보낼 수 있는 메일 수 한도에 도달하여 메일을 보내지 못했습니다 (미도착 반송)';
      } else if (rawSnip) {
        bounceReason = rawSnip.slice(0, 120);
      } else {
        bounceReason = '메일 전송 실패 / 반송 (Mail Delivery Subsystem)';
      }
    }

    outreachThreads.push({
      threadId: thread.id,
      recipientEmail: primaryRecipient.email,
      recipientName: primaryRecipient.name || primaryRecipient.email.split('@')[0],
      subject,
      sentAt: new Date(firstSentMs || Date.now()).toISOString(),
      sentAtMs: firstSentMs,
      hasReply: validReplies.length > 0,
      replyCount: validReplies.length,
      lastReplyAt: lastReplyAtMs ? new Date(lastReplyAtMs).toISOString() : undefined,
      lastReplyAtMs,
      lastReplyFrom: lastReplyFromAddr
        ? lastReplyFromAddr.name
          ? `${lastReplyFromAddr.name} (${lastReplyFromAddr.email})`
          : lastReplyFromAddr.email
        : undefined,
      lastReplySnippet: lastReply ? decodeHtmlEntities(lastReply.snippet || '') : undefined,
      isBounced,
      bounceReason,
      matchReason,
      gmailUrl: `https://mail.google.com/mail/?authuser=${encodeURIComponent(userEmailLower)}#all/${encodeURIComponent(thread.id)}`
    });
  }

  outreachThreads.sort((a, b) => {
    const aTime = a.lastReplyAtMs || a.sentAtMs;
    const bTime = b.lastReplyAtMs || b.sentAtMs;
    return bTime - aTime;
  });

  const repliedCount = outreachThreads.filter((t) => t.hasReply).length;

  return {
    sentCount: outreachThreads.length,
    repliedCount,
    threads: outreachThreads,
    filteredOutCount,
    lastSyncedAt: new Date().toISOString()
  };
}
