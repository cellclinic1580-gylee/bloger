const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const regex = /for \(let i = 0; i < blogs\.length; i\+\+\) \{[\s\S]*?console\.log\('\[Phase 3\] Returning Data\.\.\.'\);/m;

const replace = `for (let i = 0; i < blogs.length; i++) {
        const blog = blogs[i];
        function extractEmail(text, username) {
            if (!text) return '정보 없음';
            const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}/;
            const match = text.match(emailRegex);
            if (match) return match[0];
            const partialMatch = text.match(/([a-zA-Z0-9_-]+)\\s*@\\s*naver/i);
            if (partialMatch) return partialMatch[1] + '@naver.com';
            if (text.toLowerCase().includes('@naver')) return username + '@naver.com';
            return '정보 없음';
        }
        blog.contact = extractEmail(blog.profile_text, blog.username);
    }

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

    console.log('[Phase 3] Returning Data...');`;

code = code.replace(regex, replace);

fs.writeFileSync('server.ts', code);
