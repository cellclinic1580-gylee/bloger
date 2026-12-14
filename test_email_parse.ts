import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const username = 'eluuyg'; // From user's screenshot
  const url = `https://m.blog.naver.com/${username}`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
  const html = res.data;
  
  // Try to find email using regex
  const emails = html.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
  console.log("Emails found:", emails ? [...new Set(emails)] : 'None');
  
  // also check if email is in the parsed JSON in the HTML
  const emailMatch = html.match(/email\s*["']?\s*:\s*["']([^"']+)["']/i);
  console.log("Email match in JS:", emailMatch ? emailMatch[1] : 'None');
  
  const profileUrl = `https://blog.naver.com/ProfileMapper.naver?blogId=${username}`;
  const profileRes = await axios.get(profileUrl);
  console.log("Profile XML:", profileRes.data.substring(0, 500));
}
test();
