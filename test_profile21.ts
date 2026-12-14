import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const res = await axios.get('https://m.blog.naver.com/jennyjelly_', { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const $ = cheerio.load(res.data);
  $('meta').each((i, el) => {
      console.log($(el).attr('property') || $(el).attr('name'), '=>', $(el).attr('content'));
  });
}
test();
