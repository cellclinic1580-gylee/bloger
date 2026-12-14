import axios from 'axios';

async function test() {
  try {
    const res = await axios.get('https://blog.naver.com/skarudals3', { headers: { 'User-Agent': 'Mozilla/5.0' } });
    console.log("Status:", res.status);
    console.log("Is valid:", res.data.includes('블로그가 존재하지 않습니다') ? 'No' : 'Yes');
  } catch (err) {
    console.log("Error:", err.response ? err.response.status : err.message);
  }
}
test();
