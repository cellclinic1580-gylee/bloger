import axios from 'axios';

async function test() {
  const url = `https://blog.naver.com/skarudals3`;
  try {
      const res = await axios.get(url, { maxRedirects: 0, headers: { 'User-Agent': 'Mozilla/5.0' } });
      console.log("Status:", res.status);
  } catch (err) {
      console.log("Status:", err.response ? err.response.status : err.message);
      if (err.response && err.response.headers.location) {
          console.log("Redirects to:", err.response.headers.location);
      }
  }
}
test();
