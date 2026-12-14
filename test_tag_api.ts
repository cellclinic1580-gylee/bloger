import axios from 'axios';

async function test(username: string, logNo: string) {
    try {
        const url = `https://blog.naver.com/BlogTagListInfo.naver?blogId=${username}&logNoList=${logNo}&logType=mylog`;
        const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        console.log(`[${username}] tags:`, res.data);
    } catch(e) {
        console.log("Error", e.message);
    }
}
test('jennyjelly_', '224360359657');
