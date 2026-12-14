import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const url = `https://blog.naver.com/prologue/PrologueList.naver?blogId=skarudals3`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
  
  const $ = cheerio.load(res.data);
  const text = $('body').text();
  const match = text.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
  console.log("Emails found:", match ? [...new Set(match)] : 'None');
  
  const emails2 = res.data.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
  console.log("Emails found in HTML:", emails2 ? [...new Set(emails2)] : 'None');
}
test();
