import axios from 'axios';
import * as cheerio from 'cheerio';

async function test(username: string) {
    const listUrl = `https://blog.naver.com/PostTitleListAsync.naver?blogId=${username}&countPerPage=1`;
    const listRes = await axios.get(listUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }});
    
    if (typeof listRes.data === 'string') {
        const parsed = JSON.parse(listRes.data.replace(/\'/g, '"'));
        const logNo = parsed.postList[0].logNo;
        
        const pcUrl = `https://blog.naver.com/PostView.naver?blogId=${username}&logNo=${logNo}`;
        const res = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
        const $ = cheerio.load(res.data);
        const html = res.data;
        
        const titleMatch = html.match(/"categoryName"\s*:\s*"([^"]+)"/);
        console.log(`[${username}] categoryName JSON:`, titleMatch ? titleMatch[1] : 'Not Found');
        
        // Also look at category element specifically
        let catText = $('.blog2_series a').text().trim() || $('.cate_name a').text().trim() || $('.blog2_category a').text().trim() || $('.cate a').text().trim();
        
        console.log(`[${username}] DOM Cat:`, catText);
        
        // Mobile fallback check
        const mUrl = `https://m.blog.naver.com/${username}/${logNo}`;
        const mRes = await axios.get(mUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
        const $m = cheerio.load(mRes.data);
        
        const mCat = $m('.blog_category').text().trim() || $m('.category').text().trim();
        let mDate = $m('.se_publishDate').text().trim() || $m('.blog_date').text().trim();
        console.log(`[${username}] Mobile Cat:`, mCat, `Mobile Date:`, mDate);
    }
}

test('jennyjelly_');
test('pleaserang');
test('bbobbobbo7go');
