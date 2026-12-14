import axios from 'axios';
import * as cheerio from 'cheerio';

async function test(username: string) {
    try {
        const mUrl = `https://m.blog.naver.com/${username}`;
        const mRes = await axios.get(mUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6)' } });
        const $m = cheerio.load(mRes.data);
        
        const countData = $m('.count_box .num').map((i, el) => $m(el).text().trim()).get();
        console.log(`[${username}] count_box num:`, countData);
        
        const html = mRes.data;
        const followerMatch = html.match(/"subscriberCount"\s*:\s*(\d+)/);
        const followerMatch2 = html.match(/"subscriber"\s*:\s*(\d+)/);
        console.log("Follower JSON:", followerMatch?.[1], followerMatch2?.[1]);
        
        // Also try to find total posts
        const postMatch = html.match(/"totalCount"\s*:\s*(\d+)/);
        console.log("Post count JSON:", postMatch?.[1]);
    } catch(e) {
        console.log("Error", e.message);
    }
}
test('jennyjelly_');
test('sudamia');
