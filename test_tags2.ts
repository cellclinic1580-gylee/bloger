import axios from 'axios';
import * as cheerio from 'cheerio';

async function test(username: string, logNo: string) {
    const pcUrl = `https://blog.naver.com/PostView.naver?blogId=${username}&logNo=${logNo}`;
    const pcRes = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
    const $pc = cheerio.load(pcRes.data);
    
    const tags = $pc('.wrap_tag a').map((i, el) => $pc(el).text().trim()).get();
    const tags2 = $pc('.tag_area a').map((i, el) => $pc(el).text().trim()).get();
    console.log(`[PC] tags:`, tags, tags2);
    
    // Also try regex
    const tagMatches = pcRes.data.match(/"tagName"\s*:\s*"([^"]+)"/g);
    console.log("JSON tags:", tagMatches?.map(t => t.match(/"tagName"\s*:\s*"([^"]+)"/)[1]));
}
test('jennyjelly_', '224360359657');
