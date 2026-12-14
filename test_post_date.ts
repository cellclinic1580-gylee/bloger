import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const url = 'https://m.blog.naver.com/moon1194/224335606666';
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
  
  const match1 = res.data.match(/\\"addDate\\":\\"([^\\"]+)\\"/);
  const match2 = res.data.match(/se_publishDate[^>]*>([^<]+)</);
  console.log("Match 1 (addDate):", match1 ? match1[1] : null);
  console.log("Match 2 (se_publishDate):", match2 ? match2[1] : null);
  
  const $ = cheerio.load(res.data);
  console.log("se_publishDate text:", $('.se_publishDate').text());
  console.log("blog_date class:", $('.blog_date').text());
  
  // Also check another format
  const dateStr = $('.se_publishDate').text() || $('.blog_date').text();
  console.log("Extracted Date string:", dateStr);
}
test();
