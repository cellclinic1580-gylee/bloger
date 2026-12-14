const fs = require('fs');
const html = fs.readFileSync('sn.html', 'utf-8');
const match = html.match(/window\.__INITIAL_STATE__=(.*?);<\/script>/);
if (match) {
    console.log("Found __INITIAL_STATE__ length:", match[1].length);
} else {
    console.log("No __INITIAL_STATE__ found.");
}
