const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const targetStr = `        const blogInfoUrl = \`https://m.blog.naver.com/rego/BlogInfo.naver?blogId=\${blog.username}\`;
        const infoRes = await axios.get(blogInfoUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (typeof infoRes.data === 'string') {
            const jsonStr = infoRes.data.replace(/^\\)\\]\\}\\',/, '').trim();
            const info = JSON.parse(jsonStr);
            blog.profile_text = info.result?.introduceInfo?.introduce || '';
            blog.blog_name = info.result?.blogName || blog.blog_name;
            blog.author = info.result?.nickName || blog.author;
        }

        blog.contact = extractEmail(blog.profile_text, blog.username);`;

const newStr = `        const blogInfoUrl = \`https://m.blog.naver.com/rego/BlogInfo.naver?blogId=\${blog.username}\`;
        const infoRes = await axios.get(blogInfoUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }).catch(() => null);
        if (infoRes && typeof infoRes.data === 'string') {
            try {
                const jsonStr = infoRes.data.replace(/^\\)\\]\\}\\',/, '').trim();
                const info = JSON.parse(jsonStr);
                blog.profile_text = info.result?.introduceInfo?.introduce || '';
                blog.blog_name = info.result?.blogName || blog.blog_name;
                blog.author = info.result?.nickName || blog.author;
            } catch(e) {}
        }
        
        // Also fetch PC PostList to extract hidden emails or intro text
        let pcHtml = '';
        try {
            const pcUrl = \`https://blog.naver.com/PostList.naver?blogId=\${blog.username}\`;
            const pcRes = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
            pcHtml = pcRes.data || '';
        } catch(e) {}

        let contact = extractEmail(blog.profile_text, blog.username);
        if (contact === '정보 없음' || contact.includes(blog.username + '@naver.com')) {
            const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}/;
            const match = pcHtml.match(emailRegex);
            if (match && !match[0].includes('Profile_defaultIMG')) {
                contact = match[0];
            } else {
                const globalMatches = pcHtml.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}/g);
                if (globalMatches) {
                    for (const m of globalMatches) {
                        if (!m.includes('Profile_defaultIMG') && !m.includes('naver.com/') && !m.includes('.png') && !m.includes('.jpg')) {
                            contact = m;
                            break;
                        }
                    }
                }
            }
        }
        blog.contact = contact;`;

code = code.replace(targetStr, newStr);
fs.writeFileSync('server.ts', code);
