const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

// 1. Add followers and total_posts to the scraping
const scrapingRegex = /try \{\n            const tagUrl = \`https:\/\/blog\.naver\.com\/BlogTagListInfo\.naver\?blogId=\\\$\\{blog\.username\\}&logNoList=\\\$\\{blog\.logNo\\}&logType=mylog\`;/m;
const scrapingReplace = `
        blog.followers = '0';
        try {
            const mUrl = \`https://m.blog.naver.com/\${blog.username}\`;
            const mRes = await axios.get(mUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6)' } });
            const followerMatch = mRes.data.match(/"subscriberCount"\\s*:\\s*(\\d+)/);
            if (followerMatch) blog.followers = parseInt(followerMatch[1]).toLocaleString();
        } catch(e) {}
        
        blog.total_posts = '0';
        try {
            const pcListUrl = \`https://blog.naver.com/PostList.naver?blogId=\${blog.username}\`;
            const pcRes = await axios.get(pcListUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
            const postMatch = pcRes.data.match(/<span[^>]*id="category-name"[^>]*>[^<]*<\\/span>[^<]*<span[^>]*>([0-9,]+)<\\/span>/) 
                            || pcRes.data.match(/전체보기[^0-9]*([0-9,]+)/) 
                            || pcRes.data.match(/전체글[^0-9]*([0-9,]+)/);
            if (postMatch) blog.total_posts = postMatch[1];
        } catch(e) {}
        
        try {
            const tagUrl = \`https://blog.naver.com/BlogTagListInfo.naver?blogId=\${blog.username}&logNoList=\${blog.logNo}&logType=mylog\`;`;
code = code.replace(scrapingRegex, scrapingReplace);

// 2. Format tags with #
const tagsRegex = /blog\.tags = decodeURIComponent\(encodedTags\)\.split\(\',\',\)\.map\(t => t\.trim\(\)\)\.join\(\', \'\);/m;
const tagsRegex2 = /blog\.tags = decodeURIComponent\(encodedTags\)\.split\(\',\',\)\.map\(t => t\.trim\(\)\)\.join\(\', \'\);/;
// Wait, looking at server.ts:
// blog.tags = decodeURIComponent(encodedTags).split(',').map(t => t.trim()).join(', ');
const tagsRegex3 = /blog\.tags = decodeURIComponent\(encodedTags\)\.split\(','\)\.map\(t => t\.trim\(\)\)\.join\(', '\);/m;
const tagsReplace3 = `blog.tags = decodeURIComponent(encodedTags).split(',').map(t => '#' + t.trim()).join(' ');`;
code = code.replace(tagsRegex3, tagsReplace3);

// 3. Update AI prompt
const aiRegex = /const prompt = \`당신은 '오프라인 로컬 마케팅 전문가'입니다[\s\S]*?반드시 JSON 형식으로 응답하세요\.\`;/m;
const aiReplace = `const prompt = \`당신은 '오프라인 로컬 마케팅 전문가'입니다. 아래 블로그들의 정보를 바탕으로 '우리 오프라인 매장에 방문하여 양질의 리뷰를 남겨줄 최적의 홍보대사'를 선별하기 위해 분석해주세요.

\${JSON.stringify(batchData)}

각 블로그(id)별로 
- category: '뷰티', 'IT/테크', '맛집', '육아', '일상', '기타' 중 하나로 분류
- grade: 'S', 'A', 'B', 'C' 중 하나로 평가 (S: 즉시 섭외 요망, C: 섭외 보류)
- final_comment: 최종 코멘트 (한 줄)
위 항목들을 포함하여 응답하세요.

반드시 JSON 형식으로 응답하세요.\`;`;
code = code.replace(aiRegex, aiReplace);

// 4. Update Schema
const schemaRegex = /responseSchema: \{[\s\S]*?required: \["categories"\]\n                            \}/m;
const schemaReplace = `responseSchema: {
                                type: Type.OBJECT,
                                properties: {
                                    categories: {
                                        type: Type.ARRAY,
                                        items: {
                                            type: Type.OBJECT,
                                            properties: {
                                                id: { type: Type.INTEGER },
                                                category: { type: Type.STRING, enum: ['뷰티', 'IT/테크', '맛집', '육아', '일상', '기타'] },
                                                grade: { type: Type.STRING, enum: ['S', 'A', 'B', 'C'] },
                                                final_comment: { type: Type.STRING }
                                            },
                                            required: ["id", "category", "grade", "final_comment"]
                                        }
                                    }
                                },
                                required: ["categories"]
                            }`;
code = code.replace(schemaRegex, schemaReplace);

// 5. Update Mapping
const mapRegex = /blogs\[i\]\.category = data\.category \|\| blogs\[i\]\.raw_category \|\| '기타';[\s\S]*?blogs\[i\]\.final_comment = '-';\n                \}/g;
const mapReplace = `blogs[i].category = data ? (data.category || blogs[i].raw_category || '기타') : (blogs[i].raw_category || '기타');
                blogs[i].grade = data ? (data.grade || '-') : '-';
                blogs[i].final_comment = data ? (data.final_comment || '-') : '-';
                delete blogs[i].local_suitability;
                delete blogs[i].recruitment_prob;
                delete blogs[i].quality_summary;`;

// Let's use a simpler mapping replacement. We can just replace the whole mapping block.
const mapBlockRegex = /for \(let i = 0; i < blogs\.length; i\+\+\) \{\n                const data = dataMap\[i\];[\s\S]*?blogs\[i\]\.final_comment = '-';\n                \}\n            \}/m;
const mapBlockReplace = `for (let i = 0; i < blogs.length; i++) {
                const data = dataMap[i];
                if (data) {
                    blogs[i].category = data.category || blogs[i].raw_category || '기타';
                    blogs[i].grade = data.grade || '-';
                    blogs[i].final_comment = data.final_comment || '-';
                } else {
                    blogs[i].category = blogs[i].raw_category || '기타';
                    blogs[i].grade = '-';
                    blogs[i].final_comment = '-';
                }
            }`;
code = code.replace(mapBlockRegex, mapBlockReplace);

// 6. Update Error block mapping
const errBlockRegex = /for \(let i = 0; i < blogs\.length; i\+\+\) \{\n                blogs\[i\]\.category = blogs\[i\]\.raw_category \|\| '기타';[\s\S]*?blogs\[i\]\.final_comment = '-';\n            \}/g;
const errBlockReplace = `for (let i = 0; i < blogs.length; i++) {
            blogs[i].category = blogs[i].raw_category || '기타';
            blogs[i].grade = '-';
            blogs[i].final_comment = '-';
        }`;
code = code.replace(errBlockRegex, errBlockReplace);

fs.writeFileSync('server.ts', code);
