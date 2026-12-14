const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const regex = /if \(blog\.update_date === '정보 없음' && blog\.logNo\) \{[\s\S]*?if \(blog\.recent_posts\.length === 0 && blog\.title\) \{/m;

const replace = `let updateDate = blog.update_date === '정보 없음' ? '' : blog.update_date;
        let rawCategory = '';

        if (blog.logNo) {
            // Mobile first
            try {
                const mUrl = \`https://m.blog.naver.com/\${blog.username}/\${blog.logNo}\`;
                const mRes = await axios.get(mUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
                const $m = cheerio.load(mRes.data);
                
                rawCategory = $m('.blog_category').text().trim() || $m('.category').text().trim();
                if (!updateDate) {
                    updateDate = $m('.se_publishDate').text().trim() || $m('.blog_date').text().trim();
                    if (!updateDate) {
                        const mMatch = mRes.data.match(/"addDate":"([^"]+)"/);
                        if (mMatch) updateDate = mMatch[1];
                    }
                }
            } catch(e) {}
            
            // PC fallback
            if (!updateDate || !rawCategory) {
                try {
                    const pcUrl = \`https://blog.naver.com/PostView.naver?blogId=\${blog.username}&logNo=\${blog.logNo}\`;
                    const pcRes = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
                    const html = pcRes.data;
                    const $pc = cheerio.load(html);
                    
                    if (!rawCategory) {
                        const catMatch = html.match(/이 블로그\\s+([^<]+?)\\s*카테고리 글/i);
                        if (catMatch) rawCategory = catMatch[1].trim();
                        else rawCategory = $pc('.blog2_category').text().trim() || $pc('.cate_name').text().trim();
                    }
                    
                    if (!updateDate) {
                        updateDate = $pc('.se_publishDate').text().trim() || $pc('.se_date').text().trim();
                        if (!updateDate) {
                            const m = html.match(/"addDate":"([^"]+)"/);
                            if (m) updateDate = m[1];
                        }
                    }
                } catch(e) {}
            }
        }

        if (updateDate) blog.update_date = updateDate;
        blog.raw_category = rawCategory;

        if (blog.recent_posts.length === 0 && blog.title) {`;

code = code.replace(regex, replace);

// Update AI Prompt
const promptRegex = /const batchData = blogs\.map\(\(b, i\) => \(\{[\s\S]*?반드시 아래 JSON 배열을 포함한 객체 형식으로 응답하세요\.\`;/m;

const promptReplace = `const batchData = blogs.map((b, i) => ({
        id: i,
        rawCategory: b.raw_category || '',
        posts: b.recent_posts
    }));

    const prompt = \`당신은 데이터 분석가입니다. 아래 블로그들의 카테고리 정보와 최근 작성글 목록을 분석하세요.

\${JSON.stringify(batchData)}

각 블로그(id)별로 rawCategory(원래 카테고리명)와 최근 포스팅을 보고 '뷰티', 'IT/테크', '맛집', '육아', '일상', '기타' 중 가장 적합한 하나로 분류하세요.

반드시 아래 JSON 배열을 포함한 객체 형식으로 응답하세요.\`;`;

code = code.replace(promptRegex, promptReplace);

fs.writeFileSync('server.ts', code);
