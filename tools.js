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

function parseTextToolCalls(content = "") {
  if (typeof content !== "string") {
    return [];
  }

  let text = content.trim();
  const fencedMatch = text.match(
    /^```(?:json)?\s*([\s\S]*?)\s*```$/i
  );

  if (fencedMatch) {
    text = fencedMatch[1].trim();
  }

  if (!text.startsWith("{") || !text.endsWith("}")) {
    return [];
  }

  let parsed;

  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    typeof parsed.name !== "string" ||
    !parsed.name.trim() ||
    !parsed.arguments ||
    typeof parsed.arguments !== "object" ||
    Array.isArray(parsed.arguments)
  ) {
    return [];
  }

  return [{
    name: parsed.name.trim(),
    arguments: JSON.stringify(parsed.arguments)
  }];
}

function normalizeRequestTools(requestTools = []) {
  return requestTools
    .filter(tool =>
      tool.type === "function" &&
      typeof tool.name === "string" &&
      tool.name
    )
    .map(tool => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description || "",
        parameters: tool.parameters || {
          type: "object",
          properties: {}
        }
      }
    }));
}

function summarizeToolCapabilities(requestTools = []) {
  const nativeToolTypes = requestTools
    .filter(tool =>
      tool.type !== "function" &&
      tool.type !== "namespace"
    )
    .map(tool => tool.type)
    .filter(Boolean);
  const unavailableNamespaceTools = requestTools
    .filter(tool => tool.type === "namespace")
    .flatMap(namespace =>
      (namespace.tools || [])
        .filter(tool => tool.type === "function")
        .map(tool => ({
          namespace: namespace.name || "",
          name: tool.name
        }))
    );

  return {
    hasImageGeneration:
      nativeToolTypes.includes("image_generation"),
    nativeToolTypes: [...new Set(nativeToolTypes)],
    unavailableNamespaceTools
  };
}

function getToolCallLoopState(items = []) {
  const lastUserIndex = items.findLastIndex(
    item =>
      item.type === "message" &&
      item.role === "user"
  );
  const calls = items
    .slice(lastUserIndex + 1)
    .filter(item => item.type === "function_call");
  let identicalTailCount = 0;
  let lastFingerprint = null;

  for (
    let index = calls.length - 1;
    index >= 0;
    index--
  ) {
    const call = calls[index];
    const fingerprint = JSON.stringify({
      name: call.name || "",
      arguments: call.arguments || "{}"
    });

    if (lastFingerprint === null) {
      lastFingerprint = fingerprint;
      identicalTailCount = 1;
      continue;
    }

    if (fingerprint !== lastFingerprint) {
      break;
    }

    identicalTailCount++;
  }

  const lastCall = calls.at(-1) || null;

  return {
    callCount: calls.length,
    identicalTailCount:
      lastCall?.name === "write_stdin"
        ? 0
        : identicalTailCount,
    lastCall
  };
}

function toolOutputToUserText(output = "") {
  const clean = extractCommandOutput(output);
  return clean || output;
}

module.exports = {
  extractCommandOutput,
  extractSessionId,
  getToolCallLoopState,
  isFatalToolFailure,
  normalizeRequestTools,
  normalizeToolArguments,
  parseTextToolCalls,
  summarizeToolCapabilities,
  toolOutputToUserText
};
