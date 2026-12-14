import axios from 'axios';
import * as cheerio from 'cheerio';

async function test(username: string) {
  const listUrl = `https://blog.naver.com/PostTitleListAsync.naver?blogId=${username}&countPerPage=1`;
  const postRes = await axios.get(listUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }});
  
  if (typeof postRes.data === 'string') {
      const parsed = JSON.parse(postRes.data.replace(/\'/g, '"'));
      if (parsed && parsed.postList && parsed.postList.length > 0) {
          const logNo = parsed.postList[0].logNo;
          console.log(`[${username}] Found logNo:`, logNo);
          
          const pcUrl = `https://blog.naver.com/PostView.naver?blogId=${username}&logNo=${logNo}`;
          const pcRes = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
          const $ = cheerio.load(pcRes.data);
          const html = pcRes.data;
          
          const categoryText = $('.blog2_category').text().trim() || $('.cate_name').text().trim();
          console.log(`[${username}] PC Category:`, categoryText);
          
          let dateText = $('.se_publishDate').text().trim() || $('.se_date').text().trim();
          if (!dateText) {
             const m = html.match(/"addDate":"([^"]+)"/);
             if (m) dateText = m[1];
          }
          console.log(`[${username}] PC Date:`, dateText);
          
          const mUrl = `https://m.blog.naver.com/${username}/${logNo}`;
          const mRes = await axios.get(mUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
          const $m = cheerio.load(mRes.data);
          
          const mCat = $m('.blog_category').text().trim() || $m('.category').text().trim();
          console.log(`[${username}] Mobile Category:`, mCat);
          
          let mDate = $m('.se_publishDate').text().trim() || $m('.blog_date').text().trim();
          if (!mDate) {
              const mMatch = mRes.data.match(/"addDate":"([^"]+)"/);
              if (mMatch) mDate = mMatch[1];
          }
          console.log(`[${username}] Mobile Date:`, mDate);
          
      }
  }
}
// Test with some users
test('jennyjelly_');
test('pleaserang'); 
test('bbobbobbo7go');
