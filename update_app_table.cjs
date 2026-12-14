const fs = require('fs');
let code = fs.readFileSync('src/App.tsx', 'utf-8');

const tableHeaderRegex = /<th className="px-4 py-3 font-medium text-center w-16">순위<\/th>[\s\S]*?<th className="px-4 py-3 font-medium w-16 text-center">링크<\/th>/m;
const newTableHeader = `<th className="px-4 py-3 font-medium text-center w-16">순위</th>
                      <th className="px-4 py-3 font-medium text-center w-16">등급</th>
                      <th className="px-4 py-3 font-medium w-24">카테고리</th>
                      <th className="px-4 py-3 font-medium min-w-[150px]">지역 적합도</th>
                      <th className="px-4 py-3 font-medium min-w-[150px]">섭외 예측</th>
                      <th className="px-4 py-3 font-medium min-w-[150px]">퀄리티 요약</th>
                      <th className="px-4 py-3 font-medium min-w-[200px]">제목</th>
                      <th className="px-4 py-3 font-medium w-24">업데이트일</th>
                      <th className="px-4 py-3 font-medium">블로그 / 닉네임</th>
                      <th className="px-4 py-3 font-medium">이메일</th>
                      <th className="px-4 py-3 font-medium min-w-[150px]">코멘트</th>
                      <th className="px-4 py-3 font-medium w-16 text-center">링크</th>`;

code = code.replace(tableHeaderRegex, newTableHeader);

const tableRowRegex = /<td className="px-4 py-3 text-center text-slate-500 font-medium">#\{r\.rank\}<\/td>[\s\S]*?<td className="px-4 py-3 text-center">/m;
const newTableRowStart = `<td className="px-4 py-3 text-center text-slate-500 font-medium">#{r.rank}</td>
                          <td className="px-4 py-3 text-center font-bold text-slate-700">{r.grade || '-'}</td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200/50">
                              {r.category}
                            </span>
                          </td>
                          <td className="px-4 py-3 whitespace-normal min-w-[150px] text-xs text-slate-600">{r.local_suitability || '-'}</td>
                          <td className="px-4 py-3 whitespace-normal min-w-[150px] text-xs text-slate-600">{r.recruitment_prob || '-'}</td>
                          <td className="px-4 py-3 whitespace-normal min-w-[150px] text-xs text-slate-600">{r.quality_summary || '-'}</td>
                          <td className="px-4 py-3">
                            <div className="w-[200px] truncate font-medium text-slate-800" title={r.title}>
                              {r.title}
                            </div>
                            <div className="w-[200px] truncate text-xs text-slate-500 mt-0.5" title={r.profile_text || '소개 없음'}>
                              {r.profile_text || '소개 없음'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-slate-500 text-sm">{r.update_date}</td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <span className="font-medium text-slate-700">{r.blog_name}</span>
                              <span className="text-xs text-slate-400">{r.author}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {r.contact !== '정보 없음' && r.contact ? (
                              <a href={\`mailto:\${r.contact}\`} className="flex items-center gap-1.5 text-blue-600 hover:text-blue-800 transition-colors">
                                <Mail className="w-3.5 h-3.5" />
                                <span className="font-medium">{r.contact}</span>
                              </a>
                            ) : (
                              <span className="text-slate-400 italic text-sm">정보 없음</span>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-normal min-w-[150px] text-xs text-slate-600 italic">{r.final_comment || '-'}</td>
                          <td className="px-4 py-3 text-center">`;

code = code.replace(tableRowRegex, newTableRowStart);

// Also fix colSpan in empty state
code = code.replace(/colSpan=\{7\}/g, "colSpan={12}");

fs.writeFileSync('src/App.tsx', code);
