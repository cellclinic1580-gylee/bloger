import axios from 'axios';

async function test() {
  const url = `https://blog.naver.com/jennyjelly_`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
  
  console.log(res.data.substring(0, 1000));
}
test();
