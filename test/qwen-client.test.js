const assert = require("node:assert/strict");
const test = require("node:test");

const {
  formatFetchError,
  isTimeoutError
} = require("../qwen-client");

test("Qwen timeout errors are non-retryable and diagnostics include cause", () => {
  const timeout = new Error("This operation was aborted");
  timeout.name = "AbortError";

  assert.equal(isTimeoutError(timeout), true);
  assert.equal(
    isTimeoutError({
      cause: {
        code: "UND_ERR_ABORTED"
      }
    }),
    true
  );
  assert.match(
    formatFetchError({
      message: "fetch failed",
      cause: {
        code: "ECONNREFUSED",
        address: "10.10.20.13",
        port: 54466
      }
    }),
    /ECONNREFUSED address=10\.10\.20\.13 port=54466/
  );
});
