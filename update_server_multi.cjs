const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const regex1 = /const { keyword, device, searchTab } = req\.body;/;
const replace1 = `const { keyword, device, searchTab, limit = 20 } = req.body;
    const maxLimit = Math.min(Number(limit), 50);`;

const regex2 = /let searchUrl = '';[\s\S]*?const \$ = cheerio\.load\(response\.data\);\n    const blogs: any\[\] = \[\];\n    const seenUsernames = new Set\(\);[\s\S]*?\}\n    \}\);/m;

const replace2 = `    const blogs: any[] = [];
    const seenUsernames = new Set();
    let start = 1;
    let pageCount = 0;

    while (blogs.length < maxLimit && pageCount < 5) {
        let searchUrl = '';
        if (device === 'Mobile') {
            if (searchTab === 'VIEW') {
                searchUrl = \`https://m.search.naver.com/search.naver?where=m_view&sm=mtb_jum&query=\${encodeURIComponent(keyword)}&start=\${start}\`;
            } else {
                searchUrl = \`https://m.search.naver.com/search.naver?where=m&sm=mtb_jum&query=\${encodeURIComponent(keyword)}&start=\${start}\`;
            }
        } else {
            if (searchTab === 'VIEW') {
                searchUrl = \`https://search.naver.com/search.naver?where=view&sm=tab_jum&query=\${encodeURIComponent(keyword)}&start=\${start}\`;
            } else {
                searchUrl = \`https://search.naver.com/search.naver?where=nexearch&sm=tab_jum&query=\${encodeURIComponent(keyword)}&start=\${start}\`;
            }
        }

        const response = await axios.get(searchUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            }
        });

        const $ = cheerio.load(response.data);
        let addedInPage = 0;

        $('a').each((i, el) => {
            let href = $(el).attr('href');
            if (href && href.includes('blog.naver.com')) {
                href = href.split('?')[0];
                const parts = href.replace('https://blog.naver.com/', '').replace('http://blog.naver.com/', '').replace('https://m.blog.naver.com/', '').split('/').filter(p => p);
                if (parts.length === 2 && !isNaN(Number(parts[1]))) {
                    const username = parts[0];
                    const text = $(el).text().trim().replace(/새 창 열림$/, '').trim();
                    if (text && text.length > 5 && !seenUsernames.has(username) && blogs.length < maxLimit) {
                        seenUsernames.add(username);
                        let dateText = '정보 없음';
                        const parentText = $(el).parent().parent().parent().parent().text();
                        const match = parentText.match(/\\d{4}\\.\\s*\\d{1,2}\\.\\s*\\d{1,2}\\.|어제|\\d+분 전|\\d+시간 전|\\d+일 전|\\d+주 전|\\d+개월 전|\\d+년 전/);
                        if (match) {
                            dateText = match[0];
                        }

                        blogs.push({
                            logNo: parts[1] || '',
                            rank: blogs.length + 1,
                            username,
                            url: href,
                            title: text,
                            blog_name: \`\${username}의 블로그\`,
                            author: username,
                            profile_text: '',
                            recent_posts: [],
                            contact: '정보 없음',
                            category: '기타',
                            update_date: dateText
                        });
                        addedInPage++;
                    }
                }
            }
        });

        if (addedInPage === 0) break;
        start += 30;
        pageCount++;
        await new Promise(resolve => setTimeout(resolve, 500));
    }`;

code = code.replace(regex1, replace1);
code = code.replace(regex2, replace2);
code = code.replace("1. 연락처: 프로필에서 이메일을 추출하세요. 특히 '아이디@naver' 또는 '아이디@naver.com' 형태의 이메일이 숨어있을 수 있으니 반드시 찾아내 포함해주세요. 없으면 '정보 없음' 반환.", "1. 연락처: 프로필에서 이메일을 추출하세요. 보통 아이디 옆에 '(@naver)' 나 '@naver' 처럼 적혀있는 경우가 많습니다. '아이디@naver.com' 형태로 완성해서 반환해주세요. 없으면 '정보 없음' 반환.");

fs.writeFileSync('server.ts', code);
