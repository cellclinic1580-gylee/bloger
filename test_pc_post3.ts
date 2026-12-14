import axios from 'axios';
import * as cheerio from 'cheerio';

async function test(username: string) {
  const listUrl = `https://blog.naver.com/PostTitleListAsync.naver?blogId=${username}&countPerPage=1`;
  const postRes = await axios.get(listUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }});
  
  if (typeof postRes.data === 'string') {
      const parsed = JSON.parse(postRes.data.replace(/\'/g, '"'));
      const logNo = parsed.postList[0].logNo;
      
      const pcUrl = `https://blog.naver.com/PostView.naver?blogId=${username}&logNo=${logNo}`;
      const pcRes = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
      const html = pcRes.data;
      
      const categoryMatch = html.match(/이 블로그\s+([^<]+?)\s*카테고리 글/i);
      console.log(`[${username}] PC Regex Category:`, categoryMatch ? categoryMatch[1].trim() : 'None');
      
      const $ = cheerio.load(html);
      // find title or alt that contains category
      const linkCats = $('a[href*="categoryNo"]').map((i, el) => $(el).text().trim()).get().filter(t => t);
      console.log(`[${username}] PC Link Categories:`, [...new Set(linkCats)].slice(0, 3));
  }
}
test('jennyjelly_');
test('pleaserang'); 
test('bbobbobbo7go');
