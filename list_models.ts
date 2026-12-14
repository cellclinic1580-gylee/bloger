import { GoogleGenAI } from '@google/genai';
import * as dotenv from 'dotenv';
dotenv.config();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function run() {
    const models = await ai.models.list();
    for await (const m of models) {
        if (m.name.includes('flash')) console.log(m.name);
    }
}
run();
