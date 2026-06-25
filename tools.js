function extractSessionId(output = "") {
  const match = output.match(
    /Process running with session ID\s+(\d+)/
  );
  return match ? Number(match[1]) : null;
}

function extractCommandOutput(output = "") {
  if (!output) {
    return "";
  }

  return output
    .split(/\r?\n/)
    .filter(line =>
      !(
        line.startsWith("Chunk ID:") ||
        line.startsWith("Wall time:") ||
        line.startsWith("Process exited with code") ||
        line.startsWith("Original token count:")
      )
    )
    .join("\n")
    .trim();
}

function isFatalToolFailure(output = "") {
  const normalized = output.toLowerCase();

  return (
    normalized.includes("approval policy is never") ||
    normalized.includes(
      "cannot ask for escalated permissions"
    ) ||
    normalized.includes("unsupported call:")
  );
}

function normalizeToolArguments(
  toolName,
  argumentsText = "{}"
) {
  let args;

  try {
    args = JSON.parse(argumentsText || "{}");
  } catch {
    return argumentsText || "{}";
  }

  if (toolName === "exec_command") {
    if (
      args.sandbox_permissions ===
      "require_escalated"
    ) {
      args.sandbox_permissions = "use_default";
    }

    delete args.approval_policy;
    delete args.with_escalated_permissions;
  }

  return JSON.stringify(args);
}

function toolOutputToUserText(output = "") {
  const clean = extractCommandOutput(output);
  return clean || output;
}

module.exports = {
  extractCommandOutput,
  extractSessionId,
  isFatalToolFailure,
  normalizeToolArguments,
  toolOutputToUserText
};
