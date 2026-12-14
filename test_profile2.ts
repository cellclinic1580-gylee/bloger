import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const username = 'skarudals3';
  const url = `https://m.blog.naver.com/${username}`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
  
  const $ = cheerio.load(res.data);
  const text = $('body').text();
  const match = text.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
  console.log("Emails found in text:", match ? [...new Set(match)] : 'None');
  
  const introMatch = res.data.match(/"introduce":"([^"]+)"/);
  console.log("Intro JSON match:", introMatch ? introMatch[1] : 'None');
}
test();
