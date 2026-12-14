import axios from 'axios';

async function test() {
  const username = 'eluuyg'; 
  const url = `https://m.blog.naver.com/rego/BlogInfo.naver?blogId=${username}`;
  const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  
  if (typeof res.data === 'string') {
      const jsonStr = res.data.replace(/^\)\]\}',/, '').trim();
      const info = JSON.parse(jsonStr);
      const profileText = info.result?.introduceInfo?.introduce || '';
      console.log("Profile text:", profileText);
      
      const emailRegex = /[\w.-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}/;
      const match = profileText.match(emailRegex);
      if (match) {
          console.log("Found email:", match[0]);
      } else {
          // Sometimes they just write `@naver.com` or `@naver` next to some words or by itself.
          // Let's use a smarter regex to extract email or assume username@naver.com if they just put `@naver`
          if (profileText.includes('@naver')) {
              // Try to find if there is an ID before @naver
              const partialMatch = profileText.match(/([a-zA-Z0-9_-]+)\s*@\s*naver/i);
              if (partialMatch) {
                  console.log("Found email:", partialMatch[1] + '@naver.com');
              } else {
                  console.log("Found email (assumed):", username + '@naver.com');
              }
          } else {
              console.log("No email found.");
          }
      }
  }
}
test();
