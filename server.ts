import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const app = express();
app.use(express.json());

let aiClient: GoogleGenAI | null = null;
function getAI() {
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

function extractEmail(text: string, username: string) {
    if (!text) return '정보 없음';
    const emailRegex = /[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/;
    const match = text.match(emailRegex);
    if (match) return match[0];
    const partialMatch = text.match(/([a-zA-Z0-9_-]+)\s*@\s*naver/i);
    if (partialMatch) return partialMatch[1] + '@naver.com';
    if (text.toLowerCase().includes('@naver')) return username + '@naver.com';
    return '정보 없음';
}

function calculateDefaultScores(rank: number) {
    let exposure_score = 25;
    if (rank <= 5) exposure_score = 50 - (rank - 1) * 2;
    else if (rank <= 15) exposure_score = 39 - (rank - 6);
    else exposure_score = Math.max(10, 29 - Math.floor((rank - 16) / 2));

    const suitability_score = 20;
    const quality_score = 15;
    const total_score = exposure_score + suitability_score + quality_score;
    let grade = 'B등급';
    if (total_score >= 80) grade = 'S등급';
    else if (total_score >= 60) grade = 'A등급';
    else if (total_score >= 40) grade = 'B등급';
    else grade = 'C등급';

    const ai_opinion = `메인 키워드 ${rank}위 노출. 기본 지수 평가 완료 (상위 노출 ${exposure_score} + 적합도 ${suitability_score} + 퀄리티 ${quality_score}).`;

    return { exposure_score, suitability_score, quality_score, total_score, grade, ai_opinion };
}

app.post('/api/pipeline', async (req, res) => {
  try {
    const { keyword, device, searchTab, limit = 50, useAiAnalysis = true } = req.body;
    const maxLimit = Math.min(Number(limit), 1000);
    if (!keyword) {
      return res.status(400).json({ error: 'Keyword is required' });
    }

    console.log(`[Phase 1] Crawling Keyword: ${keyword}`);
    const blogs: any[] = [];
    const seenUsernames = new Set();
    let currentPage = 1;

    while (blogs.length < maxLimit && currentPage <= Math.ceil(maxLimit / 30) + 2) {
        const searchUrl = `https://section.blog.naver.com/ajax/SearchList.naver?countPerPage=30&currentPage=${currentPage}&keyword=${encodeURIComponent(keyword)}&orderBy=sim`;
        try {
            const response = await axios.get(searchUrl, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Referer': 'https://section.blog.naver.com'
                }
            });
            const text = response.data.replace(/^\)\]\}',/, '');
            const json = JSON.parse(text);
            const searchList = json.result?.searchList || [];
            
            if (searchList.length === 0) break;

            for (const item of searchList) {
                const username = item.blogId || item.domainIdOrBlogId;
                const logNo = item.logNo;
                if (!seenUsernames.has(username) && blogs.length < maxLimit) {
                    seenUsernames.add(username);
                    
                    const dateObj = new Date(item.addDate);
                    const year = dateObj.getFullYear();
                    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
                    const day = String(dateObj.getDate()).padStart(2, '0');
                    const dateText = `${year}.${month}.${day}.`;
                    const title = item.title.replace(/<[^>]+>/g, '');

                    blogs.push({
                        logNo: logNo ? logNo.toString() : '',
                        rank: blogs.length + 1,
                        username: username,
                        url: item.postUrl,
                        title: title,
                        blog_name: item.blogName,
                        author: item.nickName,
                        profile_text: item.blogName,
                        recent_posts: [],
                        contact: '정보 없음',
                        category: '기타',
                        update_date: dateText,
                        followers: '0',
                        total_posts: '0',
                        tags: ''
                    });
                }
            }
        } catch (e: any) {
            console.error('Error fetching blog list:', e.message);
            if (e.response?.status === 403) {
                return res.status(500).json({ error: 'Naver IP Block: 네이버 봇 보안(Akamai)에 의해 현재 클라우드 서버 IP 접근이 차단되었습니다 (403 Forbidden). 로컬 환경에서 실행하거나 프록시를 설정해야 합니다.' });
            }
            break;
        }
        currentPage++;
        await new Promise(resolve => setTimeout(resolve, 300));
    }

    console.log(`[Phase 1] Found ${blogs.length} Naver blogs`);

    // Scrape Mobile Blog for Profile, Followers, Total Posts & Recent Posts
    const batchSize = 10;
    for (let i = 0; i < blogs.length; i += batchSize) {
      const batch = blogs.slice(i, i + batchSize);
      await Promise.all(batch.map(async (blog) => {
      try {
        let mobileHtml = '';
        try {
            const mainUrl = `https://m.blog.naver.com/${blog.username}`;
            const mainRes = await axios.get(mainUrl, { 
                headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' },
                timeout: 5000 
            });
            mobileHtml = mainRes.data || '';
            const $m = cheerio.load(mobileHtml);
            const ogDesc = $m('meta[property="og:description"]').attr('content') || '';
            blog.profile_text = ogDesc;
            
            const ogTitle = $m('meta[property="og:title"]').attr('content') || '';
            if (ogTitle) {
                blog.blog_name = ogTitle.replace(' : 네이버 블로그', '').trim();
            }

            // Extract follower count directly from mobile profile HTML
            const followerMatch = mobileHtml.match(/"subscriberCount"\s*:\s*(\d+)/) ||
                                  mobileHtml.match(/([0-9,]+)명의\s*이웃/) ||
                                  mobileHtml.match(/class="buddy[^"]*"[^>]*>([0-9,]+)/);
            if (followerMatch) {
                const countNum = parseInt(followerMatch[1].replace(/,/g, ''), 10);
                if (!isNaN(countNum)) {
                    blog.followers = countNum.toLocaleString();
                }
            }
        } catch(e) {
            console.error(`Failed to fetch main mobile page for ${blog.username}`);
        }

        const blogInfoUrl = `https://m.blog.naver.com/rego/BlogInfo.naver?blogId=${blog.username}`;
        const infoRes = await axios.get(blogInfoUrl, { 
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            timeout: 4000 
        }).catch(() => null);
        if (infoRes && typeof infoRes.data === 'string') {
            try {
                const jsonStr = infoRes.data.replace(/^\)\]\}\',/, '').trim();
                const info = JSON.parse(jsonStr);
                blog.blog_name = info.result?.blogName || blog.blog_name;
                blog.author = info.result?.nickName || blog.author;
            } catch(e) {}
        }
        
        let contact = extractEmail(blog.profile_text, blog.username);
        let pcHtml = '';
        
        // Try fallback to PC HTML if still no contact
        if (contact === '정보 없음' || contact.includes(blog.username + '@naver.com')) {
            try {
                const pcUrl = `https://blog.naver.com/PostList.naver?blogId=${blog.username}`;
                const pcRes = await axios.get(pcUrl, { 
                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                    timeout: 5000 
                });
                pcHtml = pcRes.data || '';
                const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
                const globalMatches = pcHtml.match(emailRegex);
                if (globalMatches) {
                    for (const m of globalMatches) {
                        if (!m.includes('Profile_defaultIMG') && !m.includes('naver.com/') && !m.includes('.png') && !m.includes('.jpg')) {
                            contact = m;
                            break;
                        }
                    }
                }
                const postMatch = pcHtml.match(/<span[^>]*id="category-name"[^>]*>[^<]*<\/span>[^<]*<span[^>]*>([0-9,]+)<\/span>/) 
                                || pcHtml.match(/전체보기[^0-9]*([0-9,]+)/) 
                                || pcHtml.match(/전체글[^0-9]*([0-9,]+)/);
                if (postMatch) blog.total_posts = postMatch[1];
            } catch(e) {}
        }
        
        blog.contact = contact;

        // Fetch recent posts and totalCount
        try {
            const listUrl = `https://blog.naver.com/PostTitleListAsync.naver?blogId=${blog.username}&countPerPage=5`;
            const postRes = await axios.get(listUrl, { 
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                timeout: 5000 
            });
            if (typeof postRes.data === 'string') {
                const totalMatch = postRes.data.match(/"totalCount"\s*:\s*"?(\d+)"?/);
                if (totalMatch) {
                    const totalNum = parseInt(totalMatch[1].replace(/,/g, ''), 10);
                    if (!isNaN(totalNum)) {
                        blog.total_posts = totalNum.toLocaleString();
                    }
                }
                const parsed = JSON.parse(postRes.data.replace(/\\'/g, "'"));
                if (parsed && parsed.postList) {
                    blog.recent_posts = parsed.postList.map((p: any) => p.title).slice(0, 5);
                }
            }
        } catch(e) {}
        
        let updateDate = blog.update_date === '정보 없음' ? '' : blog.update_date;
        let rawCategory = '';

        if (blog.logNo) {
            try {
                const pcUrl = `https://blog.naver.com/PostView.naver?blogId=${blog.username}&logNo=${blog.logNo}`;
                const pcRes = await axios.get(pcUrl, { 
                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                    timeout: 5000 
                });
                const html = pcRes.data;
                const $pc = cheerio.load(html);
                
                rawCategory = $pc('.blog2_series a').text().trim() || $pc('.cate_name a').text().trim() || $pc('.blog2_category a').text().trim() || $pc('.cate a').text().trim();
                if (!rawCategory) {
                    const catMatch = html.match(/이 블로그\s+([^<]+?)\s*카테고리 글/i) || html.match(/class="[^"]*category[^"]*"[^>]*>([^<]+)<\/a>/i);
                    if (catMatch && catMatch[1]) rawCategory = catMatch[1].trim();
                }

                let exactDate = $pc('.se_publishDate').text().trim() || $pc('.se_date').text().trim() || $pc('.blog_date').text().trim() || $pc('p.date').text().trim() || $pc('span.date').text().trim() || $pc('span.se_publishDate').text().trim();
                if (!exactDate) {
                    const m = html.match(/"addDate"\s*:\s*"([^"]+)"/);
                    if (m) exactDate = m[1];
                }
                if (exactDate) updateDate = exactDate;
            } catch(e) {}
            
            if (!updateDate || !rawCategory) {
                try {
                    const mUrl = `https://m.blog.naver.com/${blog.username}/${blog.logNo}`;
                    const mRes = await axios.get(mUrl, { 
                        headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' },
                        timeout: 5000 
                    });
                    const $m = cheerio.load(mRes.data);
                    
                    if (!rawCategory) {
                        rawCategory = $m('.blog_category').text().trim() || $m('.category').text().trim();
                    }
                    if (!updateDate) {
                        let mDate = $m('.se_publishDate').text().trim() || $m('.blog_date').text().trim();
                        if (!mDate) {
                            const mMatch = mRes.data.match(/"addDate"\s*:\s*"([^"]+)"/);
                            if (mMatch) mDate = mMatch[1];
                        }
                        if (mDate) updateDate = mDate;
                    }
                } catch(e) {}
            }

            // Fetch Tags directly here
            try {
                const tagUrl = `https://blog.naver.com/BlogTagListInfo.naver?blogId=${blog.username}&logNoList=${blog.logNo}&logType=mylog`;
                const tagRes = await axios.get(tagUrl, { 
                    headers: { 'User-Agent': 'Mozilla/5.0' },
                    timeout: 4000 
                });
                if (tagRes.data && tagRes.data.taglist && tagRes.data.taglist.length > 0) {
                    const encodedTags = tagRes.data.taglist[0].tagName;
                    if (encodedTags) {
                        blog.tags = decodeURIComponent(encodedTags).split(',').map((t: string) => '#' + t.trim()).join(' ');
                    }
                }
            } catch (e) {
                blog.tags = '';
            }
        }

        if (updateDate) blog.update_date = updateDate;
        blog.raw_category = rawCategory || '기타';

        if (blog.recent_posts.length === 0 && blog.title) {
            blog.recent_posts.push(blog.title);
        }

      } catch (err: any) {
        console.error(`Error scraping blog details for ${blog.url}`, err.message);
        if (blog.title) blog.recent_posts.push(blog.title);
      }
      }));

      if (i + batchSize < blogs.length) {
          await new Promise(resolve => setTimeout(resolve, 150));
      }
    }
    
    if (useAiAnalysis) {
        console.log('[Phase 2] Sending to AI for custom local blog score processing in batch...');
        
        const batchData = blogs.map((b, i) => ({
            id: i,
            rank: b.rank,
            keyword: keyword,
            blog_name: b.blog_name,
            author: b.author,
            rawCategory: b.raw_category || '',
            recent_posts: b.recent_posts,
            tags: b.tags || '',
            profile_text: b.profile_text || ''
        }));

        const prompt = `당신은 '오프라인 로컬 마케팅 및 오프라인 매장 블로그 지수 평가 전문가'입니다. 
입력된 블로그들의 검색 순위, 최근 포스팅 제목, 태그, 소개글 정보를 바탕으로 '로컬 블로그 지수(100점 만점)' 채점 알고리즘을 적용하여 채점 및 섭외 등급을 산출해주세요.

[자체 로컬 블로그 지수 채점 기준 - 총 100점 만점]
1. 상위 노출 증명 점수 (exposure_score, 최대 50점):
   - 검색 순위 1~5위: 40~50점 (1위: 50점, 2위: 48점, 3위: 46점, 4위: 44점, 5위: 42점)
   - 검색 순위 6~15위: 30~39점
   - 검색 순위 16위 이하: 10~29점

2. 로컬 및 체험단 적합도 점수 (suitability_score, 최대 30점):
   - 최근 포스팅 중 해당 지역/지하철역/동이 등장하거나 오프라인 매장 방문 패턴 존재 (+15점)
   - 체험단/협찬 후기 성향 및 섭외 호의성 (+15점)

3. 정성 퀄리티 및 소통 점수 (quality_score, 최대 20점):
   - 포스팅 제목/태그에서 보이는 리뷰 정성도 및 사진/영상 풍부성 (+10점)
   - 이웃과의 소통 및 반응 예상도 (+10점)

[최종 산출 항목]
- total_score = exposure_score + suitability_score + quality_score (최대 100점)
- grade: total_score 80점 이상 'S등급', 60점 이상 'A등급', 40점 이상 'B등급', 40점 미만 'C등급'
- category: '뷰티', 'IT/테크', '맛집', '육아', '일상', '기타' 중 하나
- ai_opinion: 아래와 같은 형식의 1~2문장 종합의견
  예시: "메인 키워드 3위 노출로 기본 지수가 매우 높으며, 매장 인근 활동이 잦고 사진 퀄리티가 훌륭해 즉시 섭외를 권장합니다."

입력 데이터:
${JSON.stringify(batchData)}`;

        try {
            let result = null;
            const freeTierModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
            for (const modelName of freeTierModels) {
                let retries = 2;
                let succeeded = false;
                while (retries > 0) {
                    try {
                        result = await getAI().models.generateContent({
                            model: modelName,
                            contents: prompt,
                            config: {
                                responseMimeType: 'application/json',
                                responseSchema: {
                                    type: Type.OBJECT,
                                    properties: {
                                        evaluations: {
                                            type: Type.ARRAY,
                                            items: {
                                                type: Type.OBJECT,
                                                properties: {
                                                    id: { type: Type.INTEGER },
                                                    category: { type: Type.STRING, enum: ['뷰티', 'IT/테크', '맛집', '육아', '일상', '기타'] },
                                                    exposure_score: { type: Type.INTEGER },
                                                    suitability_score: { type: Type.INTEGER },
                                                    quality_score: { type: Type.INTEGER },
                                                    total_score: { type: Type.INTEGER },
                                                    grade: { type: Type.STRING, enum: ['S등급', 'A등급', 'B등급', 'C등급'] },
                                                    ai_opinion: { type: Type.STRING }
                                                },
                                                required: ["id", "category", "exposure_score", "suitability_score", "quality_score", "total_score", "grade", "ai_opinion"]
                                            }
                                        }
                                    },
                                    required: ["evaluations"]
                                }
                            }
                        });
                        succeeded = true;
                        break;
                    } catch (apiErr: any) {
                        const isRateLimit = apiErr.status === 429 || (apiErr.message && apiErr.message.includes('429'));
                        if (isRateLimit) {
                            retries--;
                            if (retries > 0) {
                                console.log(`[Gemini] Rate limited on ${modelName}, retrying in 5 seconds...`);
                                await new Promise(r => setTimeout(r, 5000));
                            } else {
                                console.log(`[Gemini] Quota exhausted on ${modelName}, trying next fallback model...`);
                            }
                        } else {
                            throw apiErr;
                        }
                    }
                }
                if (succeeded) break;
            }
            if (!result) {
                throw new Error('All free-tier Gemini models exhausted rate limits');
            }

            const parsed = JSON.parse(result.text);
            const dataMap: Record<number, any> = {};
            if (parsed.evaluations) {
                parsed.evaluations.forEach((c: any) => {
                    dataMap[c.id] = c;
                });
            }
            
            for (let i = 0; i < blogs.length; i++) {
                const data = dataMap[i];
                if (data) {
                    blogs[i].category = data.category || blogs[i].raw_category || '기타';
                    blogs[i].exposure_score = data.exposure_score ?? 35;
                    blogs[i].suitability_score = data.suitability_score ?? 20;
                    blogs[i].quality_score = data.quality_score ?? 15;
                    blogs[i].total_score = data.total_score ?? (blogs[i].exposure_score + blogs[i].suitability_score + blogs[i].quality_score);
                    blogs[i].grade = data.grade || (blogs[i].total_score >= 80 ? 'S등급' : blogs[i].total_score >= 60 ? 'A등급' : 'B등급');
                    blogs[i].ai_opinion = data.ai_opinion || `메인 키워드 ${blogs[i].rank}위 노출. 즉시 섭외 가능 여부를 확인하세요.`;
                    blogs[i].final_comment = blogs[i].ai_opinion;
                } else {
                    const defs = calculateDefaultScores(blogs[i].rank);
                    Object.assign(blogs[i], defs);
                    blogs[i].category = blogs[i].raw_category || '기타';
                    blogs[i].final_comment = blogs[i].ai_opinion;
                }
            }
        } catch (err) {
            console.error('AI Batch Processing Error', err);
            for (let i = 0; i < blogs.length; i++) {
                const defs = calculateDefaultScores(blogs[i].rank);
                Object.assign(blogs[i], defs);
                blogs[i].category = blogs[i].raw_category || '기타';
                blogs[i].final_comment = blogs[i].ai_opinion;
            }
        }
    } else {
        console.log('[Phase 2] AI Analysis Skipped.');
        for (let i = 0; i < blogs.length; i++) {
            const defs = calculateDefaultScores(blogs[i].rank);
            Object.assign(blogs[i], defs);
            blogs[i].category = blogs[i].raw_category || '기타';
            blogs[i].final_comment = blogs[i].ai_opinion;
        }
    }

    console.log('[Phase 3] Returning Data...');
    res.json({ results: blogs });
  } catch (error: any) {
    console.error('Pipeline Error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/check-relevance', async (req, res) => {
  try {
    const { blogId, storeKeyword, currentPostUrl, currentPostTitle } = req.body;
    if (!blogId || !storeKeyword) {
      return res.status(400).json({ error: 'blogId and storeKeyword are required' });
    }

    // Split multiple keywords by commas, newlines, or semicolons
    const keywords = String(storeKeyword)
      .split(/[\n,;]+/)
      .map(k => k.trim())
      .filter(k => k.length > 0);

    if (keywords.length === 0) {
      return res.json({ links: [] });
    }

    const links: { title: string; link: string; postDate?: string }[] = [];
    const visitedUrls = new Set<string>();
    const matchedKeywordSet = new Set<string>();

    const normalizeNaverPostDate = (raw: unknown): string => {
      if (raw === null || raw === undefined) return '';
      const formatKstYmd = (ms: number): string => {
        if (!Number.isFinite(ms) || ms <= 0) return '';
        const kst = new Date(ms + 9 * 60 * 60 * 1000);
        if (Number.isNaN(kst.getTime())) return '';
        return kst.toISOString().slice(0, 10);
      };
      if (typeof raw === 'number') return formatKstYmd(raw);
      const str = String(raw).trim();
      if (!str) return '';
      if (/^\d{10,13}$/.test(str)) {
        const num = Number(str);
        return formatKstYmd(str.length === 10 ? num * 1000 : num);
      }
      const ymdMatch = str.match(/(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/);
      if (ymdMatch) {
        return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
      }
      if (/방금|분\s*전|시간\s*전|오늘/.test(str)) return formatKstYmd(Date.now());
      const parsed = new Date(str);
      return !Number.isNaN(parsed.getTime()) ? formatKstYmd(parsed.getTime()) : '';
    };

    const cleanTitle = (raw: string) => {
      if (!raw) return '';
      return raw
        .replace(/새\s*창\s*열림/g, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
    };

    const normalizeText = (text: string) => text.replace(/\s+/g, '').toLowerCase();
    const normalizedBlogId = String(blogId).trim().toLowerCase();

    // 0. If current post title or keyword matches any of the keywords, include the current post
    if (currentPostUrl && currentPostTitle) {
      const cleanedCurrentTitle = cleanTitle(currentPostTitle);
      const matchedKws = keywords.filter(
        (k) =>
          normalizeText(cleanedCurrentTitle).includes(normalizeText(k)) ||
          currentPostUrl.toLowerCase().includes(k.toLowerCase())
      );
      if (matchedKws.length > 0) {
        matchedKws.forEach((k) => matchedKeywordSet.add(k));
        visitedUrls.add(currentPostUrl);
        links.push({ title: cleanedCurrentTitle, link: currentPostUrl });
      }
    }

    const requestHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
      Referer: 'https://section.blog.naver.com'
    };

    const parseSearchListItems = (rawData: any): any[] => {
      try {
        const text =
          typeof rawData === 'string'
            ? rawData.replace(/^\)\]\}',/, '').trim()
            : JSON.stringify(rawData);
        const json = JSON.parse(text);
        return Array.isArray(json?.result?.searchList) ? json.result.searchList : [];
      } catch {
        return [];
      }
    };

    const collectMatchingItems = (items: any[], kw: string) => {
      const normKw = normalizeText(kw);
      for (const item of items) {
        const itemBlogId = String(item.domainIdOrBlogId || item.blogId || '').toLowerCase();
        const postUrl = String(item.postUrl || (itemBlogId && item.logNo ? `https://blog.naver.com/${itemBlogId}/${item.logNo}` : ''));
        if (!postUrl) continue;

        const belongsToBlog =
          itemBlogId === normalizedBlogId ||
          postUrl.toLowerCase().includes(`blog.naver.com/${normalizedBlogId}/`);
        if (!belongsToBlog) continue;

        const title = cleanTitle(item.noTagTitle || item.title || '');
        const contents = cleanTitle(item.contents || '');
        if (!title || title.length < 2) continue;

        const hasKeyword =
          normalizeText(title).includes(normKw) || normalizeText(contents).includes(normKw);
        if (!hasKeyword) continue;

        matchedKeywordSet.add(kw);
        const postDate = normalizeNaverPostDate(item.addDate);
        if (!visitedUrls.has(postUrl)) {
          visitedUrls.add(postUrl);
          links.push(postDate ? { title, link: postUrl, postDate } : { title, link: postUrl });
        } else if (postDate) {
          const existing = links.find((l) => l.link === postUrl);
          if (existing && !existing.postDate) existing.postDate = postDate;
        }
      }
    };

    // 1. Search via Naver Blog Section Search API (avoids search.naver.com 403 block)
    for (const kw of keywords) {
      if (links.length >= 10) break;

      try {
        const qUrl1 = `https://section.blog.naver.com/ajax/SearchList.naver?countPerPage=30&currentPage=1&keyword=${encodeURIComponent(`${blogId} ${kw}`)}&orderBy=sim`;
        const res1 = await axios.get(qUrl1, { headers: requestHeaders, timeout: 6000 });
        collectMatchingItems(parseSearchListItems(res1.data), kw);
      } catch (e: any) {
        console.warn(`Blog section search 1 warning for ${kw}:`, e.message);
      }

      if (links.length < 5) {
        try {
          const qUrl2 = `https://section.blog.naver.com/ajax/SearchList.naver?countPerPage=30&currentPage=1&keyword=${encodeURIComponent(kw)}&orderBy=sim`;
          const res2 = await axios.get(qUrl2, { headers: requestHeaders, timeout: 6000 });
          collectMatchingItems(parseSearchListItems(res2.data), kw);
        } catch (e: any) {
          console.warn(`Blog section search 2 warning for ${kw}:`, e.message);
        }
      }
    }

    // 2. Fallback: Check recent posts directly from blogger's PostTitleListAsync
    if (links.length === 0) {
      try {
        const postListUrl = `https://blog.naver.com/PostTitleListAsync.naver?blogId=${blogId}&viewdate=&currentPage=1&categoryNo=&parentCategoryNo=&countPerPage=30`;
        const postListRes = await axios.get(postListUrl, {
          headers: {
            ...requestHeaders,
            Referer: `https://blog.naver.com/${blogId}`
          },
          timeout: 5000
        });

        let parsed: any = null;
        if (postListRes.data && typeof postListRes.data === 'object') {
          parsed = postListRes.data;
        } else if (typeof postListRes.data === 'string' && postListRes.data.includes('postList')) {
          try {
            parsed = JSON.parse(postListRes.data.replace(/\\'/g, "'"));
          } catch (_) {}
        }

        if (parsed?.postList && Array.isArray(parsed.postList)) {
          for (const p of parsed.postList) {
            let rawTitle = String(p.title || '');
            try {
              rawTitle = decodeURIComponent(rawTitle).replace(/\+/g, ' ');
            } catch (_) {
              rawTitle = rawTitle.replace(/\+/g, ' ');
            }
            const title = cleanTitle(rawTitle);
            const normTitle = normalizeText(title);
            const matchedKws = keywords.filter((k) => normTitle.includes(normalizeText(k)));
            if (matchedKws.length > 0) {
              matchedKws.forEach((k) => matchedKeywordSet.add(k));
              const postUrl = `https://blog.naver.com/${blogId}/${p.logNo}`;
              const postDate = normalizeNaverPostDate(p.addDate);
              if (!visitedUrls.has(postUrl)) {
                visitedUrls.add(postUrl);
                links.push(postDate ? { title, link: postUrl, postDate } : { title, link: postUrl });
              } else if (postDate) {
                const existing = links.find((l) => l.link === postUrl);
                if (existing && !existing.postDate) existing.postDate = postDate;
              }
            }
          }
        }
      } catch (e: any) {
        console.warn('PostTitleListAsync warning:', e.message);
      }
    }

    const sortedLinks = links
      .slice()
      .sort((a, b) => (b.postDate || '').localeCompare(a.postDate || ''))
      .slice(0, 10);
    res.json({ links: sortedLinks, matchedKeywords: Array.from(matchedKeywordSet) });
  } catch (error: any) {
    console.error('Relevance Check Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

function normalizeSearchAdCount(val: any): number {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    if (val.includes('<')) return 5;
    const parsed = parseInt(val.replace(/,/g, ''), 10);
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

app.post('/api/rank-check', async (req, res) => {
  try {
    const {
      keyword,
      targetEntity = '',
      device = 'PC',
      searchTab = 'VIEW',
      limit = 50
    } = req.body;

    if (!keyword || !String(keyword).trim()) {
      return res.status(400).json({ error: '키워드를 입력해주세요.' });
    }

    const cleanKeyword = String(keyword).trim();
    const maxLimit = Math.min(Math.max(Number(limit) || 50, 10), 100);

    // Parse comma-separated target entities or Naver blog URLs
    const rawTargets = String(targetEntity || '')
      .split(/[\n,;]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => {
        const urlMatch = t.match(/blog\.naver\.com\/([a-zA-Z0-9_-]+)/i);
        return urlMatch ? urlMatch[1].toLowerCase() : t.toLowerCase();
      });

    const items: any[] = [];
    const seenUsernames = new Set<string>();
    let currentPage = 1;

    while (items.length < maxLimit && currentPage <= Math.ceil(maxLimit / 30) + 1) {
      const searchUrl = `https://section.blog.naver.com/ajax/SearchList.naver?countPerPage=30&currentPage=${currentPage}&keyword=${encodeURIComponent(
        cleanKeyword
      )}&orderBy=sim`;

      try {
        const response = await axios.get(searchUrl, {
          headers: {
            'User-Agent':
              device === 'Mobile'
                ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15'
                : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Referer: 'https://section.blog.naver.com'
          },
          timeout: 8000
        });

        const text = typeof response.data === 'string'
          ? response.data.replace(/^\)\]\}',/, '')
          : JSON.stringify(response.data);
        const json = JSON.parse(text);
        const searchList = json.result?.searchList || [];

        if (searchList.length === 0) break;

        for (const item of searchList) {
          const username = item.blogId || item.domainIdOrBlogId || '';
          if (!username || seenUsernames.has(username) || items.length >= maxLimit) continue;
          seenUsernames.add(username);

          const dateObj = new Date(item.addDate);
          const publishDate = !isNaN(dateObj.getTime())
            ? `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(
                dateObj.getDate()
              ).padStart(2, '0')}`
            : '';

          const title = String(item.title || '').replace(/<[^>]+>/g, '').trim();
          const blogName = String(item.blogName || '').trim();
          const author = String(item.nickName || '').trim();
          const url = String(item.postUrl || `https://blog.naver.com/${username}`);
          const rank = items.length + 1;

          const matchesTarget =
            rawTargets.length > 0 &&
            rawTargets.some(
              (target) =>
                username.toLowerCase().includes(target) ||
                blogName.toLowerCase().includes(target) ||
                author.toLowerCase().includes(target) ||
                title.toLowerCase().includes(target) ||
                url.toLowerCase().includes(target)
            );

          items.push({
            rank,
            username,
            blog_name: blogName,
            author,
            title,
            url,
            publishDate,
            matchesTarget
          });
        }
      } catch (e: any) {
        if (e.response?.status === 403) {
          return res.status(500).json({
            error:
              '네이버 봇 보안(403 Forbidden)에 의해 현재 서버 IP 접근이 제한되었습니다. 잠시 후 다시 시도해 주세요.'
          });
        }
        break;
      }

      currentPage++;
      if (items.length < maxLimit) {
        await new Promise((r) => setTimeout(r, 200));
      }
    }

    const matchedRanks = items.filter((it) => it.matchesTarget).map((it) => it.rank);
    const bestRank = matchedRanks.length > 0 ? Math.min(...matchedRanks) : null;

    res.json({
      keyword: cleanKeyword,
      targetEntity: String(targetEntity || '').trim(),
      device,
      searchTab,
      checkedAt: new Date().toISOString(),
      totalScanned: items.length,
      bestRank,
      matchedRanks,
      items
    });
  } catch (error: any) {
    console.error('Rank Check Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

function sanitizeNaverCredentials(raw: any) {
  const cleanStr = (v: unknown) =>
    String(v || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim();

  let customerId = cleanStr(raw?.customerId);
  // If user pasted "CUSTOMER_ID = 3581212" or similar text, extract digits
  const cidMatch = customerId.match(/(\d{4,15})/);
  if (cidMatch && !/^\d+$/.test(customerId)) {
    customerId = cidMatch[1];
  }

  const accessLicense = cleanStr(raw?.accessLicense).replace(/\s+/g, '');
  const secretKey = cleanStr(raw?.secretKey).replace(/\s+/g, '');

  return { customerId, accessLicense, secretKey };
}

function formatNaverAdError(err: any): string {
  const data = err?.response?.data || {};
  const title = data.title || data.message || err?.message || '인증 실패';
  const rawDetail = typeof data.detail === 'string' ? data.detail : '';
  // Mask long alphanumeric tokens/keys before showing detail
  const detail = rawDetail.replace(/[A-Za-z0-9+/=_-]{16,}/g, (m) => `${m.slice(0, 4)}***${m.slice(-4)}`);
  const type = typeof data.type === 'string' ? data.type : '';
  const combined = `${title} ${rawDetail} ${type}`.toLowerCase();

  if (combined.includes('invalid-apikey') || combined.includes('invalid api-key')) {
    return `연결 실패 (${title}): 엑세스라이선스(ACCESS_LICENSE) 값이 올바르지 않거나 만료되었습니다.${detail ? ` [${detail}]` : ''}`;
  }
  if (combined.includes('signature')) {
    return `연결 실패 (${title}): 비밀키(SECRET_KEY) 서명이 일치하지 않습니다. 최신 비밀키인지 확인해주세요.${detail ? ` [${detail}]` : ''}`;
  }
  if (combined.includes('customer') || combined.includes('permission') || combined.includes('forbidden')) {
    return `연결 실패 (${title}): 광고계정 ID(CUSTOMER_ID)가 올바르지 않거나 해당 API 키의 접근 권한이 없습니다.${detail ? ` [${detail}]` : ''}`;
  }
  if (combined.includes('auth failed') || err?.response?.status === 403 || err?.response?.status === 401) {
    return `연결 실패 (${title}${type ? ` / ${type}` : ''}): ${detail || 'CUSTOMER_ID, 엑세스라이선스, 비밀키 3개가 같은 계정의 최신 키인지 확인해주세요.'}`;
  }
  return `연결 실패: ${title}${detail ? ` (${detail})` : ''}`;
}

app.post('/api/naver-ad-test', async (req, res) => {
  try {
    const hasExplicitCreds = Boolean(req.body && typeof req.body.credentials === 'object');
    const bodyCreds = req.body?.credentials || req.body || {};
    const parsed = sanitizeNaverCredentials({
      customerId: hasExplicitCreds ? bodyCreds.customerId || '' : bodyCreds.customerId || process.env.NAVER_AD_CUSTOMER_ID || '',
      accessLicense: hasExplicitCreds ? bodyCreds.accessLicense || '' : bodyCreds.accessLicense || process.env.NAVER_AD_ACCESS_LICENSE || '',
      secretKey: hasExplicitCreds ? bodyCreds.secretKey || '' : bodyCreds.secretKey || process.env.NAVER_AD_SECRET_KEY || ''
    });
    const { customerId, accessLicense, secretKey } = parsed;

    if (
      !customerId ||
      !accessLicense ||
      !secretKey ||
      customerId.startsWith('MY_') ||
      accessLicense.startsWith('MY_') ||
      secretKey.startsWith('MY_')
    ) {
      return res.json({
        ok: false,
        error: 'CUSTOMER_ID, 엑세스라이선스, 비밀키를 모두 입력해주세요.'
      });
    }

    if (!/^\d+$/.test(customerId)) {
      return res.json({
        ok: false,
        error: `광고계정 ID(CUSTOMER_ID)는 영문 로그인 아이디('${customerId}')가 아니라 숫자(예: 3581212)여야 합니다. 네이버 검색광고 [도구] > [SA API 사용 관리] 화면의 숫자 CUSTOMER_ID를 입력해주세요.`
      });
    }

    if (accessLicense.startsWith('AQAA') && secretKey.startsWith('0100')) {
      return res.json({
        ok: false,
        error: '엑세스라이선스(0100...으로 시작)와 비밀키(AQAA...으로 시작)가 서로 바뀌어 입력되었습니다. 두 칸의 값을 바꿔서 저장해주세요.'
      });
    }

    const timestamp = String(Date.now());
    const method = 'GET';
    const uri = '/keywordstool';
    const signature = crypto
      .createHmac('sha256', secretKey)
      .update(`${timestamp}.${method}.${uri}`)
      .digest('base64');

    const adRes = await axios.get(`https://api.searchad.naver.com${uri}`, {
      params: {
        hintKeywords: '맛집',
        showDetail: 1
      },
      headers: {
        'X-Timestamp': timestamp,
        'X-API-KEY': accessLicense,
        'X-Customer': customerId,
        'X-Signature': signature
      },
      timeout: 8000
    });

    const list = adRes.data?.keywordList || [];
    return res.json({
      ok: true,
      sampleCount: list.length,
      message: `네이버 검색광고 API 연결 성공 (테스트 키워드 연관어 ${list.length}건 확인)`
    });
  } catch (err: any) {
    return res.json({
      ok: false,
      error: formatNaverAdError(err)
    });
  }
});

app.post('/api/related-keywords', async (req, res) => {
  try {
    const { keyword, credentials } = req.body;
    if (!keyword || !String(keyword).trim()) {
      return res.status(400).json({ error: '기준 키워드를 입력해주세요.' });
    }

    const cleanKeyword = String(keyword).trim();
    const hasCustomCreds = Boolean(
      credentials?.customerId && credentials?.accessLicense && credentials?.secretKey
    );
    const parsed = sanitizeNaverCredentials(
      hasCustomCreds
        ? credentials
        : {
            customerId: process.env.NAVER_AD_CUSTOMER_ID || '',
            accessLicense: process.env.NAVER_AD_ACCESS_LICENSE || '',
            secretKey: process.env.NAVER_AD_SECRET_KEY || ''
          }
    );
    const { customerId, accessLicense, secretKey } = parsed;

    const searchAdConfigured =
      Boolean(customerId && accessLicense && secretKey) &&
      !customerId.startsWith('MY_') &&
      !accessLicense.startsWith('MY_') &&
      !secretKey.startsWith('MY_');

    let searchAdError = '';
    const keywordMap = new Map<
      string,
      {
        keyword: string;
        source: 'searchad' | 'autocomplete' | 'both';
        monthlyPcQcCnt: number | string | null;
        monthlyMobileQcCnt: number | string | null;
        monthlyTotalCnt: number | null;
        monthlyAvePcClkCnt: number | null;
        monthlyAveMobileClkCnt: number | null;
        compIdx: string | null;
      }
    >();

    // 1. Query Naver Search Ad API (/keywordstool) if credentials are configured
    if (searchAdConfigured && !/^\d+$/.test(customerId)) {
      searchAdError = `광고계정 ID(CUSTOMER_ID)는 영문 아이디('${customerId}')가 아니라 숫자(예: 3581212)여야 합니다. 네이버 검색API 메뉴에서 숫자 CUSTOMER_ID로 수정해주세요.`;
    } else if (searchAdConfigured) {
      try {
        const timestamp = String(Date.now());
        const method = 'GET';
        const uri = '/keywordstool';
        const signature = crypto
          .createHmac('sha256', secretKey)
          .update(`${timestamp}.${method}.${uri}`)
          .digest('base64');

        // Naver Search Ad API requires hintKeywords without spaces
        const hintNoSpaces = cleanKeyword.replace(/\s+/g, '');
        const adRes = await axios.get(`https://api.searchad.naver.com${uri}`, {
          params: {
            hintKeywords: hintNoSpaces,
            showDetail: 1
          },
          headers: {
            'X-Timestamp': timestamp,
            'X-API-KEY': accessLicense,
            'X-Customer': customerId,
            'X-Signature': signature
          },
          timeout: 8000
        });

        const list = adRes.data?.keywordList || [];
        for (const row of list.slice(0, 120)) {
          const kw = String(row.relKeyword || '').trim();
          if (!kw) continue;
          const pcNum = normalizeSearchAdCount(row.monthlyPcQcCnt);
          const moNum = normalizeSearchAdCount(row.monthlyMobileQcCnt);
          keywordMap.set(kw, {
            keyword: kw,
            source: 'searchad',
            monthlyPcQcCnt: row.monthlyPcQcCnt ?? 0,
            monthlyMobileQcCnt: row.monthlyMobileQcCnt ?? 0,
            monthlyTotalCnt: pcNum + moNum,
            monthlyAvePcClkCnt:
              typeof row.monthlyAvePcClkCnt === 'number' ? row.monthlyAvePcClkCnt : null,
            monthlyAveMobileClkCnt:
              typeof row.monthlyAveMobileClkCnt === 'number' ? row.monthlyAveMobileClkCnt : null,
            compIdx: row.compIdx || null
          });
        }
      } catch (adErr: any) {
        searchAdError = formatNaverAdError(adErr);
        console.warn('Naver Search Ad API warning:', searchAdError);
      }
    }

    // 2. Real-time Naver Autocomplete crawling (always works without API key)
    const acQueries = [
      cleanKeyword,
      `${cleanKeyword} `,
      `${cleanKeyword} 추천`,
      `${cleanKeyword} 후기`,
      `${cleanKeyword} 가격`,
      `${cleanKeyword} 비용`,
      `${cleanKeyword} 잘하는곳`
    ];

    const acSettled = await Promise.allSettled(
      acQueries.map((q) =>
        axios.get(
          `https://ac.search.naver.com/nx/ac?q_enc=UTF-8&st=100&r_format=json&r_enc=UTF-8&r_unicode=0&t_koreng=1&ans=2&run=2&rev=4&q=${encodeURIComponent(
            q
          )}`,
          {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            timeout: 4500
          }
        )
      )
    );

    for (const resItem of acSettled) {
      if (resItem.status !== 'fulfilled') continue;
      const groups = resItem.value.data?.items || [];
      for (const group of groups) {
        if (!Array.isArray(group)) continue;
        for (const entry of group) {
          const term = Array.isArray(entry) ? String(entry[0] || '').trim() : '';
          if (!term) continue;

          const existing = keywordMap.get(term);
          if (existing) {
            existing.source = 'both';
          } else {
            // Also check no-space match against Search Ad results
            const noSpaceTerm = term.replace(/\s+/g, '');
            const matchedNoSpace = keywordMap.get(noSpaceTerm);
            if (matchedNoSpace) {
              matchedNoSpace.source = 'both';
            } else {
              keywordMap.set(term, {
                keyword: term,
                source: 'autocomplete',
                monthlyPcQcCnt: null,
                monthlyMobileQcCnt: null,
                monthlyTotalCnt: null,
                monthlyAvePcClkCnt: null,
                monthlyAveMobileClkCnt: null,
                compIdx: null
              });
            }
          }
        }
      }
    }

    const items = Array.from(keywordMap.values()).sort((a, b) => {
      const aScore = a.monthlyTotalCnt ?? -1;
      const bScore = b.monthlyTotalCnt ?? -1;
      if (bScore !== aScore) return bScore - aScore;
      return a.keyword.localeCompare(b.keyword, 'ko');
    });

    res.json({
      keyword: cleanKeyword,
      searchAdConfigured,
      searchAdError,
      totalCount: items.length,
      items
    });
  } catch (error: any) {
    console.error('Related Keywords Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/web-competitiveness', async (req, res) => {
  try {
    const {
      storeKeywords = [],
      targetKeywords = [],
      exposureStartDate,
      exposureEndDate,
      scoringPeriodDays = 7,
      pageSize = 10,
      maxPages = 5
    } = req.body || {};

    const cleanStoreKeywords = (Array.isArray(storeKeywords) ? storeKeywords : String(storeKeywords || '').split(/[\n,;]+/))
      .map((k) => String(k).trim())
      .filter(Boolean)
      .slice(0, 10);

    const cleanTargetKeywords = (Array.isArray(targetKeywords) ? targetKeywords : String(targetKeywords || '').split(/[\n,;]+/))
      .map((k) => String(k).trim())
      .filter(Boolean)
      .slice(0, 15);

    if (cleanStoreKeywords.length === 0) {
      return res.status(400).json({ error: '매장연관성 키워드를 최소 1개 이상 입력해주세요.' });
    }

    const toKstDateKey = (ms: number) => {
      const kst = new Date(ms + 9 * 60 * 60 * 1000);
      return kst.toISOString().slice(0, 10);
    };

    const addDaysKey = (dateKey: string, delta: number) => {
      const [y, m, d] = dateKey.split('-').map(Number);
      if (!y || !m || !d) return dateKey;
      return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
    };

    const todayKey = toKstDateKey(Date.now());
    const endKey = typeof exposureEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(exposureEndDate) ? exposureEndDate : todayKey;
    const startKey =
      typeof exposureStartDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(exposureStartDate)
        ? exposureStartDate
        : addDaysKey(endKey, -29);

    if (startKey > endKey) {
      return res.status(400).json({ error: '총노출 시작일은 종료일보다 빠르거나 같아야 합니다.' });
    }

    // Look back extra days before startKey so rolling scoringPeriodDays is accurate from day 1 of the chart
    const extraLookback = Math.min(90, Math.max(0, Number(scoringPeriodDays) || 0));
    const lookbackStartKey = extraLookback > 0 ? addDaysKey(startKey, -(extraLookback - 1)) : startKey;

    const effectivePageSize = Math.min(30, Math.max(5, Number(pageSize) || 10));
    const effectiveMaxPages = Math.min(10, Math.max(1, Number(maxPages) || 5));
    const scanLimit = Math.min(effectivePageSize * effectiveMaxPages, 150);

    const requestHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
      Referer: 'https://section.blog.naver.com'
    };

    const cleanTitle = (raw: string) =>
      String(raw || '')
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();

    const normText = (s: string) => String(s || '').replace(/\s+/g, '').toLowerCase();
    const parseSearchJson = (rawData: any) => {
      const text = typeof rawData === 'string' ? rawData.replace(/^\)\]\}',/, '').trim() : JSON.stringify(rawData);
      return JSON.parse(text);
    };

    // 1. Store Keywords: Fetch cumulative totalCount & daily posts in [lookbackStartKey ~ endKey]
    let totalAllTimeExposure = 0;
    const allTimeByKeyword: Record<string, number> = {};
    const seenStorePostIds = new Set<string>();
    const dailyPostsMap: Record<
      string,
      {
        count: number;
        byKeyword: Record<string, number>;
        posts: Array<{ title: string; url: string; blogName: string; keyword: string }>;
      }
    > = {};

    for (const skw of cleanStoreKeywords) {
      const seenForThisKw = new Set<string>();
      // All-time totalCount
      try {
        const allUrl = `https://section.blog.naver.com/ajax/SearchList.naver?countPerPage=5&currentPage=1&keyword=${encodeURIComponent(
          skw
        )}&orderBy=recentdate`;
        const allRes = await axios.get(allUrl, { headers: requestHeaders, timeout: 7000 });
        const allJson = parseSearchJson(allRes.data);
        const kwAllTime = Number(allJson?.result?.totalCount) || 0;
        allTimeByKeyword[skw] = kwAllTime;
        totalAllTimeExposure += kwAllTime;
      } catch (e: any) {
        if (e.response?.status === 403) {
          return res.status(500).json({ error: '네이버 검색 봇 보안(403 Forbidden)으로 요청이 제한되었습니다. 잠시 후 다시 시도해주세요.' });
        }
        console.warn(`Web competitiveness all-time count warning for ${skw}:`, e.message);
      }

      // Date-filtered recent posts
      let currentPage = 1;
      let totalInRange = 0;
      while (currentPage <= 10) {
        try {
          const rangeUrl = `https://section.blog.naver.com/ajax/SearchList.naver?countPerPage=30&currentPage=${currentPage}&keyword=${encodeURIComponent(
            skw
          )}&orderBy=recentdate&startDate=${lookbackStartKey}&endDate=${endKey}`;
          const rangeRes = await axios.get(rangeUrl, { headers: requestHeaders, timeout: 8000 });
          const rangeJson = parseSearchJson(rangeRes.data);
          if (currentPage === 1) {
            totalInRange = Number(rangeJson?.result?.totalCount) || 0;
          }
          const list = Array.isArray(rangeJson?.result?.searchList) ? rangeJson.result.searchList : [];
          if (list.length === 0) break;

          for (const item of list) {
            const blogId = String(item.blogId || item.domainIdOrBlogId || '').trim();
            const logNo = String(item.logNo || '').trim();
            const postUrl = String(item.postUrl || (blogId && logNo ? `https://blog.naver.com/${blogId}/${logNo}` : ''));
            const dedupeKey = blogId && logNo ? `${blogId}_${logNo}` : postUrl;
            if (!dedupeKey) continue;

            const addMs = Number(item.addDate);
            if (!addMs || Number.isNaN(addMs)) continue;
            const dateKey = toKstDateKey(addMs);
            if (dateKey < lookbackStartKey || dateKey > endKey) continue;

            if (!dailyPostsMap[dateKey]) {
              dailyPostsMap[dateKey] = { count: 0, byKeyword: {}, posts: [] };
            }

            if (!seenForThisKw.has(dedupeKey)) {
              seenForThisKw.add(dedupeKey);
              dailyPostsMap[dateKey].byKeyword[skw] = (dailyPostsMap[dateKey].byKeyword[skw] || 0) + 1;
            }

            if (seenStorePostIds.has(dedupeKey)) continue;
            seenStorePostIds.add(dedupeKey);

            dailyPostsMap[dateKey].count += 1;
            if (dailyPostsMap[dateKey].posts.length < 15) {
              dailyPostsMap[dateKey].posts.push({
                title: cleanTitle(item.noTagTitle || item.title || '제목 없음'),
                url: postUrl,
                blogName: cleanTitle(item.blogName || item.nickName || blogId),
                keyword: skw
              });
            }
          }

          if (currentPage * 30 >= totalInRange) break;
          currentPage++;
          await new Promise((r) => setTimeout(r, 180));
        } catch (e: any) {
          if (e.response?.status === 403) {
            return res.status(500).json({ error: '네이버 검색 봇 보안(403 Forbidden)으로 요청이 제한되었습니다. 잠시 후 다시 시도해주세요.' });
          }
          console.warn(`Web competitiveness range fetch warning for ${skw} p${currentPage}:`, e.message);
          break;
        }
      }
    }

    // 2. Target Keywords: Scan 1..maxPages (with effectivePageSize per page) & match storeKeywords
    const keywordBreakdown: any[] = [];

    for (const targetKw of cleanTargetKeywords) {
      let totalSearchResults = 0;
      const scannedItems: any[] = [];
      const seenPostKeys = new Set<string>();
      let cPage = 1;

      while (scannedItems.length < scanLimit && cPage <= Math.ceil(scanLimit / 30) + 1) {
        try {
          const simUrl = `https://section.blog.naver.com/ajax/SearchList.naver?countPerPage=30&currentPage=${cPage}&keyword=${encodeURIComponent(
            targetKw
          )}&orderBy=sim`;
          const simRes = await axios.get(simUrl, { headers: requestHeaders, timeout: 8000 });
          const simJson = parseSearchJson(simRes.data);
          if (cPage === 1) {
            totalSearchResults = Number(simJson?.result?.totalCount) || 0;
          }
          const list = Array.isArray(simJson?.result?.searchList) ? simJson.result.searchList : [];
          if (list.length === 0) break;

          for (const item of list) {
            if (scannedItems.length >= scanLimit) break;
            const blogId = String(item.blogId || item.domainIdOrBlogId || '').trim();
            const logNo = String(item.logNo || '').trim();
            const postUrl = String(item.postUrl || (blogId && logNo ? `https://blog.naver.com/${blogId}/${logNo}` : ''));
            const dedupeKey = blogId && logNo ? `${blogId}_${logNo}` : postUrl;
            if (!dedupeKey || seenPostKeys.has(dedupeKey)) continue;
            seenPostKeys.add(dedupeKey);

            const rank = scannedItems.length + 1;
            const page = Math.ceil(rank / effectivePageSize);
            const title = cleanTitle(item.noTagTitle || item.title || '');
            const contents = cleanTitle(item.contents || '');
            const blogName = cleanTitle(item.blogName || item.nickName || blogId);
            const addMs = Number(item.addDate);
            const publishDate = addMs && !Number.isNaN(addMs) ? toKstDateKey(addMs) : '';

            const combinedNorm = normText(`${title} ${contents} ${blogName} ${item.nickName || ''} ${blogId} ${postUrl}`);
            const matchedStoreKeywords = cleanStoreKeywords.filter((sk) => {
              const n = normText(sk);
              return n.length > 0 && combinedNorm.includes(n);
            });
            const isMatched = matchedStoreKeywords.length > 0;

            scannedItems.push({
              rank,
              page,
              title,
              url: postUrl,
              blogName,
              publishDate,
              matchedStoreKeywords,
              isMatched
            });
          }

          cPage++;
          if (scannedItems.length < scanLimit) {
            await new Promise((r) => setTimeout(r, 180));
          }
        } catch (e: any) {
          if (e.response?.status === 403) {
            return res.status(500).json({ error: '네이버 검색 봇 보안(403 Forbidden)으로 요청이 제한되었습니다. 잠시 후 다시 시도해주세요.' });
          }
          console.warn(`Web competitiveness target fetch warning for ${targetKw}:`, e.message);
          break;
        }
      }

      const pageCounts = Array.from({ length: effectiveMaxPages }, () => 0);
      const matchedPosts = scannedItems.filter((it) => it.isMatched);
      for (const mp of matchedPosts) {
        const idx = Math.min(effectiveMaxPages - 1, Math.max(0, mp.page - 1));
        pageCounts[idx] += 1;
      }

      const bestRank = matchedPosts.length > 0 ? Math.min(...matchedPosts.map((m) => m.rank)) : null;
      const bestPage = bestRank ? Math.ceil(bestRank / effectivePageSize) : null;
      const totalScanned = scannedItems.length;
      const sharePercent = totalScanned > 0 ? Math.round((matchedPosts.length / totalScanned) * 1000) / 10 : 0;

      keywordBreakdown.push({
        keyword: targetKw,
        totalSearchResults,
        totalScanned,
        totalMatched: matchedPosts.length,
        bestRank,
        bestPage,
        pageCounts,
        sharePercent,
        keywordScore: 0,
        matchedPosts: matchedPosts.slice(0, 40).map(({ isMatched: _im, ...rest }) => rest)
      });
    }

    res.json({
      dateKey: todayKey,
      measuredAt: new Date().toISOString(),
      storeKeywords: cleanStoreKeywords,
      targetKeywords: cleanTargetKeywords,
      exposureStartDate: startKey,
      exposureEndDate: endKey,
      lookbackStartDate: lookbackStartKey,
      totalAllTimeExposure,
      allTimeByKeyword,
      dailyPostsRaw: dailyPostsMap,
      keywordBreakdown
    });
  } catch (error: any) {
    console.error('Web Competitiveness Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

async function extractNaverPlaceId(rawInput: string): Promise<string | null> {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  if (/^\d{5,15}$/.test(trimmed)) return trimmed;

  const directMatch = trimmed.match(/\/place\/(\d{5,15})/) || trimmed.match(/[?&]id=(\d{5,15})/);
  if (directMatch) return directMatch[1];

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const resp = await axios.get(trimmed, {
        maxRedirects: 5,
        timeout: 6000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1'
        }
      });
      const finalUrl = String(resp.request?.res?.responseUrl || '');
      const resolvedMatch = finalUrl.match(/\/place\/(\d{5,15})/) || finalUrl.match(/[?&]id=(\d{5,15})/);
      if (resolvedMatch) return resolvedMatch[1];
      const bodyMatch = String(resp.data || '').match(/place\.naver\.com\/(?:restaurant|hospital|beauty|hairshop|place)\/(\d{5,15})/);
      if (bodyMatch) return bodyMatch[1];
    } catch (err: any) {
      console.warn('Naver short URL resolve warning:', err?.message || err);
    }
  }
  return null;
}

async function fetchNaverPlaceFullProfile(
  rawUrlOrId: string,
  storeKeyword = ''
): Promise<{
  storeKeyword: string;
  placeUrl: string;
  placeId: string;
  placeName: string;
  category: string;
  roadAddress: string;
  visitorReviews: number;
  blogReviews: number;
  totalReviews: number;
  rating: number | null;
  textReviews: number;
  hasBooking: boolean;
  hasTalktalk: boolean;
  missingFields: string[];
  completenessPercent: number;
  error?: string;
} | null> {
  const placeId = await extractNaverPlaceId(rawUrlOrId);
  if (!placeId) return null;

  try {
    const resp = await axios.get(`https://m.place.naver.com/place/${placeId}/home`, {
      timeout: 8000,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
        Referer: 'https://m.place.naver.com/',
        'Accept-Language': 'ko-KR,ko;q=0.9'
      }
    });
    const html = String(resp.data || '');

    let placeName = '';
    let category = '';
    let roadAddress = '';
    let visitorReviews: number | null = null;
    let blogReviews: number | null = null;
    let rating: number | null = null;
    let textReviews = 0;
    let hasBooking = false;
    let hasTalktalk = false;
    const missingFields: string[] = [];

    const apolloMatch = html.match(/window\.__APOLLO_STATE__\s*=\s*(\{.*?\});/s);
    if (apolloMatch) {
      try {
        const apollo = JSON.parse(apolloMatch[1]);
        const detailKey =
          Object.keys(apollo).find((k) => k === `PlaceDetailBase:${placeId}`) ||
          Object.keys(apollo).find((k) => k.startsWith('PlaceDetailBase:'));
        if (detailKey && apollo[detailKey]) {
          const detail = apollo[detailKey];
          if (typeof detail.name === 'string') placeName = detail.name;
          if (typeof detail.category === 'string') category = detail.category;
          if (typeof detail.roadAddress === 'string' && detail.roadAddress) {
            roadAddress = detail.roadAddress;
          } else if (typeof detail.address === 'string') {
            roadAddress = detail.address;
          }
          if (typeof detail.visitorReviewsTotal === 'number') {
            visitorReviews = detail.visitorReviewsTotal;
          }
          if (typeof detail.cafeBlogReviewsTotal === 'number') {
            blogReviews = detail.cafeBlogReviewsTotal;
          }
          if (typeof detail.visitorReviewsScore === 'number') {
            rating = Math.round(detail.visitorReviewsScore * 100) / 100;
          }
          if (typeof detail.visitorReviewsTextReviewTotal === 'number') {
            textReviews = detail.visitorReviewsTextReviewTotal;
          }
          if (detail.talktalkUrl) hasTalktalk = true;
          const mi = detail.missingInfo;
          if (mi && typeof mi === 'object') {
            if (mi.isBizHourMissing) missingFields.push('영업시간');
            if (mi.isMenuImageMissing) missingFields.push('메뉴/가격 이미지');
            if (mi.isDescriptionMissing) missingFields.push('업체 소개글');
            if (mi.isConveniencesMissing) missingFields.push('편의시설');
          }
        }
        const rootQuery = apollo.ROOT_QUERY || {};
        const rootJson = JSON.stringify(rootQuery);
        if (/booking|reservation/i.test(rootJson) || /네이버\s*예약/.test(html)) {
          hasBooking = true;
        }
      } catch {
        // fallback to regex below
      }
    }

    if (visitorReviews === null) {
      const mVisitor = html.match(/방문자\s*리뷰[^0-9]{0,20}([0-9,]+)/);
      visitorReviews = mVisitor ? Number(mVisitor[1].replace(/,/g, '')) || 0 : 0;
    }
    if (blogReviews === null) {
      const mBlog = html.match(/블로그\s*리뷰[^0-9]{0,20}([0-9,]+)/);
      blogReviews = mBlog ? Number(mBlog[1].replace(/,/g, '')) || 0 : 0;
    }
    if (!placeName) {
      const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
      if (titleMatch) {
        placeName = titleMatch[1].replace(/\s*:\s*네이버.*$/, '').trim();
      }
    }
    if (!hasBooking && /네이버\s*예약|예약하기/.test(html)) {
      hasBooking = true;
    }
    if (!hasTalktalk && /톡톡|talk\.naver\.com/.test(html)) {
      hasTalktalk = true;
    }

    const totalChecklist = 6;
    const completedChecklist =
      (placeName ? 1 : 0) +
      (roadAddress ? 1 : 0) +
      (missingFields.includes('영업시간') ? 0 : 1) +
      (missingFields.includes('업체 소개글') ? 0 : 1) +
      (hasBooking || hasTalktalk ? 1 : 0) +
      (missingFields.includes('메뉴/가격 이미지') ? 0 : 1);
    const completenessPercent = Math.round((completedChecklist / totalChecklist) * 100);

    return {
      storeKeyword,
      placeUrl: rawUrlOrId,
      placeId,
      placeName: placeName || `플레이스 #${placeId}`,
      category,
      roadAddress,
      visitorReviews,
      blogReviews,
      totalReviews: visitorReviews + blogReviews,
      rating,
      textReviews,
      hasBooking,
      hasTalktalk,
      missingFields,
      completenessPercent
    };
  } catch (err: any) {
    console.warn(`Naver Place full profile warning for ${placeId}:`, err?.message || err);
    return {
      storeKeyword,
      placeUrl: rawUrlOrId,
      placeId,
      placeName: `플레이스 #${placeId}`,
      category: '',
      roadAddress: '',
      visitorReviews: 0,
      blogReviews: 0,
      totalReviews: 0,
      rating: null,
      textReviews: 0,
      hasBooking: false,
      hasTalktalk: false,
      missingFields: [],
      completenessPercent: 0,
      error: err?.message || '플레이스 정보 조회 실패'
    };
  }
}

async function fetchNaverPlaceReviewStats(rawUrl: string): Promise<{
  placeId: string;
  placeName: string;
  visitorReviews: number;
  blogReviews: number;
  totalReviews: number;
} | null> {
  const full = await fetchNaverPlaceFullProfile(rawUrl);
  if (!full || full.error) return null;
  return {
    placeId: full.placeId,
    placeName: full.placeName,
    visitorReviews: full.visitorReviews,
    blogReviews: full.blogReviews,
    totalReviews: full.totalReviews
  };
}

function parseIntSafe(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const parsed = Number(String(val ?? '').replace(/[^0-9]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

async function searchNaverPlaceRankings(
  targetKeyword: string,
  maxRankScan = 30
): Promise<{
  totalPlaces: number;
  items: Array<{
    rank: number;
    placeId: string;
    name: string;
    category: string;
    roadAddress: string;
    visitorReviews: number;
    blogReviews: number;
    totalReviews: number;
    rating: number | null;
  }>;
  source: 'graphql' | 'mobile_fallback';
}> {
  const mUserAgent =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
  const clampedDisplay = Math.min(30, Math.max(20, Number(maxRankScan) || 30));

  // Primary: Naver Place GraphQL API (returns full ranked list up to 30 places with review counts)
  try {
    const gqRes = await axios.post(
      'https://nx-api.place.naver.com/graphql',
      [
        {
          operationName: 'getPlacesList',
          variables: {
            input: {
              query: targetKeyword,
              start: 1,
              display: clampedDisplay,
              deviceType: 'mobile'
            }
          },
          query:
            'query getPlacesList($input: PlacesInput) { places(input: $input) { total items { id name category roadAddress visitorReviewCount blogCafeReviewCount visitorReviewScore } } }'
        }
      ],
      {
        timeout: 8000,
        headers: {
          'User-Agent': mUserAgent,
          Referer: 'https://m.place.naver.com/',
          Origin: 'https://m.place.naver.com',
          'Content-Type': 'application/json',
          'Accept-Language': 'ko-KR,ko;q=0.9'
        }
      }
    );

    const placesData = gqRes.data?.[0]?.data?.places;
    if (placesData && Array.isArray(placesData.items) && placesData.items.length > 0) {
      const items = placesData.items.map((it: any, idx: number) => {
        const visitorReviews = parseIntSafe(it.visitorReviewCount);
        const blogReviews = parseIntSafe(it.blogCafeReviewCount);
        const rawScore = it.visitorReviewScore !== null && it.visitorReviewScore !== undefined ? Number(it.visitorReviewScore) : NaN;
        return {
          rank: idx + 1,
          placeId: String(it.id || '').trim(),
          name: String(it.name || '').trim(),
          category: String(it.category || '').trim(),
          roadAddress: String(it.roadAddress || '').trim(),
          visitorReviews,
          blogReviews,
          totalReviews: visitorReviews + blogReviews,
          rating: Number.isFinite(rawScore) && rawScore > 0 ? Math.round(rawScore * 100) / 100 : null
        };
      });
      return {
        totalPlaces: parseIntSafe(placesData.total) || items.length,
        items,
        source: 'graphql'
      };
    }
  } catch (err: any) {
    console.warn(`Place GraphQL fallback triggered for "${targetKeyword}":`, err?.response?.status || err?.message);
  }

  // Fallback: Mobile Naver Place search HTML (top ranked places) + individual home enrichment
  const searchRes = await axios.get(
    `https://m.search.naver.com/search.naver?where=m_place&query=${encodeURIComponent(targetKeyword)}`,
    {
      timeout: 8000,
      headers: {
        'User-Agent': mUserAgent,
        Referer: 'https://m.search.naver.com/',
        'Accept-Language': 'ko-KR,ko;q=0.9'
      }
    }
  );
  const $ = cheerio.load(String(searchRes.data || ''));
  const orderedIds: string[] = [];
  const seenIds = new Set<string>();
  $('li').each((_, li) => {
    const html = $(li).html() || '';
    const m = html.match(/place\.naver\.com\/(?:restaurant|hospital|beauty|hairshop|place)\/(\d{5,15})/);
    if (!m || seenIds.has(m[1])) return;
    seenIds.add(m[1]);
    orderedIds.push(m[1]);
  });

  const limitedIds = orderedIds.slice(0, clampedDisplay);
  const enriched = await Promise.all(
    limitedIds.map((pid) => fetchNaverPlaceFullProfile(pid))
  );

  const items = enriched.map((prof, idx) => ({
    rank: idx + 1,
    placeId: limitedIds[idx],
    name: prof?.placeName || `플레이스 #${limitedIds[idx]}`,
    category: prof?.category || '',
    roadAddress: prof?.roadAddress || '',
    visitorReviews: prof?.visitorReviews || 0,
    blogReviews: prof?.blogReviews || 0,
    totalReviews: prof?.totalReviews || 0,
    rating: prof?.rating ?? null
  }));

  return {
    totalPlaces: items.length,
    items,
    source: 'mobile_fallback'
  };
}

app.post('/api/place-score', async (req, res) => {
  try {
    const rawPlaces = Array.isArray(req.body?.storePlaces) ? req.body.storePlaces : [];
    const rawTargets = Array.isArray(req.body?.targetKeywords) ? req.body.targetKeywords : [];
    const maxRankScan = Math.min(30, Math.max(5, Number(req.body?.maxRankScan) || 30));

    const cleanPlaces: Array<{ storeKeyword: string; placeUrl: string }> = rawPlaces
      .map((p: any) => ({
        storeKeyword: String(p?.storeKeyword || '').trim(),
        placeUrl: String(p?.placeUrl || '').trim()
      }))
      .filter((p: { storeKeyword: string; placeUrl: string }) => p.placeUrl.length > 0)
      .slice(0, 15);

    const cleanTargets: string[] = Array.from(
      new Set<string>(rawTargets.map((k: unknown) => String(k || '').trim()).filter(Boolean))
    ).slice(0, 15);

    if (cleanPlaces.length === 0) {
      return res.status(400).json({ error: '플레이스 지도 주소를 최소 1개 이상 입력해주세요.' });
    }

    // 1. Fetch full profile for each configured store Place URL
    const storeProfilesRaw = await Promise.all(
      cleanPlaces.map(async (entry) => {
        const prof = await fetchNaverPlaceFullProfile(entry.placeUrl, entry.storeKeyword || '');
        if (!prof) {
          return {
            storeKeyword: entry.storeKeyword || entry.placeUrl,
            placeUrl: entry.placeUrl,
            placeId: '',
            placeName: entry.storeKeyword || '인식 실패',
            category: '',
            roadAddress: '',
            visitorReviews: 0,
            blogReviews: 0,
            totalReviews: 0,
            rating: null,
            textReviews: 0,
            hasBooking: false,
            hasTalktalk: false,
            missingFields: [],
            completenessPercent: 0,
            error: '올바른 네이버 플레이스 URL 또는 매장 ID를 인식할 수 없습니다.'
          };
        }
        if (!prof.storeKeyword) {
          prof.storeKeyword = prof.placeName;
        }
        return prof;
      })
    );

    const validProfiles = storeProfilesRaw.filter((p) => p.placeId && !p.error);
    if (validProfiles.length === 0) {
      return res.status(400).json({
        error: '입력하신 플레이스 지도 주소에서 매장 정보를 불러오지 못했습니다. URL(m.place.naver.com / map.naver.com / naver.me)을 확인해주세요.'
      });
    }

    // 2. For each target search keyword, fetch ranked places and evaluate each store
    const normName = (s: string) => String(s || '').replace(/\s+/g, '').toLowerCase();
    const keywordBreakdowns: any[] = [];

    for (let i = 0; i < cleanTargets.length; i++) {
      const targetKw = cleanTargets[i];
      if (i > 0) {
        await new Promise((r) => setTimeout(r, 450));
      }

      const searchResult = await searchNaverPlaceRankings(targetKw, Math.max(20, maxRankScan));
      const top5 = searchResult.items.slice(0, 5);
      const avgTop5Reviews =
        top5.length > 0
          ? Math.round(top5.reduce((s, it) => s + it.totalReviews, 0) / top5.length)
          : 0;
      const avgTop5VisitorReviews =
        top5.length > 0
          ? Math.round(top5.reduce((s, it) => s + it.visitorReviews, 0) / top5.length)
          : 0;
      const avgTop5BlogReviews =
        top5.length > 0
          ? Math.round(top5.reduce((s, it) => s + it.blogReviews, 0) / top5.length)
          : 0;

      for (const prof of validProfiles) {
        const matched = searchResult.items.find(
          (item) =>
            item.placeId === prof.placeId ||
            (prof.placeName && normName(item.name) === normName(prof.placeName))
        );
        keywordBreakdowns.push({
          storeKeyword: prof.storeKeyword,
          placeId: prof.placeId,
          placeName: prof.placeName,
          targetKeyword: targetKw,
          totalPlaces: searchResult.totalPlaces,
          scannedCount: searchResult.items.length,
          rank: matched ? matched.rank : null,
          myVisitorReviews: prof.visitorReviews,
          myBlogReviews: prof.blogReviews,
          myTotalReviews: prof.totalReviews,
          avgTop5Reviews,
          avgTop5VisitorReviews,
          avgTop5BlogReviews,
          topCompetitors: searchResult.items.slice(0, 20),
          rankScore: 0,
          reviewScore: 0,
          profileScore: 0,
          totalScore: 0,
          source: searchResult.source
        });
      }
    }

    const kstMs = Date.now() + 9 * 60 * 60 * 1000;
    const dateKey = new Date(kstMs).toISOString().slice(0, 10);

    res.json({
      dateKey,
      measuredAt: new Date().toISOString(),
      storeProfiles: storeProfilesRaw,
      keywordBreakdowns
    });
  } catch (error: any) {
    console.error('Place Score Error:', error?.message || error);
    res.status(500).json({ error: error?.message || '플레이스 점수 측정 중 오류가 발생했습니다.' });
  }
});

app.post('/api/store-keyword-exposure', async (req, res) => {
  try {
    const rawKeywords = Array.isArray(req.body?.storeKeywords) ? req.body.storeKeywords : [];
    const rawPlaceUrls =
      req.body?.storePlaceUrls && typeof req.body.storePlaceUrls === 'object' ? req.body.storePlaceUrls : {};

    const cleanKeywords = Array.from(
      new Set<string>(rawKeywords.map((k: unknown) => String(k || '').trim()).filter(Boolean))
    ).slice(0, 15);

    if (cleanKeywords.length === 0) {
      return res.json({ counts: {}, total: 0, placeStats: {}, totalReviews: 0, fetchedAt: new Date().toISOString() });
    }

    const requestHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Referer: 'https://section.blog.naver.com/'
    };

    const counts: Record<string, number> = {};
    const placeStats: Record<
      string,
      {
        placeId: string;
        placeName: string;
        visitorReviews: number;
        blogReviews: number;
        totalReviews: number;
      }
    > = {};

    await Promise.all(
      cleanKeywords.map(async (kw) => {
        const blogPromise = (async () => {
          try {
            const url = `https://section.blog.naver.com/ajax/SearchList.naver?countPerPage=5&currentPage=1&keyword=${encodeURIComponent(
              kw
            )}&orderBy=recentdate`;
            const response = await axios.get(url, { headers: requestHeaders, timeout: 6000 });
            const text =
              typeof response.data === 'string'
                ? response.data.replace(/^\)\]\}',/, '').trim()
                : JSON.stringify(response.data);
            const json = JSON.parse(text);
            counts[kw] = Number(json?.result?.totalCount) || 0;
          } catch (err: any) {
            console.warn(`Store keyword exposure count warning for ${kw}:`, err?.message || err);
          }
        })();

        const placeUrl = typeof rawPlaceUrls[kw] === 'string' ? rawPlaceUrls[kw].trim() : '';
        const placePromise = placeUrl
          ? fetchNaverPlaceReviewStats(placeUrl).then((stats) => {
              if (stats) placeStats[kw] = stats;
            })
          : Promise.resolve();

        await Promise.all([blogPromise, placePromise]);
      })
    );

    const total = Object.values(counts).reduce((sum, n) => sum + (Number(n) || 0), 0);
    const totalReviews = Object.values(placeStats).reduce((sum, st) => sum + (Number(st?.totalReviews) || 0), 0);

    res.json({
      counts,
      total,
      placeStats,
      totalReviews,
      fetchedAt: new Date().toISOString()
    });
  } catch (error: any) {
    console.error('Store Keyword Exposure Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/naver-store-search', async (req, res) => {
  try {
    const rawKeywords = req.body?.storeKeywords ?? req.body?.storeKeyword ?? '';
    const cleanKeywords = Array.from(
      new Set<string>(
        (Array.isArray(rawKeywords) ? rawKeywords : String(rawKeywords || '').split(/[\n,;]+/))
          .map((k: unknown) => String(k || '').trim())
          .filter(Boolean)
      )
    ).slice(0, 15);

    if (cleanKeywords.length === 0) {
      return res.status(400).json({ error: '매장연관성 키워드를 최소 1개 이상 입력해주세요.' });
    }

    const maxPagesPerOrder = Math.min(8, Math.max(1, Number(req.body?.maxPagesPerOrder) || 5));

    const requestHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
      Referer: 'https://section.blog.naver.com/'
    };

    const cleanTitle = (raw: string) =>
      String(raw || '')
        .replace(/새\s*창\s*열림/g, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();

    const matchesStoreKeyword = (text: string, kw: string): boolean => {
      const lowerText = text.toLowerCase();
      const compactText = lowerText.replace(/\s+/g, '');
      const compactKw = kw.replace(/\s+/g, '').toLowerCase();
      if (!compactKw) return false;
      if (compactText.includes(compactKw)) return true;
      const tokens = kw
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      if (tokens.length >= 2 && tokens.every((tok) => lowerText.includes(tok))) {
        return true;
      }
      return false;
    };

    const parseSearchJson = (rawData: any) => {
      const text = typeof rawData === 'string' ? rawData.replace(/^\)\]\}',/, '').trim() : JSON.stringify(rawData);
      return JSON.parse(text);
    };

    const normalizeNaverPostDate = (raw: unknown): string => {
      if (raw === null || raw === undefined) return '';
      const formatKstYmd = (ms: number): string => {
        if (!Number.isFinite(ms) || ms <= 0) return '';
        const kst = new Date(ms + 9 * 60 * 60 * 1000);
        if (Number.isNaN(kst.getTime())) return '';
        return kst.toISOString().slice(0, 10);
      };
      if (typeof raw === 'number') return formatKstYmd(raw);
      const str = String(raw).trim();
      if (!str) return '';
      if (/^\d{10,13}$/.test(str)) {
        const num = Number(str);
        return formatKstYmd(str.length === 10 ? num * 1000 : num);
      }
      const ymdMatch = str.match(/(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/);
      if (ymdMatch) {
        return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
      }
      if (/방금|분\s*전|시간\s*전|오늘/.test(str)) return formatKstYmd(Date.now());
      const parsed = new Date(str);
      return !Number.isNaN(parsed.getTime()) ? formatKstYmd(parsed.getTime()) : '';
    };

    interface BloggerCandidate {
      username: string;
      blog_name: string;
      author: string;
      bestRank: number;
      latestPostDate: string;
      logNo: string;
      url: string;
      title: string;
      matchedKeywordSet: Set<string>;
      linksMap: Map<string, { title: string; link: string; postDate?: string }>;
    }

    const bloggerMap = new Map<string, BloggerCandidate>();
    let totalScannedPosts = 0;
    const seenPostKeys = new Set<string>();

    for (const kw of cleanKeywords) {
      for (const orderBy of ['sim', 'recentdate'] as const) {
        let currentPage = 1;
        let totalCount = 0;

        while (currentPage <= maxPagesPerOrder) {
          try {
            const searchUrl = `https://section.blog.naver.com/ajax/SearchList.naver?countPerPage=30&currentPage=${currentPage}&keyword=${encodeURIComponent(
              kw
            )}&orderBy=${orderBy}`;
            const response = await axios.get(searchUrl, { headers: requestHeaders, timeout: 8000 });
            const json = parseSearchJson(response.data);
            if (currentPage === 1) {
              totalCount = Number(json?.result?.totalCount) || 0;
            }
            const searchList = Array.isArray(json?.result?.searchList) ? json.result.searchList : [];
            if (searchList.length === 0) break;

            for (let idx = 0; idx < searchList.length; idx++) {
              const item = searchList[idx];
              const username = String(item.blogId || item.domainIdOrBlogId || '').trim();
              if (!username) continue;

              const logNo = String(item.logNo || '').trim();
              const postUrl = String(item.postUrl || (logNo ? `https://blog.naver.com/${username}/${logNo}` : ''));
              if (!postUrl) continue;

              const postKey = logNo ? `${username.toLowerCase()}_${logNo}` : postUrl;
              if (!seenPostKeys.has(postKey)) {
                seenPostKeys.add(postKey);
                totalScannedPosts++;
              }

              const title = cleanTitle(item.noTagTitle || item.title || '');
              const contents = cleanTitle(item.contents || '');
              const blogName = cleanTitle(item.blogName || '');
              const nickName = cleanTitle(item.nickName || '');
              if (!title) continue;

              const combinedText = `${title} ${contents} ${blogName}`;
              const matchedKwsForPost = cleanKeywords.filter((targetKw) => matchesStoreKeyword(combinedText, targetKw));
              if (matchedKwsForPost.length === 0) continue;

              const postDate = normalizeNaverPostDate(item.addDate);
              const rank = (currentPage - 1) * 30 + idx + 1;
              const effectiveRank = orderBy === 'sim' ? rank : rank + 30;
              const keyLower = username.toLowerCase();

              let candidate = bloggerMap.get(keyLower);
              if (!candidate) {
                candidate = {
                  username,
                  blog_name: blogName || username,
                  author: nickName || blogName || username,
                  bestRank: effectiveRank,
                  latestPostDate: postDate,
                  logNo,
                  url: postUrl,
                  title,
                  matchedKeywordSet: new Set<string>(),
                  linksMap: new Map<string, { title: string; link: string; postDate?: string }>()
                };
                bloggerMap.set(keyLower, candidate);
              } else {
                if (postDate && (!candidate.latestPostDate || postDate > candidate.latestPostDate)) {
                  candidate.latestPostDate = postDate;
                }
                if (effectiveRank < candidate.bestRank) {
                  candidate.bestRank = effectiveRank;
                  if (logNo) candidate.logNo = logNo;
                  candidate.url = postUrl;
                  candidate.title = title;
                }
                if (!candidate.blog_name && blogName) candidate.blog_name = blogName;
                if (!candidate.author && nickName) candidate.author = nickName;
              }

              matchedKwsForPost.forEach((mk) => candidate!.matchedKeywordSet.add(mk));
              const prevLink = candidate.linksMap.get(postUrl);
              if (!prevLink && candidate.linksMap.size < 20) {
                candidate.linksMap.set(postUrl, postDate ? { title, link: postUrl, postDate } : { title, link: postUrl });
              } else if (prevLink && !prevLink.postDate && postDate) {
                candidate.linksMap.set(postUrl, { ...prevLink, postDate });
              }
            }

            if (currentPage * 30 >= totalCount) break;
            currentPage++;
            await new Promise((r) => setTimeout(r, 120));
          } catch (err: any) {
            if (err?.response?.status === 403 && bloggerMap.size === 0) {
              return res.status(500).json({
                error: '네이버 검색 보안 정책(403 Forbidden)으로 인해 요청이 일시 제한되었습니다. 잠시 후 다시 시도해주세요.'
              });
            }
            console.warn(`Naver store search warning (${kw}, ${orderBy}, p${currentPage}):`, err?.message || err);
            break;
          }
        }
      }
    }

    const candidates = Array.from(bloggerMap.values())
      .sort(
        (a, b) =>
          (b.latestPostDate || '').localeCompare(a.latestPostDate || '') ||
          a.bestRank - b.bestRank ||
          b.linksMap.size - a.linksMap.size
      )
      .slice(0, 150)
      .map((c) => ({
        username: c.username,
        blog_name: c.blog_name,
        author: c.author,
        bestRank: c.bestRank,
        logNo: c.logNo,
        url: c.url,
        title: c.title,
        matchedKeywords: Array.from(c.matchedKeywordSet),
        relevance_links: Array.from(c.linksMap.values()).sort((a, b) =>
          (b.postDate || '').localeCompare(a.postDate || '')
        )
      }));

    res.json({
      candidates,
      totalScannedPosts,
      scannedKeywords: cleanKeywords
    });
  } catch (error: any) {
    console.error('Naver Store Search Error:', error?.message || error);
    res.status(500).json({ error: error?.message || '네이버 매장연관 검색 중 오류가 발생했습니다.' });
  }
});

app.post('/api/enrich-store-blogger', async (req, res) => {
  try {
    const {
      username,
      blog_name: initialBlogName = '',
      author: initialAuthor = '',
      bestRank = 20,
      logNo = '',
      url = '',
      title = '',
      storeKeywords = [],
      existingLinks = []
    } = req.body || {};

    const cleanUsername = String(username || '').trim();
    if (!cleanUsername) {
      return res.status(400).json({ error: 'username is required' });
    }

    const cleanKeywords = (Array.isArray(storeKeywords) ? storeKeywords : String(storeKeywords || '').split(/[\n,;]+/))
      .map((k: unknown) => String(k || '').trim())
      .filter(Boolean);

    const cleanTitle = (raw: string) =>
      String(raw || '')
        .replace(/새\s*창\s*열림/g, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();

    const matchesStoreKeyword = (text: string, kw: string): boolean => {
      const lowerText = text.toLowerCase();
      const compactText = lowerText.replace(/\s+/g, '');
      const compactKw = kw.replace(/\s+/g, '').toLowerCase();
      if (!compactKw) return false;
      if (compactText.includes(compactKw)) return true;
      const tokens = kw
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      return tokens.length >= 2 && tokens.every((tok) => lowerText.includes(tok));
    };

    let blogName = String(initialBlogName || cleanUsername);
    let author = String(initialAuthor || blogName || cleanUsername);
    let profileText = '';
    let followers = '0';
    let totalPosts = '0';
    let category = '';
    let pcHtmlForEmail = '';

    const normalizeNaverPostDate = (raw: unknown): string => {
      if (raw === null || raw === undefined) return '';
      const formatKstYmd = (ms: number): string => {
        if (!Number.isFinite(ms) || ms <= 0) return '';
        const kst = new Date(ms + 9 * 60 * 60 * 1000);
        if (Number.isNaN(kst.getTime())) return '';
        return kst.toISOString().slice(0, 10);
      };
      if (typeof raw === 'number') return formatKstYmd(raw);
      const str = String(raw).trim();
      if (!str) return '';
      if (/^\d{10,13}$/.test(str)) {
        const num = Number(str);
        return formatKstYmd(str.length === 10 ? num * 1000 : num);
      }
      const ymdMatch = str.match(/(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/);
      if (ymdMatch) {
        return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
      }
      if (/방금|분\s*전|시간\s*전|오늘/.test(str)) return formatKstYmd(Date.now());
      const parsed = new Date(str);
      return !Number.isNaN(parsed.getTime()) ? formatKstYmd(parsed.getTime()) : '';
    };

    const linksMap = new Map<string, { title: string; link: string; postDate?: string }>();
    if (Array.isArray(existingLinks)) {
      for (const l of existingLinks) {
        if (l?.link && l?.title) {
          linksMap.set(
            String(l.link),
            l.postDate
              ? { title: String(l.title), link: String(l.link), postDate: String(l.postDate) }
              : { title: String(l.title), link: String(l.link) }
          );
        }
      }
    }
    const extraMatchedKeywords = new Set<string>();

    await Promise.all([
      (async () => {
        try {
          const mUrl = `https://m.blog.naver.com/${cleanUsername}`;
          const mRes = await axios.get(mUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' },
            timeout: 5000
          });
          const mHtml = String(mRes.data || '');
          const $m = cheerio.load(mHtml);
          profileText = $m('meta[property="og:description"]').attr('content') || '';
          const ogTitle = $m('meta[property="og:title"]').attr('content') || '';
          if (ogTitle) {
            blogName = ogTitle.replace(' : 네이버 블로그', '').trim() || blogName;
          }
          const followerMatch = mHtml.match(/"subscriberCount"\s*:\s*(\d+)/);
          if (followerMatch) {
            followers = parseInt(followerMatch[1], 10).toLocaleString();
          }
        } catch {}
      })(),
      (async () => {
        try {
          const infoUrl = `https://m.blog.naver.com/rego/BlogInfo.naver?blogId=${cleanUsername}`;
          const infoRes = await axios.get(infoUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            timeout: 4500
          });
          if (typeof infoRes.data === 'string') {
            const info = JSON.parse(infoRes.data.replace(/^\)\]\}',/, '').trim());
            if (info?.result?.blogName) blogName = info.result.blogName;
            if (info?.result?.nickName) author = info.result.nickName;
          }
        } catch {}
      })(),
      (async () => {
        try {
          const pcListUrl = `https://blog.naver.com/PostList.naver?blogId=${cleanUsername}`;
          const pcRes = await axios.get(pcListUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            timeout: 5000
          });
          pcHtmlForEmail = String(pcRes.data || '');
          const postMatch =
            pcHtmlForEmail.match(/<span[^>]*id="category-name"[^>]*>[^<]*<\/span>[^<]*<span[^>]*>([0-9,]+)<\/span>/) ||
            pcHtmlForEmail.match(/전체보기[^0-9]*([0-9,]+)/) ||
            pcHtmlForEmail.match(/전체글[^0-9]*([0-9,]+)/);
          if (postMatch) totalPosts = postMatch[1];
        } catch {}
      })(),
      (async () => {
        if (!logNo) return;
        try {
          const mPostUrl = `https://m.blog.naver.com/${cleanUsername}/${logNo}`;
          const mPostRes = await axios.get(mPostUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' },
            timeout: 4500
          });
          const $mp = cheerio.load(String(mPostRes.data || ''));
          category = $mp('.blog_category').text().trim() || $mp('.category').text().trim();
        } catch {}
      })(),
      (async () => {
        if (cleanKeywords.length === 0) return;
        try {
          const postListUrl = `https://blog.naver.com/PostTitleListAsync.naver?blogId=${cleanUsername}&viewdate=&currentPage=1&categoryNo=&parentCategoryNo=&countPerPage=30`;
          const postListRes = await axios.get(postListUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
              Referer: `https://blog.naver.com/${cleanUsername}`
            },
            timeout: 4500
          });
          let parsed: any = null;
          if (postListRes.data && typeof postListRes.data === 'object') {
            parsed = postListRes.data;
          } else if (typeof postListRes.data === 'string' && postListRes.data.includes('postList')) {
            parsed = JSON.parse(postListRes.data.replace(/\\'/g, "'"));
          }
          if (Array.isArray(parsed?.postList)) {
            for (const p of parsed.postList) {
              let rawTitle = String(p.title || '');
              try {
                rawTitle = decodeURIComponent(rawTitle).replace(/\+/g, ' ');
              } catch {
                rawTitle = rawTitle.replace(/\+/g, ' ');
              }
              const cleaned = cleanTitle(rawTitle);
              const matched = cleanKeywords.filter((kw) => matchesStoreKeyword(cleaned, kw));
              if (matched.length > 0 && p.logNo) {
                matched.forEach((mk) => extraMatchedKeywords.add(mk));
                const pUrl = `https://blog.naver.com/${cleanUsername}/${p.logNo}`;
                const postDate = normalizeNaverPostDate(p.addDate);
                const prev = linksMap.get(pUrl);
                if (!prev && linksMap.size < 20) {
                  linksMap.set(pUrl, postDate ? { title: cleaned, link: pUrl, postDate } : { title: cleaned, link: pUrl });
                } else if (prev && !prev.postDate && postDate) {
                  linksMap.set(pUrl, { ...prev, postDate });
                }
              }
            }
          }
        } catch {}
      })()
    ]);

    let contact = extractEmail(profileText, cleanUsername);
    if ((contact === '정보 없음' || contact === `${cleanUsername}@naver.com`) && pcHtmlForEmail) {
      const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
      const matches = pcHtmlForEmail.match(emailRegex);
      if (matches) {
        for (const m of matches) {
          if (!m.includes('Profile_defaultIMG') && !m.includes('naver.com/') && !m.includes('.png') && !m.includes('.jpg')) {
            contact = m;
            break;
          }
        }
      }
    }
    if (contact === '정보 없음') {
      contact = `${cleanUsername}@naver.com`;
    }

    const baseScores = calculateDefaultScores(Math.max(1, Number(bestRank) || 20));
    const multiPostBonus = Math.min(6, Math.max(0, linksMap.size - 1) * 3);
    const totalScore = Math.min(100, baseScores.total_score + multiPostBonus);
    const grade =
      totalScore >= 80 ? 'S등급' : totalScore >= 60 ? 'A등급' : totalScore >= 40 ? 'B등급' : 'C등급';

    res.json({
      username: cleanUsername,
      blog_name: blogName,
      author,
      contact,
      category: category || '일반/리뷰',
      followers,
      total_posts: totalPosts,
      total_score: totalScore,
      grade,
      url: url || `https://blog.naver.com/${cleanUsername}`,
      title: title || blogName,
      extraMatchedKeywords: Array.from(extraMatchedKeywords),
      relevance_links: Array.from(linksMap.values()).sort((a, b) =>
        (b.postDate || '').localeCompare(a.postDate || '')
      )
    });
  } catch (error: any) {
    console.error('Enrich Store Blogger Error:', error?.message || error);
    res.status(500).json({ error: error?.message || '블로거 상세 정보 조회 중 오류가 발생했습니다.' });
  }
});

app.post('/api/lookup-blogger-from-input', async (req, res) => {
  try {
    const rawInput = String(req.body?.input || '').trim();
    const rawKeywords = req.body?.storeKeywords ?? '';
    if (!rawInput) {
      return res.status(400).json({ error: '블로그 글 URL 또는 블로그 아이디를 입력해주세요.' });
    }

    const cleanKeywords = Array.from(
      new Set<string>(
        (Array.isArray(rawKeywords) ? rawKeywords : String(rawKeywords || '').split(/[\n,;]+/))
          .map((k: unknown) => String(k || '').trim())
          .filter(Boolean)
      )
    );

    const reservedNaverPaths = new Set([
      'postview.naver',
      'postlist.naver',
      'myblog.naver',
      'nblogtop.naver',
      'section.naver',
      'feedlist.naver',
      'prologue',
      'rss',
      'admin',
      'blog',
      'comment'
    ]);

    const extractIdAndLogNoFromUrl = (rawUrl: string): { username: string; logNo: string } => {
      try {
        const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
        const host = parsed.hostname.toLowerCase();
        const qBlogId = (parsed.searchParams.get('blogId') || '').trim();
        const qLogNo = (parsed.searchParams.get('logNo') || '').trim();
        if (qBlogId) {
          return { username: qBlogId, logNo: /^\d+$/.test(qLogNo) ? qLogNo : '' };
        }
        const segments = parsed.pathname.split('/').filter(Boolean);
        if (host.includes('blog.naver.com') && segments.length > 0) {
          const first = segments[0];
          if (!reservedNaverPaths.has(first.toLowerCase()) && /^[a-zA-Z0-9_-]{3,40}$/.test(first)) {
            const second = segments[1] && /^\d+$/.test(segments[1]) ? segments[1] : '';
            return { username: first, logNo: second };
          }
        }
        // e.g. username.blog.me/logNo
        const blogMeMatch = host.match(/^([a-zA-Z0-9_-]+)\.blog\.me$/i);
        if (blogMeMatch) {
          const second = segments[0] && /^\d+$/.test(segments[0]) ? segments[0] : '';
          return { username: blogMeMatch[1], logNo: second };
        }
      } catch {}
      return { username: '', logNo: '' };
    };

    let username = '';
    let logNo = '';
    let resolvedPostTitle = '';
    let resolvedPostDate = '';
    let resolvedPostUrl = '';

    if (/^https?:\/\//i.test(rawInput) || rawInput.includes('.')) {
      const normalizedUrl = /^https?:\/\//i.test(rawInput) ? rawInput : `https://${rawInput}`;
      const direct = extractIdAndLogNoFromUrl(normalizedUrl);
      username = direct.username;
      logNo = direct.logNo;
      if (logNo) resolvedPostUrl = normalizedUrl;

      if (!username) {
        try {
          const pageRes = await axios.get(normalizedUrl, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
            },
            maxRedirects: 5,
            timeout: 6500
          });
          const finalUrl = String((pageRes.request as any)?.res?.responseUrl || normalizedUrl);
          const fromFinal = extractIdAndLogNoFromUrl(finalUrl);
          username = fromFinal.username;
          logNo = fromFinal.logNo || logNo;
          if (logNo) resolvedPostUrl = finalUrl;

          const html = String(pageRes.data || '');
          if (!username) {
            const urlMatch =
              html.match(/https?:\/\/(?:m\.)?blog\.naver\.com\/([a-zA-Z0-9_-]{3,40})(?:\/(\d{6,}))?/i) ||
              html.match(/blogId["']?\s*[:=]\s*["']([a-zA-Z0-9_-]{3,40})["']/i);
            if (urlMatch && !reservedNaverPaths.has(urlMatch[1].toLowerCase())) {
              username = urlMatch[1];
              if (!logNo && urlMatch[2]) logNo = urlMatch[2];
            }
          }
          if (!logNo) {
            const logMatch = html.match(/logNo["']?\s*[:=]\s*["']?(\d{6,})["']?/i);
            if (logMatch) logNo = logMatch[1];
          }
        } catch {}
      }
    } else {
      const cleanedId = rawInput.replace(/^@/, '').trim();
      if (/^[a-zA-Z0-9_-]{3,40}$/.test(cleanedId)) {
        username = cleanedId;
      }
    }

    if (!username) {
      return res.status(400).json({
        error: '네이버 블로그 글 URL이나 블로그 아이디를 찾을 수 없습니다. (예: https://blog.naver.com/아이디/글번호)'
      });
    }

    const cleanTitle = (raw: string) =>
      String(raw || '')
        .replace(/새\s*창\s*열림/g, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();

    const normalizeNaverPostDate = (raw: unknown): string => {
      if (raw === null || raw === undefined) return '';
      const formatKstYmd = (ms: number): string => {
        if (!Number.isFinite(ms) || ms <= 0) return '';
        const kst = new Date(ms + 9 * 60 * 60 * 1000);
        if (Number.isNaN(kst.getTime())) return '';
        return kst.toISOString().slice(0, 10);
      };
      if (typeof raw === 'number') return formatKstYmd(raw);
      const str = String(raw).trim();
      if (!str) return '';
      if (/^\d{10,13}$/.test(str)) {
        const num = Number(str);
        return formatKstYmd(str.length === 10 ? num * 1000 : num);
      }
      const ymdMatch = str.match(/(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/);
      if (ymdMatch) {
        return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
      }
      if (/방금|분\s*전|시간\s*전|오늘/.test(str)) return formatKstYmd(Date.now());
      const parsed = new Date(str);
      return !Number.isNaN(parsed.getTime()) ? formatKstYmd(parsed.getTime()) : '';
    };

    const matchesStoreKeyword = (text: string, kw: string): boolean => {
      const lowerText = text.toLowerCase();
      const compactText = lowerText.replace(/\s+/g, '');
      const compactKw = kw.replace(/\s+/g, '').toLowerCase();
      if (!compactKw) return false;
      if (compactText.includes(compactKw)) return true;
      const tokens = kw
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      return tokens.length >= 2 && tokens.every((tok) => lowerText.includes(tok));
    };

    let blogName = username;
    let author = username;
    let profileText = '';
    let followers = '0';
    let totalPosts = '0';
    let category = '';
    let pcHtmlForEmail = '';
    let latestLogNo = logNo;

    const linksMap = new Map<string, { title: string; link: string; postDate?: string }>();
    const extraMatchedKeywords = new Set<string>();

    await Promise.all([
      (async () => {
        try {
          const mUrl = `https://m.blog.naver.com/${username}`;
          const mRes = await axios.get(mUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' },
            timeout: 5500
          });
          const mHtml = String(mRes.data || '');
          const $m = cheerio.load(mHtml);
          profileText = $m('meta[property="og:description"]').attr('content') || '';
          const ogTitle = $m('meta[property="og:title"]').attr('content') || '';
          if (ogTitle) {
            blogName = ogTitle.replace(' : 네이버 블로그', '').trim() || blogName;
          }
          const followerMatch = mHtml.match(/"subscriberCount"\s*:\s*(\d+)/);
          if (followerMatch) {
            followers = parseInt(followerMatch[1], 10).toLocaleString();
          }
        } catch {}
      })(),
      (async () => {
        try {
          const infoUrl = `https://m.blog.naver.com/rego/BlogInfo.naver?blogId=${username}`;
          const infoRes = await axios.get(infoUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            timeout: 5000
          });
          if (typeof infoRes.data === 'string') {
            const info = JSON.parse(infoRes.data.replace(/^\)\]\}',/, '').trim());
            if (info?.result?.blogName) blogName = info.result.blogName;
            if (info?.result?.nickName) author = info.result.nickName;
          }
        } catch {}
      })(),
      (async () => {
        try {
          const pcListUrl = `https://blog.naver.com/PostList.naver?blogId=${username}`;
          const pcRes = await axios.get(pcListUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            timeout: 5500
          });
          pcHtmlForEmail = String(pcRes.data || '');
          const postMatch =
            pcHtmlForEmail.match(/<span[^>]*id="category-name"[^>]*>[^<]*<\/span>[^<]*<span[^>]*>([0-9,]+)<\/span>/) ||
            pcHtmlForEmail.match(/전체보기[^0-9]*([0-9,]+)/) ||
            pcHtmlForEmail.match(/전체글[^0-9]*([0-9,]+)/);
          if (postMatch) totalPosts = postMatch[1];
        } catch {}
      })(),
      (async () => {
        try {
          const postListUrl = `https://blog.naver.com/PostTitleListAsync.naver?blogId=${username}&viewdate=&currentPage=1&categoryNo=&parentCategoryNo=&countPerPage=30`;
          const postListRes = await axios.get(postListUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
              Referer: `https://blog.naver.com/${username}`
            },
            timeout: 5000
          });
          let parsed: any = null;
          if (postListRes.data && typeof postListRes.data === 'object') {
            parsed = postListRes.data;
          } else if (typeof postListRes.data === 'string' && postListRes.data.includes('postList')) {
            parsed = JSON.parse(postListRes.data.replace(/\\'/g, "'"));
          }
          if (Array.isArray(parsed?.postList)) {
            if (!latestLogNo && parsed.postList[0]?.logNo) {
              latestLogNo = String(parsed.postList[0].logNo);
            }
            for (const p of parsed.postList) {
              let rawTitle = String(p.title || '');
              try {
                rawTitle = decodeURIComponent(rawTitle).replace(/\+/g, ' ');
              } catch {
                rawTitle = rawTitle.replace(/\+/g, ' ');
              }
              const cleaned = cleanTitle(rawTitle);
              const postDate = normalizeNaverPostDate(p.addDate);
              if (logNo && String(p.logNo) === logNo) {
                resolvedPostTitle = cleaned;
                resolvedPostDate = postDate;
              }
              if (cleanKeywords.length > 0 && p.logNo) {
                const matched = cleanKeywords.filter((kw) => matchesStoreKeyword(cleaned, kw));
                if (matched.length > 0) {
                  matched.forEach((mk) => extraMatchedKeywords.add(mk));
                  const pUrl = `https://blog.naver.com/${username}/${p.logNo}`;
                  if (linksMap.size < 20 && !linksMap.has(pUrl)) {
                    linksMap.set(pUrl, postDate ? { title: cleaned, link: pUrl, postDate } : { title: cleaned, link: pUrl });
                  }
                }
              }
            }
          }
        } catch {}
      })()
    ]);

    const targetDetailLogNo = logNo || latestLogNo;
    if (targetDetailLogNo) {
      try {
        const mPostUrl = `https://m.blog.naver.com/${username}/${targetDetailLogNo}`;
        const mPostRes = await axios.get(mPostUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' },
          timeout: 5000
        });
        const mPostHtml = String(mPostRes.data || '');
        const $mp = cheerio.load(mPostHtml);
        category = $mp('.blog_category').text().trim() || $mp('.category').text().trim();

        if (logNo) {
          if (!resolvedPostTitle) {
            resolvedPostTitle = cleanTitle(
              $mp('meta[property="og:title"]').attr('content') || $mp('.se-title-text').text() || ''
            ).replace(/\s*:\s*네이버\s*블로그$/, '');
          }
          if (!resolvedPostDate) {
            const dateText =
              $mp('.se_publishDate').text().trim() ||
              $mp('.blog_date').text().trim() ||
              (mPostHtml.match(/"addDate"\s*:\s*"([^"]+)"/)?.[1] || '');
            resolvedPostDate = normalizeNaverPostDate(dateText);
          }
          const canonicalUrl = `https://blog.naver.com/${username}/${logNo}`;
          resolvedPostUrl = canonicalUrl;
          if (resolvedPostTitle && cleanKeywords.length > 0) {
            const bodyText = cleanTitle($mp('.se-main-container').text().slice(0, 1500));
            const matched = cleanKeywords.filter((kw) => matchesStoreKeyword(`${resolvedPostTitle} ${bodyText}`, kw));
            if (matched.length > 0) {
              matched.forEach((mk) => extraMatchedKeywords.add(mk));
              if (!linksMap.has(canonicalUrl)) {
                linksMap.set(
                  canonicalUrl,
                  resolvedPostDate
                    ? { title: resolvedPostTitle, link: canonicalUrl, postDate: resolvedPostDate }
                    : { title: resolvedPostTitle, link: canonicalUrl }
                );
              }
            }
          }
        }
      } catch {}
    }

    let email = extractEmail(profileText, username);
    if ((email === '정보 없음' || email === `${username}@naver.com`) && pcHtmlForEmail) {
      const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
      const matches = pcHtmlForEmail.match(emailRegex);
      if (matches) {
        for (const m of matches) {
          if (!m.includes('Profile_defaultIMG') && !m.includes('naver.com/') && !m.includes('.png') && !m.includes('.jpg')) {
            email = m;
            break;
          }
        }
      }
    }
    if (email === '정보 없음') {
      email = `${username}@naver.com`;
    }

    const followerNum = parseInt(followers.replace(/,/g, ''), 10) || 0;
    const postNum = parseInt(totalPosts.replace(/,/g, ''), 10) || 0;
    const baseScore =
      (followerNum >= 5000 ? 45 : followerNum >= 1000 ? 35 : followerNum >= 300 ? 25 : 15) +
      (postNum >= 500 ? 35 : postNum >= 100 ? 25 : postNum >= 30 ? 18 : 10) +
      Math.min(20, linksMap.size * 5 + 10);
    const totalScore = Math.min(100, Math.max(30, baseScore));
    const grade =
      totalScore >= 80 ? 'S등급' : totalScore >= 60 ? 'A등급' : totalScore >= 40 ? 'B등급' : 'C등급';

    res.json({
      username,
      blog_name: blogName || username,
      author: author || blogName || username,
      email,
      category: category || '일반/리뷰',
      followers,
      total_posts: totalPosts,
      total_score: totalScore,
      grade,
      extraMatchedKeywords: Array.from(extraMatchedKeywords),
      relevance_links: Array.from(linksMap.values()).sort((a, b) =>
        (b.postDate || '').localeCompare(a.postDate || '')
      ),
      detectedPost: resolvedPostUrl
        ? { title: resolvedPostTitle, link: resolvedPostUrl, postDate: resolvedPostDate }
        : null
    });
  } catch (error: any) {
    console.error('Lookup Blogger From Input Error:', error?.message || error);
    res.status(500).json({ error: error?.message || '블로거 정보 조회 중 오류가 발생했습니다.' });
  }
});

app.post('/api/resolve-post-dates', async (req, res) => {
  try {
    const rawLinks = Array.isArray(req.body?.links) ? req.body.links : [];
    const uniqueLinks: string[] = Array.from(
      new Set<string>(
        rawLinks
          .map((u: unknown) => (typeof u === 'string' ? u.trim() : ''))
          .filter((u: string): u is string => /^https?:\/\//i.test(u))
      )
    ).slice(0, 30);

    const isAllowedNaverHost = (hostname: string): boolean => {
      const h = hostname.toLowerCase();
      return (
        h === 'blog.naver.com' ||
        h === 'm.blog.naver.com' ||
        h === 'naver.me' ||
        h.endsWith('.blog.me')
      );
    };

    const formatKstYmd = (ms: number): string => {
      if (!Number.isFinite(ms) || ms <= 0) return '';
      const kst = new Date(ms + 9 * 60 * 60 * 1000);
      if (Number.isNaN(kst.getTime())) return '';
      return kst.toISOString().slice(0, 10);
    };

    const parseDateText = (raw: string): string => {
      const str = String(raw || '').trim();
      if (!str) return '';
      const ymd = str.match(/(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/);
      if (ymd) {
        return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
      }
      if (/방금|분\s*전|시간\s*전|오늘/.test(str)) return formatKstYmd(Date.now());
      if (/어제/.test(str)) return formatKstYmd(Date.now() - 24 * 60 * 60 * 1000);
      return '';
    };

    const toMobileNaverPostUrl = (rawUrl: string): string | null => {
      try {
        const parsed = new URL(rawUrl);
        if (!isAllowedNaverHost(parsed.hostname)) return null;
        if (parsed.hostname.toLowerCase() === 'naver.me' || parsed.hostname.toLowerCase().endsWith('.blog.me')) {
          return parsed.toString();
        }
        const qBlogId = parsed.searchParams.get('blogId');
        const qLogNo = parsed.searchParams.get('logNo');
        if (qBlogId && qLogNo && /^\d{6,}$/.test(qLogNo)) {
          return `https://m.blog.naver.com/${encodeURIComponent(qBlogId)}/${qLogNo}`;
        }
        const pathParts = parsed.pathname.split('/').filter(Boolean);
        if (pathParts.length >= 2 && /^\d{6,}$/.test(pathParts[1])) {
          return `https://m.blog.naver.com/${encodeURIComponent(pathParts[0])}/${pathParts[1]}`;
        }
        return parsed.toString();
      } catch {
        return null;
      }
    };

    const dates: Record<string, string> = {};
    const batchSize = 5;
    for (let i = 0; i < uniqueLinks.length; i += batchSize) {
      const batch = uniqueLinks.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (origUrl) => {
          const targetUrl = toMobileNaverPostUrl(origUrl);
          if (!targetUrl) return;
          try {
            const response = await axios.get(targetUrl, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15',
                'Accept-Language': 'ko-KR,ko;q=0.9'
              },
              timeout: 4500,
              maxRedirects: 3
            });
            const html = String(response.data || '');
            const $ = cheerio.load(html);
            const candidates = [
              $('.blog_date').first().text(),
              $('.se_publishDate').first().text(),
              $('.se_date').first().text(),
              $('span.date').first().text(),
              $('p.date').first().text(),
              $('meta[property="article:published_time"]').attr('content') || '',
              html.match(/"addDate"\s*:\s*"([^"]+)"/)?.[1] || ''
            ];
            for (const cand of candidates) {
              const ymd = parseDateText(cand);
              if (ymd) {
                dates[origUrl] = ymd;
                break;
              }
            }
          } catch {
            // Skip unreachable or private posts
          }
        })
      );
      if (i + batchSize < uniqueLinks.length) {
        await new Promise((r) => setTimeout(r, 120));
      }
    }

    res.json({ dates });
  } catch (error: any) {
    console.error('Resolve Post Dates Error:', error?.message || error);
    res.status(500).json({ error: error?.message || '작성글 날짜 조회 중 오류가 발생했습니다.' });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
