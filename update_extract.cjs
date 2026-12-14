const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const regex = /let updateDate = blog\.update_date === '정보 없음' \? '' : blog\.update_date;[\s\S]*?blog\.raw_category = rawCategory;/m;

const replace = `let updateDate = blog.update_date === '정보 없음' ? '' : blog.update_date;
        let rawCategory = '';

        if (blog.logNo) {
            // PC first, then Mobile fallback for Category and Date
            try {
                const pcUrl = \`https://blog.naver.com/PostView.naver?blogId=\${blog.username}&logNo=\${blog.logNo}\`;
                const pcRes = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
                const html = pcRes.data;
                const $pc = cheerio.load(html);
                
                rawCategory = $pc('.blog2_series a').text().trim() || $pc('.cate_name a').text().trim() || $pc('.blog2_category a').text().trim() || $pc('.cate a').text().trim();
                if (!rawCategory) {
                    const catMatch = html.match(/이 블로그\\s+([^<]+?)\\s*카테고리 글/i) || html.match(/class="[^"]*category[^"]*"[^>]*>([^<]+)<\\/a>/i);
                    if (catMatch && catMatch[1]) rawCategory = catMatch[1].trim();
                }

                let exactDate = $pc('.se_publishDate').text().trim() || $pc('.se_date').text().trim() || $pc('.blog_date').text().trim() || $pc('p.date').text().trim() || $pc('span.date').text().trim() || $pc('span.se_publishDate').text().trim();
                if (!exactDate) {
                    const m = html.match(/"addDate"\\s*:\\s*"([^"]+)"/);
                    if (m) exactDate = m[1];
                }
                if (exactDate) updateDate = exactDate;
            } catch(e) {}
            
            // Mobile fallback
            if (!updateDate || !rawCategory) {
                try {
                    const mUrl = \`https://m.blog.naver.com/\${blog.username}/\${blog.logNo}\`;
                    const mRes = await axios.get(mUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
                    const $m = cheerio.load(mRes.data);
                    
                    if (!rawCategory) {
                        rawCategory = $m('.blog_category').text().trim() || $m('.category').text().trim();
                    }
                    if (!updateDate) {
                        let mDate = $m('.se_publishDate').text().trim() || $m('.blog_date').text().trim();
                        if (!mDate) {
                            const mMatch = mRes.data.match(/"addDate"\\s*:\\s*"([^"]+)"/);
                            if (mMatch) mDate = mMatch[1];
                        }
                        if (mDate) updateDate = mDate;
                    }
                } catch(e) {}
            }
        }

        if (updateDate) blog.update_date = updateDate;
        blog.raw_category = rawCategory || '기타';`;

code = code.replace(regex, replace);
fs.writeFileSync('server.ts', code);
