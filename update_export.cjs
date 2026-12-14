const fs = require('fs');
let code = fs.readFileSync('src/App.tsx', 'utf-8');

const exportRegex = /const dataToExport = results\.map\(r => \(\{[\s\S]*?\}\)\);[\s\S]*?worksheet\['!cols'\] = colWidths;/m;

const exportReplace = `const dataToExport = results.map(r => ({
      '상위노출 순위': r.rank,
      '종합 평가 등급': r.grade || '-',
      '카테고리': r.category,
      '지역 적합도': r.local_suitability || '-',
      '섭외 성공 예측': r.recruitment_prob || '-',
      '콘텐츠 퀄리티 요약': r.quality_summary || '-',
      '최종 코멘트': r.final_comment || '-',
      '블로그명': r.blog_name,
      '닉네임': r.author,
      '연락처(이메일)': r.contact,
      '제목': r.title,
      '업데이트 날짜': r.update_date,
      '블로그 URL': r.url,
      '검색 키워드': keyword
    }));

    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    
    // Auto-size columns
    const colWidths = [
      { wch: 10 }, // Rank
      { wch: 15 }, // Grade
      { wch: 15 }, // Category
      { wch: 40 }, // Local Suitability
      { wch: 40 }, // Recruitment Prob
      { wch: 40 }, // Quality Summary
      { wch: 50 }, // Final Comment
      { wch: 20 }, // Blog Name
      { wch: 15 }, // Nickname
      { wch: 25 }, // Contact
      { wch: 40 }, // Title
      { wch: 15 }, // Update Date
      { wch: 40 }, // URL
      { wch: 15 }, // Keyword
    ];
    worksheet['!cols'] = colWidths;`;

code = code.replace(exportRegex, exportReplace);
fs.writeFileSync('src/App.tsx', code);
