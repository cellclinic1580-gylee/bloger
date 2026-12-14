const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const regex = /\/\/ Scrape Mobile Blog for Profile & Recent Posts[\s\S]*?console\.log\('\[Phase 2\] Sending to AI for processing in batch\.\.\.'\);/m;

const replace = `// Scrape Mobile Blog for Profile & Recent Posts
    for (let i = 0; i < blogs.length; i++) {
      const blog = blogs[i];
      try {
        let mobileHtml = '';
        try {
            const mainUrl = \`https://m.blog.naver.com/\${blog.username}\`;
            const mainRes = await axios.get(mainUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' } });
            mobileHtml = mainRes.data || '';
            const $m = cheerio.load(mobileHtml);
            const ogDesc = $m('meta[property="og:description"]').attr('content') || '';
            blog.profile_text = ogDesc;
            
            const ogTitle = $m('meta[property="og:title"]').attr('content') || '';
            if (ogTitle) {
                blog.blog_name = ogTitle.replace(' : 네이버 블로그', '').trim();
            }
        } catch(e) {
            console.error(\`Failed to fetch main mobile page for \${blog.username}\`);
        }

        const blogInfoUrl = \`https://m.blog.naver.com/rego/BlogInfo.naver?blogId=\${blog.username}\`;
        const infoRes = await axios.get(blogInfoUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } }).catch(() => null);
        if (infoRes && typeof infoRes.data === 'string') {
            try {
                const jsonStr = infoRes.data.replace(/^\\)\\]\\}\\',/, '').trim();
                const info = JSON.parse(jsonStr);
                blog.blog_name = info.result?.blogName || blog.blog_name;
                blog.author = info.result?.nickName || blog.author;
            } catch(e) {}
        }
        
        let contact = extractEmail(blog.profile_text, blog.username);
        
        // Try fallback to PC HTML if still no contact
        if (contact === '정보 없음' || contact.includes(blog.username + '@naver.com')) {
            try {
                const pcUrl = \`https://blog.naver.com/PostList.naver?blogId=\${blog.username}\`;
                const pcRes = await axios.get(pcUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
                const pcHtml = pcRes.data || '';
                const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}/g;
                const globalMatches = pcHtml.match(emailRegex);
                if (globalMatches) {
                    for (const m of globalMatches) {
                        if (!m.includes('Profile_defaultIMG') && !m.includes('naver.com/') && !m.includes('.png') && !m.includes('.jpg')) {
                            contact = m;
                            break;
                        }
                    }
                }
            } catch(e) {}
        }
        
        blog.contact = contact;

        const listUrl = \`https://blog.naver.com/PostTitleListAsync.naver?blogId=\${blog.username}&countPerPage=5\`;
        const postRes = await axios.get(listUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }});
        if (typeof postRes.data === 'string') {
            const parsed = JSON.parse(postRes.data.replace(/\\'/g, "'"));
            if (parsed && parsed.postList) {
                blog.recent_posts = parsed.postList.map((p: any) => p.title).slice(0, 5);
            }
        }
        
        if (blog.update_date === '정보 없음' && blog.logNo) {
            try {
                const postUrl = \`https://m.blog.naver.com/\${blog.username}/\${blog.logNo}\`;
                const postPageRes = await axios.get(postUrl, {
                    headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)' }
                });
                
                const $post = cheerio.load(postPageRes.data);
                const blogDate = $post('.se_publishDate').text().trim() || $post('.blog_date').text().trim();
                
                if (blogDate) {
                    blog.update_date = blogDate;
                } else {
                    const match = postPageRes.data.match(/\\"addDate\\":\\"([^\\"]+)\\"/);
                    if (match && match[1]) {
                        blog.update_date = match[1];
                    }
                }
            } catch(e) {}
        }

        if (blog.recent_posts.length === 0 && blog.title) {
            blog.recent_posts.push(blog.title);
        }

      } catch (err) {
        console.error(\`Error scraping blog details for \${blog.url}\`, err.message);
        if (blog.title) blog.recent_posts.push(blog.title);
      }
    }

    console.log('[Phase 2] Sending to AI for processing in batch...');`;

code = code.replace(regex, replace);

fs.writeFileSync('server.ts', code);
