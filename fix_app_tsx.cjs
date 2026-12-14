const fs = require('fs');
let code = fs.readFileSync('src/App.tsx', 'utf-8');

const regex = /<div className="flex gap-4">\s*<select[\s\S]*?<\/select>\s*<\/div>/m;
// Let's first check what it looks like currently
// wait, the previous replace ALREADY modified the file.
// The current file has:
/*
<div className="flex flex-col gap-4">
                  <div className="flex flex-wrap gap-4 items-center">
                    <label className="flex items-center gap-2">
...
                  </div>
                  <div className="flex gap-4">
                  <select
                    value={device}
...
                  </select>
                  <select
...
                  </select>
                </div>
                
                <div className="flex gap-3">
*/

const fixRegex = /<\/select>\s*<\/div>\s*<div className="flex gap-3">/m;
const fixReplace = `</select>
                  </div>
                </div>
                
                <div className="flex gap-3">`;

code = code.replace(fixRegex, fixReplace);
fs.writeFileSync('src/App.tsx', code);
