import axios from 'axios';

async function test() {
  const username = 'skarudals3';
  const url = `https://m.blog.naver.com/${username}`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
  
  const html = res.data;
  
  const introMatch = html.match(/introduce['"]?\s*:\s*['"](.*?)['"]/);
  console.log("Intro 1:", introMatch ? introMatch[1] : 'None');
  
  const emailRegex = /skarudals3@naver\.com/i;
  console.log("Direct search:", emailRegex.test(html));
}
test();
