import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const url = `https://m.blog.naver.com/jennyjelly_`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
  
  const html = res.data;
  console.log("Includes email?", html.includes('skarudals3@naver.com'));
  
  const $ = cheerio.load(html);
  const text = $('body').text();
  console.log("In body text?", text.includes('skarudals3@naver.com'));
  
  // Try to find the exact string
  const index = html.indexOf('협업 문의는 메일 주세요');
  console.log("Index of string:", index);
  if (index !== -1) {
      console.log("Snippet:", html.substring(index - 50, index + 100));
  }
}
test();
