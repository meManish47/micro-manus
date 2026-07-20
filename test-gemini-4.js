const { GoogleGenAI } = require('@google/genai');
const ai = new GoogleGenAI({apiKey: process.env.TAVILY_API_KEY || 'foo'}); // actually we need a real key or just check types

async function run() {
  // Let's just look at the type definitions for GenerateContentResponse in node_modules
  const fs = require('fs');
  const dts = fs.readFileSync('node_modules/@google/genai/dist/index.d.ts', 'utf8');
  console.log("Types available.");
  
  // grep for thought_signature or candidate
}
run();
