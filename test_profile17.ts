import axios from 'axios';

async function test() {
  const url = `https://blog.naver.com/PostList.naver?blogId=jennyjelly_`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
  
  const match = res.data.match(/.{0,50}skarudals3@naver\.com.{0,50}/);
  console.log("Context:", match ? match[0] : 'None');
}
test();
