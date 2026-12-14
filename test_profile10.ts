import axios from 'axios';

async function test() {
  const url = `https://m.blog.naver.com/rego/BlogInfo.naver?blogId=skarudals3`;
  const res = await axios.get(url, { headers: { 
    'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)',
    'Referer': 'https://m.blog.naver.com/skarudals3',
    'Accept': 'application/json'
  } });
  console.log(res.data);
}
test();
