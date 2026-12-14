const fs = require('fs');

const code = `import express from 'express';
import path from 'path';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const app = express();
app.use(express.json());

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

function extractEmail(text, username) {
    if (!text) return '정보 없음';
    const emailRegex = /[\\w.-]+@[a-zA-Z\\d.-]+\\.[a-zA-Z]{2,}/;
    const match = text.match(emailRegex);
    if (match) return match[0];
    const partialMatch = text.match(/([a-zA-Z0-9_-]+)\\s*@\\s*naver/i);
    if (partialMatch) return partialMatch[1] + '@naver.com';
    if (text.toLowerCase().includes('@naver')) return username + '@naver.com';
    return '정보 없음';
}

app.post('/api/pipeline', async (req, res) => {
  try {
    const { keyword, device, searchTab, limit = 20 } = req.body;
    const maxLimit = Math.min(Number(limit), 50);
    if (!keyword) {
      return res.status(400).json({ error: 'Keyword is required' });
    }

    console.log(\`[Phase 1] Crawling Keyword: \${keyword}\`);
    const blogs = [];
    const seenUsernames = new Set();
    let start = 1;
    let pageCount = 0;

    while (blogs.length < maxLimit && pageCount < 5) {
        let searchUrl = '';
        if (device === 'Mobile') {
            if (searchTab === 'VIEW') {
                searchUrl = \`https://m.search.naver.com/search.naver?where=m_view&sm=mtb_jum&query=\${encodeURIComponent(keyword)}&start=\${start}\`;
            } else {
                searchUrl = \`https://m.search.naver.com/search.naver?where=m&sm=mtb_jum&query=\${encodeURIComponent(keyword)}&start=\${start}\`;
            }
        } else {
            if (searchTab === 'VIEW') {
                searchUrl = \`https://search.naver.com/search.naver?where=view&sm=tab_jum&query=\${encodeURIComponent(keyword)}&start=\${start}\`;
            } else {
                searchUrl = \`https://search.naver.com/search.naver?where=nexearch&sm=tab_jum&query=\${encodeURIComponent(keyword)}&start=\${start}\`;
            }
        }

        const response = await axios.get(searchUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            }
        });

        const $ = cheerio.load(response.data);
        let addedInPage = 0;

        $('a').each((i, el) => {
            let href = $(el).attr('href');
            if (href && href.includes('blog.naver.com')) {
                href = href.split('?')[0];
                const parts = href.replace('https://blog.naver.com/', '').replace('http://blog.naver.com/', '').replace('https://m.blog.naver.com/', '').split('/').filter(p => p);
                if (parts.length === 2 && !isNaN(Number(parts[1]))) {
                    const username = parts[0];
                    const text = $(el).text().trim().replace(/새 창 열림$/, '').trim();
                    if (text && text.length > 5 && !seenUsernames.has(username) && blogs.length < maxLimit) {
                        seenUsernames.add(username);
                        let dateText = '정보 없음';
                        const parentText = $(el).parent().parent().parent().parent().text();
                        const match = parentText.match(/\\d{4}\\.\\s*\\d{1,2}\\.\\s*\\d{1,2}\\.|어제|\\d+분 전|\\d+시간 전|\\d+일 전|\\d+주 전|\\d+개월 전|\\d+년 전/);
                        if (match) {
                            dateText = match[0];
                        }

                        blogs.push({
                            logNo: parts[1] || '',
                            rank: blogs.length + 1,
                            username,
                            url: href,
                            title: text,
                            blog_name: \`\${username}의 블로그\`,
                            author: username,
                            profile_text: '',
                            recent_posts: [],
                            contact: '정보 없음',
                            category: '기타',
                            update_date: dateText
                        });
                        addedInPage++;
                    }
                }
            }
        });

        if (addedInPage === 0) break;
        start += 30;
        pageCount++;
        await new Promise(resolve => setTimeout(resolve, 500));
    }

    console.log(\`[Phase 1] Found \${blogs.length} Naver blogs\`);

    // Scrape Mobile Blog for Profile & Recent Posts
    for (let i = 0; i < blogs.length; i++) {
      const blog = blogs[i];
      try {
        const blogInfoUrl = \`https://m.blog.naver.com/rego/BlogInfo.naver?blogId=\${blog.username}\`;
        const infoRes = await axios.get(blogInfoUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (typeof infoRes.data === 'string') {
            const jsonStr = infoRes.data.replace(/^\\)\\]\\}\\',/, '').trim();
            const info = JSON.parse(jsonStr);
            blog.profile_text = info.result?.introduceInfo?.introduce || '';
            blog.blog_name = info.result?.blogName || blog.blog_name;
            blog.author = info.result?.nickName || blog.author;
        }

        blog.contact = extractEmail(blog.profile_text, blog.username);

        const listUrl = \`https://blog.naver.com/PostTitleListAsync.naver?blogId=\${blog.username}&countPerPage=5\`;
        const postRes = await axios.get(listUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }});
        if (typeof postRes.data === 'string') {
            const parsed = JSON.parse(postRes.data.replace(/\\'/g, "'"));
            if (parsed && parsed.postList) {
                blog.recent_posts = parsed.postList.map((p: any) => p.title).slice(0, 5);
            }
        }
        
        if (blog.update_date === '정보 없음' && blog.logNo) {
            try {
                const postUrl = \`https://m.blog.naver.com/\${blog.username}/\${blog.logNo}\`;
                const postPageRes = await axios.get(postUrl, {
                    headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' }
                });
                
                const $post = cheerio.load(postPageRes.data);
                const blogDate = $post('.se_publishDate').text().trim() || $post('.blog_date').text().trim();
                
                if (blogDate) {
                    blog.update_date = blogDate;
                } else {
                    const match = postPageRes.data.match(/\\"addDate\\":\\"([^\\"]+)\\"/);
                    if (match && match[1]) {
                        blog.update_date = match[1];
                    }
                }
            } catch(e) {}
        }

        if (blog.recent_posts.length === 0 && blog.title) {
            blog.recent_posts.push(blog.title);
        }

      } catch (err) {
        console.error(\`Error scraping blog details for \${blog.url}\`);
        if (blog.title) blog.recent_posts.push(blog.title);
      }
    }

    console.log('[Phase 2] Sending to AI for processing in batch...');
    
    const batchData = blogs.map((b, i) => ({
        id: i,
        posts: b.recent_posts
    }));

    const prompt = \`당신은 데이터 분석가입니다. 아래 블로그들의 최근 작성글 목록을 분석하세요.

\${JSON.stringify(batchData)}

각 블로그(id)별로 최근 포스팅을 보고 '뷰티', 'IT/테크', '맛집', '육아', '일상', '기타' 중 하나로 분류하세요.

반드시 아래 JSON 배열을 포함한 객체 형식으로 응답하세요.\`;

    try {
        const result = await ai.models.generateContent({
            model: 'gemini-3.6-flash',
            contents: prompt,
            config: {
                responseMimeType: 'application/json',
                responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                        categories: {
                            type: Type.ARRAY,
                            items: {
                                type: Type.OBJECT,
                                properties: {
                                    id: { type: Type.INTEGER },
                                    category: { type: Type.STRING, enum: ['뷰티', 'IT/테크', '맛집', '육아', '일상', '기타'] }
                                },
                                required: ["id", "category"]
                            }
                        }
                    },
                    required: ["categories"]
                }
            }
        });
        
        const parsed = JSON.parse(result.text || '{}');
        const catMap = {};
        if (parsed.categories) {
            parsed.categories.forEach(c => {
                catMap[c.id] = c.category;
            });
        }
        
        for (let i = 0; i < blogs.length; i++) {
            blogs[i].category = catMap[i] || '기타';
        }

    } catch (err) {
        console.error('AI Batch Processing Error', err);
        for (let i = 0; i < blogs.length; i++) {
            blogs[i].category = '에러';
        }
    }

    console.log('[Phase 3] Returning Data...');
    res.json({ results: blogs });
  } catch (error) {
    console.error('Pipeline Error:', error);
    res.status(500).json({ error: error.message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(\`Server running on http://0.0.0.0:\${PORT}\`);
  });
}

startServer();
`;

fs.writeFileSync('server.ts', code);
