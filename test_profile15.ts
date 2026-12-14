import axios from 'axios';

async function test() {
  const url = `https://blog.naver.com/jennyjelly_`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
  
  const frameMatch = res.data.match(/frame.*?src=["']([^"']+)["']/i);
  console.log("Frame src:", frameMatch ? frameMatch[1] : 'None');
  
  const iframeMatch = res.data.match(/iframe.*?src=["']([^"']+)["']/i);
  console.log("IFrame src:", iframeMatch ? iframeMatch[1] : 'None');
}
test();
