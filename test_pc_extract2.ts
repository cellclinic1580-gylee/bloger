import axios from 'axios';
import * as cheerio from 'cheerio';

async function test(username: string) {
    const listUrl = `https://blog.naver.com/PostTitleListAsync.naver?blogId=${username}&countPerPage=1`;
    const listRes = await axios.get(listUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }});
    
    if (typeof listRes.data === 'string') {
        const parsed = JSON.parse(listRes.data.replace(/\'/g, '"'));
        const logNo = parsed.postList[0].logNo;
        
        let updateDate = '';
        let rawCategory = '';
        const pcUrl = `https://blog.naver.com/PostView.naver?blogId=${username}&logNo=${logNo}`;
        const pcRes = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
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
        
        console.log(`[${username}] PC Raw Cat: ${rawCategory}, Date: ${updateDate}`);
    }
}

test('jennyjelly_');
test('pleaserang');
