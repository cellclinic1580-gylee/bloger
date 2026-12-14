const fs = require('fs');
let code = fs.readFileSync('src/App.tsx', 'utf-8');

// 1. Update Excel mapping
const exportRegex = /'카테고리': r\.category,\s*'지역 적합도': r\.local_suitability \|\| '-',\s*'섭외 성공 예측': r\.recruitment_prob \|\| '-',\s*'콘텐츠 퀄리티 요약': r\.quality_summary \|\| '-',/m;
const exportReplace = `'카테고리': r.category,
      '블로그 이웃수': r.followers || '0',
      '전체글 개수': r.total_posts || '0',`;
code = code.replace(exportRegex, exportReplace);

// 2. Update Excel ColWidths
const colWidthRegex = /\{ wch: 40 \}, \/\/ Local Suitability\s*\{ wch: 40 \}, \/\/ Recruitment Prob\s*\{ wch: 40 \}, \/\/ Quality Summary/m;
const colWidthReplace = `{ wch: 15 }, // Followers
      { wch: 15 }, // Total Posts`;
code = code.replace(colWidthRegex, colWidthReplace);

// 3. Update Table Headers
const theadRegex = /<th className="px-4 py-3 font-medium min-w-\[150px\]">지역 적합도<\/th>\s*<th className="px-4 py-3 font-medium min-w-\[150px\]">섭외 예측<\/th>\s*<th className="px-4 py-3 font-medium min-w-\[150px\]">퀄리티 요약<\/th>/m;
const theadReplace = `<th className="px-4 py-3 font-medium text-center w-24">이웃수</th>
                      <th className="px-4 py-3 font-medium text-center w-24">전체글</th>`;
code = code.replace(theadRegex, theadReplace);

// 4. Update colSpan (13 -> 12 because we removed 3 and added 2)
code = code.replace(/colSpan=\{13\}/g, 'colSpan={12}');

// 5. Update Table Row
const trowRegex = /<td className="px-4 py-3 whitespace-normal min-w-\[150px\] text-xs text-slate-600">\{r\.local_suitability \|\| '-'}<\/td>\s*<td className="px-4 py-3 whitespace-normal min-w-\[150px\] text-xs text-slate-600">\{r\.recruitment_prob \|\| '-'}<\/td>\s*<td className="px-4 py-3 whitespace-normal min-w-\[150px\] text-xs text-slate-600">\{r\.quality_summary \|\| '-'}<\/td>/m;
const trowReplace = `<td className="px-4 py-3 text-center text-sm font-medium text-slate-600">{r.followers || '0'}</td>
                          <td className="px-4 py-3 text-center text-sm font-medium text-slate-600">{r.total_posts || '0'}</td>`;
code = code.replace(trowRegex, trowReplace);

fs.writeFileSync('src/App.tsx', code);
