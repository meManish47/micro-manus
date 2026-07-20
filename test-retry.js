const { GoogleGenAI } = require('@google/genai');

async function testRetry() {
  const ai = new GoogleGenAI({apiKey: 'invalid-key'});
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
    })
    console.log("Success", response);
  } catch (err) {
    console.log("Error status:", err.status);
    console.log("Error code:", err.code);
    console.log("Error name:", err.name);
    console.log("Error message:", err.message);
  }
}

testRetry();
