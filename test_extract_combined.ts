import axios from 'axios';
import * as cheerio from 'cheerio';

async function extract(username: string, logNo: string) {
    let updateDate = '';
    let rawCategory = '';
    
    // Mobile first
    try {
        const mUrl = `https://m.blog.naver.com/${username}/${logNo}`;
        const mRes = await axios.get(mUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
        const $m = cheerio.load(mRes.data);
        
        rawCategory = $m('.blog_category').text().trim() || $m('.category').text().trim();
        updateDate = $m('.se_publishDate').text().trim() || $m('.blog_date').text().trim();
        if (!updateDate) {
            const mMatch = mRes.data.match(/"addDate":"([^"]+)"/);
            if (mMatch) updateDate = mMatch[1];
        }
    } catch(e) {}
    
    // PC fallback
    if (!updateDate || !rawCategory) {
        try {
            const pcUrl = `https://blog.naver.com/PostView.naver?blogId=${username}&logNo=${logNo}`;
            const pcRes = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
            const html = pcRes.data;
            const $pc = cheerio.load(html);
            
            if (!rawCategory) {
                const catMatch = html.match(/이 블로그\s+([^<]+?)\s*카테고리 글/i);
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
    
    console.log(`[${username}] Raw Cat: ${rawCategory}, Date: ${updateDate}`);
}

extract('jennyjelly_', '224360359657');
extract('pleaserang', '224356299140');
