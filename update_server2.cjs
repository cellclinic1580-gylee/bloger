const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const regex = /\/\/ Fetch Tags/m;
const replace = `
        blog.followers = '0';
        try {
            const mUrl = \`https://m.blog.naver.com/\${blog.username}\`;
            const mRes = await axios.get(mUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6)' } });
            const followerMatch = mRes.data.match(/"subscriberCount"\\s*:\\s*(\\d+)/);
            if (followerMatch) blog.followers = parseInt(followerMatch[1]).toLocaleString();
        } catch(e) {}
        
        blog.total_posts = '0';
        try {
            const pcListUrl = \`https://blog.naver.com/PostList.naver?blogId=\${blog.username}\`;
            const pcRes = await axios.get(pcListUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
            const postMatch = pcRes.data.match(/<span[^>]*id="category-name"[^>]*>[^<]*<\\/span>[^<]*<span[^>]*>([0-9,]+)<\\/span>/) 
                            || pcRes.data.match(/전체보기[^0-9]*([0-9,]+)/) 
                            || pcRes.data.match(/전체글[^0-9]*([0-9,]+)/);
            if (postMatch) blog.total_posts = postMatch[1];
        } catch(e) {}

        // Fetch Tags`;
code = code.replace(regex, replace);

fs.writeFileSync('server.ts', code);
