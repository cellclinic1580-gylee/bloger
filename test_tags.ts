import axios from 'axios';
import * as cheerio from 'cheerio';

async function test(username: string, logNo: string) {
    const mUrl = `https://m.blog.naver.com/${username}/${logNo}`;
    const mRes = await axios.get(mUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
    const $m = cheerio.load(mRes.data);
    
    // tags might be in .tagList, .post_tag, etc
    const tags1 = $m('.post_tag a').map((i, el) => $m(el).text().trim()).get();
    const tags2 = $m('.tag_list a').map((i, el) => $m(el).text().trim()).get();
    const tags3 = $m('.tagLayer a').map((i, el) => $m(el).text().trim()).get();
    const tags4 = $m('a[href*="blog.naver.com/BlogTagListInfo"]').map((i, el) => $m(el).text().trim()).get();
    const tags5 = $m('.tag_box a').map((i, el) => $m(el).text().trim()).get();
    
    // Or in json?
    const html = mRes.data;
    const tagMatch = html.match(/"tags"\s*:\s*\[([^\]]+)\]/);
    let tagsJson = [];
    if (tagMatch) {
        tagsJson = tagMatch[1].match(/"([^"]+)"/g)?.map(t => t.replace(/"/g, '')) || [];
    }
    
    console.log(`[${username}] tags1:`, tags1);
    console.log(`[${username}] tags2:`, tags2);
    console.log(`[${username}] tags3:`, tags3);
    console.log(`[${username}] tags4:`, tags4);
    console.log(`[${username}] tags5:`, tags5);
    console.log(`[${username}] tagsJson:`, tagsJson);
}
test('jennyjelly_', '224360359657');
