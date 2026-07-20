async function withRetry(fn) {
  const maxAttempts = 3
  for (let attempt = 0; attempt <= maxAttempts; attempt++) {
    try {
      return await fn()
    } catch (err) {
      const status = err?.status || err?.response?.status || err?.code
      const isTransient = status === 429 || status === 503 || status === 500 || status === 502 || status === 504 || err?.name === 'TimeoutError' || err?.message?.toLowerCase().includes('timeout')
      
      if (isTransient) {
        if (attempt === maxAttempts) {
          throw new Error('Model provider temporarily unavailable, please try again in a moment')
        }
        const waitMs = Math.min(Math.pow(2, attempt) * 1000, 10000)
        console.log(`[agent] Transient error (status: ${status || 'timeout'}). Retrying in ${waitMs}ms (attempt ${attempt + 1}/${maxAttempts})...`)
        await new Promise(r => setTimeout(r, waitMs))
      } else {
        throw err
      }
    }
  }
}

async function run() {
  let calls = 0;
  await withRetry(async () => {
    calls++;
    const e = new Error("503 error");
    e.status = 503;
    throw e;
  });
}
run().catch(console.error);
