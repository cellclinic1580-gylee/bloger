import axios from 'axios';

async function test() {
  try {
    const url = `https://m.blog.naver.com/api/blogs/jennyjelly_`;
    const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    console.log(res.data);
  } catch (err) {
    console.log("Error api/blogs:", err.response ? err.response.status : err.message);
  }
}
test();
