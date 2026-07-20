const { GoogleGenAI } = require('@google/genai');
const ai = new GoogleGenAI({apiKey: process.env.TAVILY_API_KEY || 'foo'});

async function run() {
  const tools = [{
    functionDeclarations: [{
      name: 'search',
      description: 'search web',
      parameters: { type: 'OBJECT', properties: { q: { type: 'STRING' } } }
    }]
  }];
  
  const response = {
    candidates: [
      {
        content: {
          role: 'model',
          parts: [
            { thought: 'thinking...' },
            { functionCall: { name: 'search', args: { q: 'weather in sf' } } }
          ]
        }
      }
    ]
  };
  
  console.log("Parts: ", JSON.stringify(response.candidates[0].content.parts));
}

run().catch(console.error);
