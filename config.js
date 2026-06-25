const FETCH_TIMEOUT_MS = Number(
  process.env.FETCH_TIMEOUT_MS || 120000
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
  FETCH_TIMEOUT_MS,
  HOST,
  MODEL,
  PORT,
  TARGET
};
