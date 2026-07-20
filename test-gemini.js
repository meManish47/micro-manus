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
  
  let messages = [
    { role: 'user', parts: [{ text: 'what is the current weather in san francisco?' }] }
  ];
  
  console.log("sending messages", JSON.stringify(messages));
  
  // mock response
  const call = { name: 'search', args: { q: 'weather in sf' } };
  messages.push({ role: 'model', parts: [{ functionCall: call }] });
  
  const result = { role: 'user', parts: [{ functionResponse: { name: 'search', response: { weather: 'sunny' } } }] };
  messages.push(result);
  
  console.log("messages after tool result", JSON.stringify(messages));
}

run().catch(console.error);
