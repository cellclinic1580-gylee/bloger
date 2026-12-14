const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const promptRegex = /const prompt = \`당신은 데이터 분석가입니다[\s\S]*?반드시 아래 JSON 배열을 포함한 객체 형식으로 응답하세요\.\`;/m;

const promptReplace = `const prompt = \`당신은 '오프라인 로컬 마케팅 전문가'입니다. 아래 블로그들의 카테고리 정보와 최근 작성글 목록을 바탕으로 '우리 오프라인 매장에 방문하여 양질의 리뷰를 남겨줄 최적의 홍보대사'를 선별하기 위해 분석해주세요.
(입력 데이터에는 한계가 있지만, 제공된 블로그명, 원래 카테고리(rawCategory), 최근 포스팅 제목들을 통해 최대한 유추하여 평가해주세요.)

\${JSON.stringify(batchData)}

분석 기준 (유추):
1. 로컬 타겟팅 (지역 활동 반경): 포스팅 제목에 지역명, 동 이름, 역 이름 등이 있는지 분석.
2. 체험단 수락 확률: 리뷰/체험단 느낌이 나는 글 제목(예: '솔직후기', '추천', '방문기', '협찬')의 비율.
3. 콘텐츠 시각적 퀄리티: 글 제목의 전문성이나 카테고리를 통해 유추 (예: 전문 뷰티/맛집 블로거는 사진 퀄리티가 높을 것으로 기대).
4. 진성 소통 지수: 일반적인 일상 글의 비중이나 닉네임/블로그명을 통해 어뷰징(기계적인 블로그) 여부 유추.

각 블로그(id)별로 
- category: '뷰티', 'IT/테크', '맛집', '육아', '일상', '기타' 중 하나로 분류
- grade: 'S', 'A', 'B', 'C' 중 하나로 평가 (S: 즉시 섭외 요망, C: 섭외 보류)
- local_suitability: 지역 적합도 설명 (예: 주요 활동 지역이 '강남구'로 매장 방문 가능성 매우 높음, 혹은 파악 불가)
- recruitment_prob: 섭외 성공 예측 설명 (예: 최근 글 중 다수가 리뷰/체험단 관련 글로 섭외 수락 확률 높음)
- quality_summary: 콘텐츠 퀄리티 요약 (예: 맛집 리뷰 전문으로 퀄리티 높을 것으로 예상)
- final_comment: 최종 코멘트 (한 줄)
위 항목들을 포함하여 응답하세요.

반드시 JSON 형식으로 응답하세요.\`;`;

code = code.replace(promptRegex, promptReplace);

const schemaRegex = /responseSchema: \{[\s\S]*?required: \["categories"\]\n                \}/m;

const schemaReplace = `responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                        categories: {
                            type: Type.ARRAY,
                            items: {
                                type: Type.OBJECT,
                                properties: {
                                    id: { type: Type.INTEGER },
                                    category: { type: Type.STRING, enum: ['뷰티', 'IT/테크', '맛집', '육아', '일상', '기타'] },
                                    grade: { type: Type.STRING, enum: ['S', 'A', 'B', 'C'] },
                                    local_suitability: { type: Type.STRING },
                                    recruitment_prob: { type: Type.STRING },
                                    quality_summary: { type: Type.STRING },
                                    final_comment: { type: Type.STRING }
                                },
                                required: ["id", "category", "grade", "local_suitability", "recruitment_prob", "quality_summary", "final_comment"]
                            }
                        }
                    },
                    required: ["categories"]
                }`;

code = code.replace(schemaRegex, schemaReplace);

const mapRegex = /const catMap = \{\};\n        if \(parsed\.categories\) \{\n            parsed\.categories\.forEach\(c => \{\n                catMap\[c\.id\] = c\.category;\n            \}\);\n        \}\n        \n        for \(let i = 0; i < blogs\.length; i\+\+\) \{\n            blogs\[i\]\.category = catMap\[i\] \|\| '기타';\n        \}/m;

const mapReplace = `const dataMap = {};
        if (parsed.categories) {
            parsed.categories.forEach(c => {
                dataMap[c.id] = c;
            });
        }
        
        for (let i = 0; i < blogs.length; i++) {
            const data = dataMap[i];
            if (data) {
                blogs[i].category = data.category || '기타';
                blogs[i].grade = data.grade || '-';
                blogs[i].local_suitability = data.local_suitability || '-';
                blogs[i].recruitment_prob = data.recruitment_prob || '-';
                blogs[i].quality_summary = data.quality_summary || '-';
                blogs[i].final_comment = data.final_comment || '-';
            } else {
                blogs[i].category = '기타';
                blogs[i].grade = '-';
                blogs[i].local_suitability = '-';
                blogs[i].recruitment_prob = '-';
                blogs[i].quality_summary = '-';
                blogs[i].final_comment = '-';
            }
        }`;

code = code.replace(mapRegex, mapReplace);

fs.writeFileSync('server.ts', code);
