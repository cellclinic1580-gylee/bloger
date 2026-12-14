import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const url = `https://blog.naver.com/PostList.naver?blogId=jennyjelly_`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
  
  const emails = res.data.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
  console.log("Emails found:", emails ? [...new Set(emails)] : 'None');
  
  const $ = cheerio.load(res.data);
  const text = $('body').text();
  const textEmails = text.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
  console.log("Text Emails:", textEmails ? [...new Set(textEmails)] : 'None');
}
test();
