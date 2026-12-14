import axios from 'axios';

async function test() {
  const url = `https://m.blog.naver.com/rego/BlogInfo.naver?blogId=jennyjelly_`;
  const res = await axios.get(url, { headers: { 
    'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)',
    'Referer': 'https://m.blog.naver.com/jennyjelly_'
  } });
  console.log(res.data);
}
test();
