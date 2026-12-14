const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

code = code.replace(/model: 'gemini-3\.6-flash'/g, "model: 'gemini-2.5-flash'");

const tryBlock = `    try {
        const result = await ai.models.generateContent({`;

const newTryBlock = `    try {
        let result = null;
        let retries = 3;
        while (retries > 0) {
            try {
                result = await ai.models.generateContent({`;

const catchBlock = `        const parsed = JSON.parse(result.text || '{}');
        const catMap = {};
        if (parsed.categories) {
            parsed.categories.forEach(c => {
                catMap[c.id] = c.category;
            });
        }
        
        for (let i = 0; i < blogs.length; i++) {
            blogs[i].category = catMap[i] || '기타';
        }

    } catch (err) {
        console.error('AI Batch Processing Error', err);
        for (let i = 0; i < blogs.length; i++) {
            blogs[i].category = '에러';
        }
    }`;

const newCatchBlock = `                break; // success
            } catch (apiErr) {
                if (apiErr.status === 429 || apiErr.message.includes('429')) {
                    console.log('Rate limited, waiting 15 seconds...');
                    await new Promise(r => setTimeout(r, 15000));
                    retries--;
                    if (retries === 0) throw apiErr;
                } else {
                    throw apiErr;
                }
            }
        }
        
        const parsed = JSON.parse(result.text || '{}');
        const catMap = {};
        if (parsed.categories) {
            parsed.categories.forEach(c => {
                catMap[c.id] = c.category;
            });
        }
        
        for (let i = 0; i < blogs.length; i++) {
            blogs[i].category = catMap[i] || '기타';
        }

    } catch (err) {
        console.error('AI Batch Processing Error', err);
        for (let i = 0; i < blogs.length; i++) {
            blogs[i].category = '에러';
        }
    }`;

code = code.replace(tryBlock, newTryBlock);
code = code.replace(catchBlock, newCatchBlock);

fs.writeFileSync('server.ts', code);
