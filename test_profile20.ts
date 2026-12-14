import axios from 'axios';
import * as cheerio from 'cheerio';

async function test(username: string) {
  const url = `https://m.blog.naver.com/${username}`;
  try {
      const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
      const $ = cheerio.load(res.data);
      const desc = $('meta[property="og:description"]').attr('content');
      console.log(`[${username}] og:description:`, desc);
      
      const emailRegex = /[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/;
      const match = desc ? desc.match(emailRegex) : null;
      console.log(`[${username}] Extracted email:`, match ? match[0] : 'None');
  } catch (e) {
      console.log(`[${username}] Error`, e.message);
  }
}
test('jennyjelly_');
test('pleaserang');
test('bbobbobbo7go');
test('eluuyg');
