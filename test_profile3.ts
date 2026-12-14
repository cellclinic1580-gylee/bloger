import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const username = 'skarudals3';
  const url = `https://blog.naver.com/PostList.naver?blogId=${username}`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
  
  const emails = res.data.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
  console.log("Emails found in PC text:", emails ? [...new Set(emails)] : 'None');
  
  const introMatch = res.data.match(/introduce.*?:.*?"([^"]+)"/i);
  console.log("PC Intro JSON match:", introMatch ? introMatch[1] : 'None');
}
test();
