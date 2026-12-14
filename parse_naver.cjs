const fs = require('fs');
const html = fs.readFileSync('p1.html', 'utf-8');
const match = html.match(/naver\.search\.ext\.nmb\.salt\.__DICTIONARY__ = (\{.*?\});/);
if (match) {
    console.log("Found dictionary!");
} else {
    console.log("No dictionary found.");
}
