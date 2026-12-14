import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const listUrl = `https://blog.naver.com/PostTitleListAsync.naver?blogId=skarudals3&countPerPage=1`;
  const postRes = await axios.get(listUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }});
  
  if (typeof postRes.data === 'string') {
      const parsed = JSON.parse(postRes.data.replace(/\'/g, '"'));
      if (parsed && parsed.postList && parsed.postList.length > 0) {
          const logNo = parsed.postList[0].logNo;
          console.log("Found logNo:", logNo);
          
          const postUrl = `https://m.blog.naver.com/skarudals3/${logNo}`;
          const res = await axios.get(postUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
          
          const match = res.data.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
          console.log("Emails found in mobile post:", match ? [...new Set(match)] : 'None');
          
          // Let's check for "introduce" in the mobile post HTML
          const introMatch = res.data.match(/"introduce":"([^"]+)"/);
          console.log("Intro JSON match:", introMatch ? introMatch[1] : 'None');
      } else {
          console.log("No posts found");
      }
  }
}
test();
