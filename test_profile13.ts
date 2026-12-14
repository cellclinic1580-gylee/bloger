import axios from 'axios';
import * as cheerio from 'cheerio';

async function test() {
  const url = `https://blog.naver.com/jennyjelly_`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
  
  // This is a framed page, we need to get the frame source.
  const frameMatch = res.data.match(/<frame.*?src="([^"]+)"/i);
  if (frameMatch) {
      let frameUrl = frameMatch[1];
      if (frameUrl.startsWith('/')) frameUrl = 'https://blog.naver.com' + frameUrl;
      const frameRes = await axios.get(frameUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
      const emails = frameRes.data.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
      console.log("Emails found in frame:", emails ? [...new Set(emails)] : 'None');
      
      const $ = cheerio.load(frameRes.data);
      const text = $('body').text();
      const textEmails = text.match(/[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/g);
      console.log("Emails found in text:", textEmails ? [...new Set(textEmails)] : 'None');
      
      // Let's print out what is inside the profile area
      console.log("Profile text:", $('.wrap_profile').text().trim());
      console.log("Introduce area:", $('#intro').text().trim());
  } else {
      console.log("No frame found");
  }
}
test();
