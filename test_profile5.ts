import axios from 'axios';

async function test() {
  const url = `https://m.search.naver.com/search.naver?sm=mtb_sug.top&where=m&ssc=tab.m.all&query=여행+인플루언서+제니`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
  
  const emails = res.data.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
  console.log("Emails found:", emails ? [...new Set(emails)] : 'None');
  
  const blogIds = res.data.match(/blog\.naver\.com\/([a-zA-Z0-9_-]+)/g);
  console.log("Blog IDs:", blogIds ? [...new Set(blogIds)] : 'None');
}
test();
