import axios from 'axios';

async function test() {
  const url = `https://m.blog.naver.com/rego/BlogInfo.naver?blogId=skarudals3`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  console.log(res.data);
}
test();
