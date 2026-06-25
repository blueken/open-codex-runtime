const {
  FETCH_TIMEOUT_MS,
  TARGET
} = require("./config");

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    FETCH_TIMEOUT_MS
  );

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchWithRetry(url, options, maxRetry = 3) {
  let lastError;

  for (let attempt = 1; attempt <= maxRetry; attempt++) {
    try {
      return await fetchWithTimeout(url, options);
    } catch (error) {
      lastError = error;
      console.error(
        `FETCH FAILED attempt=${attempt}`,
        error.message
      );

      if (attempt < maxRetry) {
        await new Promise(resolve =>
          setTimeout(resolve, attempt * 2000)
        );
      }
    }
  }

  throw lastError;
}

async function requestQwen(payload) {
  return fetchWithRetry(
    `${TARGET}/v1/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    }
  );
}

module.exports = {
  fetchWithRetry,
  fetchWithTimeout,
  requestQwen
};
