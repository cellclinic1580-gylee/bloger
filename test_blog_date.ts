import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const username = 'eluuyg';
  // Try to find a recent post
  const listUrl = `https://blog.naver.com/PostTitleListAsync.naver?blogId=${username}&countPerPage=5`;
  const postRes = await axios.get(listUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }});
  
  let logNo = '';
  if (typeof postRes.data === 'string') {
      const parsed = JSON.parse(postRes.data.replace(/\\'/g, "'"));
      if (parsed && parsed.postList && parsed.postList.length > 0) {
          logNo = parsed.postList[0].logNo;
          console.log("Post List addDate:", parsed.postList[0].addDate);
      }
  }

  if (logNo) {
      const postUrl = `https://m.blog.naver.com/${username}/${logNo}`;
      const res = await axios.get(postUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
      const html = res.data;
      
      const match1 = html.match(/\\"addDate\\":\\"([^\\"]+)\\"/);
      const match2 = html.match(/se_publishDate[^>]*>([^<]+)</);
      console.log("Match 1 (addDate):", match1 ? match1[1] : null);
      console.log("Match 2 (se_publishDate):", match2 ? match2[1] : null);
      
      const $ = cheerio.load(html);
      console.log("se_publishDate text:", $('.se_publishDate').text());
      console.log("blog.date class:", $('.blog_date').text());
  }
}
test();
