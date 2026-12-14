import axios from 'axios';
async function test() {
    const blog = { username: 'jennyjelly_' };
    let followers = '0';
    let totalPosts = '0';
    try {
        const mUrl = `https://m.blog.naver.com/${blog.username}`;
        const mRes = await axios.get(mUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6)' } });
        const followerMatch = mRes.data.match(/"subscriberCount"\s*:\s*(\d+)/);
        if (followerMatch) followers = parseInt(followerMatch[1]).toLocaleString();
    } catch(e) {}
    
    try {
        const pcListUrl = `https://blog.naver.com/PostList.naver?blogId=${blog.username}`;
        const pcRes = await axios.get(pcListUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        const postMatch = pcRes.data.match(/<span[^>]*id=\"category-name\"[^>]*>[^<]*<\/span>[^<]*<span[^>]*>([0-9,]+)<\/span>/) 
                        || pcRes.data.match(/전체보기[^0-9]*([0-9,]+)/) 
                        || pcRes.data.match(/전체글[^0-9]*([0-9,]+)/);
        if (postMatch) totalPosts = postMatch[1];
    } catch(e) {}
    console.log(followers, totalPosts);
}
test();
