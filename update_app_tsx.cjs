const fs = require('fs');
let code = fs.readFileSync('src/App.tsx', 'utf-8');

// 1. add useAiAnalysis state
const stateRegex = /const \[limit, setLimit\] = useState\(20\);/m;
const stateReplace = `const [limit, setLimit] = useState(20);
  const [useAiAnalysis, setUseAiAnalysis] = useState(true);`;
code = code.replace(stateRegex, stateReplace);

// 2. add useAiAnalysis to api call
const apiCallRegex = /const response = await axios\.post\('\/api\/pipeline', \{ keyword, device, searchTab, limit \}\);/m;
const apiCallReplace = `const response = await axios.post('/api/pipeline', { keyword, device, searchTab, limit, useAiAnalysis });`;
code = code.replace(apiCallRegex, apiCallReplace);

// 3. update export
const exportRegex = /'업데이트 날짜': r\.update_date,/m;
const exportReplace = `'업데이트 날짜': r.update_date,
      '태그': r.tags || '-',`;
code = code.replace(exportRegex, exportReplace);

// 4. Update the form UI
const formRegex = /<div className="flex gap-4">\s*<select/m;
const formReplace = `<div className="flex flex-col gap-4">
                  <div className="flex flex-wrap gap-4 items-center">
                    <label className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-700">크롤링 개수:</span>
                      <input
                        type="number"
                        min="1"
                        max="50"
                        value={limit}
                        onChange={(e) => setLimit(Number(e.target.value))}
                        className="w-20 px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-sm font-medium text-slate-700"
                      />
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useAiAnalysis}
                        onChange={(e) => setUseAiAnalysis(e.target.checked)}
                        className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                      />
                      <span className="text-sm font-medium text-slate-700">AI 심층 분석 사용 (시간 소요)</span>
                    </label>
                  </div>
                  <div className="flex gap-4">
                  <select`;
code = code.replace(formRegex, formReplace);

// 5. Update Table Headers
const tableHeaderRegex = /<th className="px-4 py-3 font-medium min-w-\[150px\]">퀄리티 요약<\/th>/m;
const tableHeaderReplace = `<th className="px-4 py-3 font-medium min-w-[150px]">퀄리티 요약</th>
                      <th className="px-4 py-3 font-medium min-w-[200px]">태그</th>`;
code = code.replace(tableHeaderRegex, tableHeaderReplace);

const colSpanRegex = /colSpan=\{12\}/g;
code = code.replace(colSpanRegex, "colSpan={13}");

// 6. Update Table Row
const tableRowRegex = /<td className="px-4 py-3 whitespace-normal min-w-\[150px\] text-xs text-slate-600">\{r\.quality_summary \|\| '-'}<\/td>/m;
const tableRowReplace = `<td className="px-4 py-3 whitespace-normal min-w-[150px] text-xs text-slate-600">{r.quality_summary || '-'}</td>
                          <td className="px-4 py-3 whitespace-normal min-w-[200px] text-xs text-slate-600 break-all">{r.tags || '-'}</td>`;
code = code.replace(tableRowRegex, tableRowReplace);

fs.writeFileSync('src/App.tsx', code);
