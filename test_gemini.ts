import { GoogleGenAI, Type } from '@google/genai';
import * as dotenv from 'dotenv';
dotenv.config();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function run() {
    const prompt = `당신은 '오프라인 로컬 마케팅 전문가'입니다. 아래 블로그들의 카테고리 정보와 최근 작성글 목록을 바탕으로 '우리 오프라인 매장에 방문하여 양질의 리뷰를 남겨줄 최적의 홍보대사'를 선별하기 위해 분석해주세요.
(입력 데이터에는 한계가 있지만, 제공된 블로그명, 원래 카테고리(rawCategory), 최근 포스팅 제목들을 통해 최대한 유추하여 평가해주세요.)

[{"id":0,"rawCategory":"일상","posts":["산본 피부관리 정착한 에스테틱 치유에스테틱 후기"]}]

각 블로그(id)별로 
- category: '뷰티', 'IT/테크', '맛집', '육아', '일상', '기타' 중 하나로 분류
- grade: 'S', 'A', 'B', 'C' 중 하나로 평가 (S: 즉시 섭외 요망, C: 섭외 보류)
- local_suitability: 지역 적합도 설명 (예: 주요 활동 지역이 '강남구'로 매장 방문 가능성 매우 높음, 혹은 파악 불가)
- recruitment_prob: 섭외 성공 예측 설명 (예: 최근 글 중 다수가 리뷰/체험단 관련 글로 섭외 수락 확률 높음)
- quality_summary: 콘텐츠 퀄리티 요약 (예: 맛집 리뷰 전문으로 퀄리티 높을 것으로 예상)
- final_comment: 최종 코멘트 (한 줄)
위 항목들을 포함하여 응답하세요.

반드시 JSON 형식으로 응답하세요.`;

    try {
        const result = await ai.models.generateContent({
            model: 'gemini-3.5-flash',
            contents: prompt,
            config: {
                responseMimeType: 'application/json',
                responseSchema: {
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
                }
            }
        });
        console.log("Result:", result.text);
    } catch(e) {
        console.error("Error:", e);
    }
}
run();
