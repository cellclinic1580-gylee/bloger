const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const errRegex = /for \(let i = 0; i < blogs\.length; i\+\+\) \{\n            blogs\[i\]\.category = '에러';\n        \}/m;

const errReplace = `for (let i = 0; i < blogs.length; i++) {
            blogs[i].category = '에러';
            blogs[i].grade = '-';
            blogs[i].local_suitability = '-';
            blogs[i].recruitment_prob = '-';
            blogs[i].quality_summary = '-';
            blogs[i].final_comment = '-';
        }`;

code = code.replace(errRegex, errReplace);

fs.writeFileSync('server.ts', code);
