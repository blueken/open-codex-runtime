const {
  extractCommandOutput
} = require("./tools");

function buildRecoveryMessage(
  failureType,
  output = "",
  command = ""
) {
  if (failureType === "PYTHON_C_QUOTING_FAILURE") {
    return [
      "TOOL_EXECUTION_FAILED_RECOVERABLE",
      "",
      "The previous command failed because a long `python -c` command was used with complex quoting, Unicode text, or JSON content.",
      "",
      "Do NOT retry another `python -c` command.",
      "Do NOT keep changing quote escaping.",
      "",
      "Recover by changing strategy:",
      "1. Write the JSON or Python code into a temporary file first.",
      "2. Then run the file with python.",
      "",
      "Recommended PowerShell pattern:",
      "@'",
      "{",
      "  \"outline\": []",
      "}",
      "'@ | Set-Content -Encoding UTF8 outline.json",
      "",
      "Then continue the task using outline.json.",
      "",
      "Original error summary:",
      extractCommandOutput(output).slice(0, 1000)
    ].join("\n");
  }

  return extractCommandOutput(output);
}

function classifyToolFailure(
  output = "",
  command = ""
) {
  const normalizedOutput = output.toLowerCase();
  const normalizedCommand = command.toLowerCase();

  if (
    normalizedCommand.includes("python -c") &&
    (
      normalizedOutput.includes("syntaxerror") ||
      normalizedOutput.includes(
        "unterminated string literal"
      ) ||
      normalizedOutput.includes("invalid syntax") ||
      normalizedOutput.includes("was never closed")
    )
  ) {
    return "PYTHON_C_QUOTING_FAILURE";
  }

  if (
    normalizedOutput.includes("cannot access") &&
    normalizedOutput.includes("before initialization")
  ) {
    return "JS_REFERENCE_ERROR";
  }

  if (
    normalizedOutput.includes("module not found") ||
    normalizedOutput.includes("no module named")
  ) {
    return "PYTHON_MISSING_DEPENDENCY";
  }

  return null;
}

module.exports = {
  buildRecoveryMessage,
  classifyToolFailure
};
