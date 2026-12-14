const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const regex1 = /const prompt = \`당신은 데이터 분석가입니다[\s\S]*?\{"contact": "추출한 연락처", "category": "카테고리"\}\`;/m;

const replace1 = `const prompt = \`당신은 데이터 분석가입니다. 아래 블로그 최근 작성글을 분석하세요.

최근 포스팅: \${JSON.stringify(blog.recent_posts)}

카테고리: 최근 포스팅을 보고 '뷰티', 'IT/테크', '맛집', '육아', '일상', '기타' 중 하나로 분류하세요.

반드시 아래 JSON 형식으로만 응답하세요:
{"category": "카테고리"}\`;`;

code = code.replace(regex1, replace1);

const regex2 = /try \{\n            const result = await ai\.models\.generateContent\(\{[\s\S]*?blog\.contact = '정보 없음';\n            blog\.category = '에러';\n        \}/m;

const replace2 = `function extractEmail(text, username) {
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

        try {
            const result = await ai.models.generateContent({
                model: 'gemini-3.6-flash',
                contents: prompt,
                config: {
                    responseMimeType: 'application/json',
                    responseSchema: {
                        type: Type.OBJECT,
                        properties: {
                            category: { type: Type.STRING, enum: ['뷰티', 'IT/테크', '맛집', '육아', '일상', '기타'] }
                        },
                        required: ["category"]
                    }
                }
            });
            
            const parsed = JSON.parse(result.text || '{}');
            blog.category = parsed.category || '기타';

        } catch (err) {
            console.error('AI Processing Error for blog', blog.url, err);
            blog.category = '에러';
        }`;

code = code.replace(regex2, replace2);

fs.writeFileSync('server.ts', code);
