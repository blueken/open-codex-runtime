const {
  FETCH_MAX_RETRIES,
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

function isTimeoutError(error) {
  return (
    error?.name === "AbortError" ||
    error?.cause?.name === "AbortError" ||
    error?.cause?.code === "UND_ERR_ABORTED"
  );
}

function formatFetchError(error) {
  return [
    error?.message,
    error?.cause?.code,
    error?.cause?.address &&
      `address=${error.cause.address}`,
    error?.cause?.port &&
      `port=${error.cause.port}`
  ].filter(Boolean).join(" ");
}

async function fetchWithRetry(
  url,
  options,
  maxRetry = FETCH_MAX_RETRIES
) {
  let lastError;

  for (let attempt = 1; attempt <= maxRetry; attempt++) {
    try {
      return await fetchWithTimeout(url, options);
    } catch (error) {
      lastError = error;
      console.error(
        `FETCH FAILED attempt=${attempt}`,
        formatFetchError(error)
      );

      if (isTimeoutError(error)) {
        break;
      }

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
  formatFetchError,
  isTimeoutError,
  requestQwen
};
