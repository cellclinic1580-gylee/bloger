const axios = require('axios');
async function run() {
    const searchUrl = `https://section.blog.naver.com/ajax/SearchList.naver?countPerPage=30&currentPage=1&keyword=${encodeURIComponent('산본에스테틱')}&orderBy=sim`;
    try {
        const response = await axios.get(searchUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': `https://section.blog.naver.com/Search/Post.naver?pageNo=1&rangeType=ALL&orderBy=sim&keyword=${encodeURIComponent('산본에스테틱')}`
            }
        });
        console.log(response.status);
    } catch(e) {
        console.log('Error:', e.response?.status || e.message);
    }
}
run();
