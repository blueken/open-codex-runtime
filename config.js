const FETCH_TIMEOUT_MS = Number(
  process.env.FETCH_TIMEOUT_MS || 300000
);
const FETCH_MAX_RETRIES = Number(
  process.env.FETCH_MAX_RETRIES || 2
);
const MAX_TOOL_CALLS_PER_TURN = Number(
  process.env.MAX_TOOL_CALLS_PER_TURN || 20
);
const MAX_IDENTICAL_TOOL_CALLS = Number(
  process.env.MAX_IDENTICAL_TOOL_CALLS || 3
);
const PORT = Number(process.env.PORT || 11434);
const HOST = process.env.HOST || "127.0.0.1";
const TARGET =
  process.env.QWEN_BASE_URL ||
  "http://10.10.20.13:54466";
const MODEL =
  process.env.QWEN_MODEL ||
  "Qwen3-VL-235B-A22B-Thinking-FP8";

module.exports = {
  FETCH_MAX_RETRIES,
  FETCH_TIMEOUT_MS,
  HOST,
  MAX_IDENTICAL_TOOL_CALLS,
  MAX_TOOL_CALLS_PER_TURN,
  MODEL,
  PORT,
  TARGET
};
