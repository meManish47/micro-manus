const OpenAI = require('openai');
const client = new OpenAI({ 
  apiKey: process.env.DEBUG_API_KEY || 'dummy', 
  baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/'
});

// Intercept fetch to print exactly what URL is hit
const originalFetch = globalThis.fetch || require('node-fetch');
globalThis.fetch = async (url, options) => {
  console.log("---- INTERCEPTED FETCH ----");
  console.log("URL:", url);
  console.log("Headers:", options.headers);
  console.log("Body:", options.body);
  console.log("---------------------------");
  return originalFetch(url, options);
};

client.chat.completions.create({
  model: 'gemini-1.5-flash',
  messages: [{role: 'user', content: 'hi'}]
}).catch(e => console.log('ERROR:', e.status, e.message));
