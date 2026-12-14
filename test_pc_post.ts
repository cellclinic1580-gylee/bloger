import axios from 'axios';
import * as cheerio from 'cheerio';

async function test(username: string, logNo: string) {
  const pcUrl = `https://blog.naver.com/PostView.naver?blogId=${username}&logNo=${logNo}`;
  try {
      const pcRes = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
      const $ = cheerio.load(pcRes.data);
      
      // Try to find category
      const categoryText = $('.blog2_category').text().trim() || $('.cate_name').text().trim() || $('a[title^="이 블로그"]').text().trim();
      console.log(`[${username}] Category:`, categoryText);
      
      // Try to find update date
      const dateText = $('.se_publishDate').text().trim() || $('.blog2_container .se_publishDate').text().trim() || $('.se_date').text().trim() || $('.date').text().trim() || $('span.se_publishDate').text().trim();
      console.log(`[${username}] Date:`, dateText);
      
      // Alternate way using regex for category from the HTML
      const html = pcRes.data;
      const catMatch = html.match(/이 블로그\s+([^<]+)\s+카테고리 글/i) || html.match(/<a[^>]*category[^>]*>([^<]+)<\/a>/i);
      console.log(`[${username}] Regex Cat:`, catMatch ? catMatch[1] : 'None');
      
      const dateMatch = html.match(/"addDate":"([^"]+)"/);
      console.log(`[${username}] Regex Date:`, dateMatch ? dateMatch[1] : 'None');
      
  } catch (e) {
      console.log(`[${username}] Error`, e.message);
  }
}
// Test with some users
test('jennyjelly_', '223450919280');
test('pleaserang', '223447385929'); 
test('bbobbobbo7go', '223453898773');
