const fs = require("fs");
const express = require("express");
const { createProxyMiddleware } = require("http-proxy-middleware");

const FETCH_TIMEOUT_MS = 120000;

const app = express();
app.use((req, res, next) => {
  console.log(new Date().toISOString(), req.method, req.url);
  next();
});

const TARGET = "http://10.10.20.13:54466";
const MODEL = "Qwen3-VL-235B-A22B-Thinking-FP8";

// 伪装 Ollama 模型列表
app.get("/api/tags", (req, res) => {
  res.json({
    models: [
      {
        name: MODEL,
        model: MODEL,
        modified_at: "2026-06-21T00:00:00+08:00",
        size: 1,
        digest: "local-qwen235b",
        details: {
          format: "gguf",
          family: "qwen",
          parameter_size: "235B",
          quantization_level: "FP8"
        },
        capabilities: ["completion", "tools", "thinking", "vision"]
      }
    ]
  });
});

app.get("/api/version", (req, res) => {
  res.json({ version: "0.30.9" });
});

app.post("/api/show", express.json(), (req, res) => {
  res.json({
    modelfile: "",
    parameters: "",
    template: "",
    details: {
      family: "qwen",
      parameter_size: "235B",
      quantization_level: "FP8"
    },
    capabilities: ["completion", "tools", "thinking", "vision"]
  });
});

app.head("/", (req, res) => {
  res.status(200).end();
});

app.get("/", (req, res) => {
  res.status(200).send("Ollama is running");
});

app.post("/api/pull", express.json(), (req, res) => {
  res.json({
    status: "success"
  });
});


async function fetchWithTimeout(url, options) {

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    FETCH_TIMEOUT_MS
  );

  try {

    return await fetch(
      url,
      {
        ...options,
        signal: controller.signal
      }
    );

  } finally {

    clearTimeout(timeout);

  }
}

async function fetchWithRetry(
  url,
  options,
  maxRetry = 3
) {

  let lastError;

  for (
    let attempt = 1;
    attempt <= maxRetry;
    attempt++
  ) {

    try {

      return await fetchWithTimeout(
        url,
        options
      );

    } catch (e) {

      lastError = e;

      console.error(
        `FETCH FAILED attempt=${attempt}`,
        e.message
      );

      if (attempt < maxRetry) {

        await new Promise(
          r => setTimeout(
            r,
            attempt * 2000
          )
        );

      }

    }
  }

  throw lastError;
}

function sendSse(res, type, data) {
  res.write(`event: ${type}\n`);
  res.write(`data: ${JSON.stringify({ type, ...data })}\n\n`);
}

function sendFinalTextSse(res, { responseId, messageId, createdAt, model, text }) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });

  sendSse(res, "response.created", {
    sequence_number: 0,
    response: {
      id: responseId,
      object: "response",
      created_at: createdAt,
      status: "in_progress",
      model,
      output: []
    }
  });

  sendSse(res, "response.output_item.added", {
    sequence_number: 1,
    output_index: 0,
    item: {
      id: messageId,
      type: "message",
      status: "in_progress",
      role: "assistant",
      content: []
    }
  });

  sendSse(res, "response.content_part.added", {
    sequence_number: 2,
    output_index: 0,
    content_index: 0,
    item_id: messageId,
    part: { type: "output_text", text: "", annotations: [] }
  });

  sendSse(res, "response.output_text.delta", {
    sequence_number: 3,
    output_index: 0,
    content_index: 0,
    item_id: messageId,
    delta: text
  });

  sendSse(res, "response.output_text.done", {
    sequence_number: 4,
    output_index: 0,
    content_index: 0,
    item_id: messageId,
    text
  });

  sendSse(res, "response.completed", {
    sequence_number: 5,
    response: {
      id: responseId,
      object: "response",
      created_at: createdAt,
      status: "completed",
      model,
      output: [{
        id: messageId,
        type: "message",
        status: "completed",
        role: "assistant",
        content: [{ type: "output_text", text, annotations: [] }]
      }]
    }
  });

  res.write("data: [DONE]\n\n");
  res.end();
}

function extractSessionId(output = "") {
  const m = output.match(/Process running with session ID\s+(\d+)/);
  return m ? Number(m[1]) : null;
}

function sendFunctionCallSse(res, { responseId, callId, createdAt, model, name, args }) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });

  const argumentsText = JSON.stringify(args);

  sendSse(res, "response.created", {
    sequence_number: 0,
    response: {
      id: responseId,
      object: "response",
      created_at: createdAt,
      status: "in_progress",
      model,
      output: []
    }
  });

  sendSse(res, "response.output_item.added", {
    sequence_number: 1,
    output_index: 0,
    item: {
      id: callId,
      type: "function_call",
      status: "in_progress",
      call_id: callId,
      name,
      arguments: ""
    }
  });

  sendSse(res, "response.function_call_arguments.delta", {
    sequence_number: 2,
    output_index: 0,
    item_id: callId,
    delta: argumentsText
  });

  sendSse(res, "response.function_call_arguments.done", {
    sequence_number: 3,
    output_index: 0,
    item_id: callId,
    arguments: argumentsText
  });

  sendSse(res, "response.output_item.done", {
    sequence_number: 4,
    output_index: 0,
    item: {
      id: callId,
      type: "function_call",
      status: "completed",
      call_id: callId,
      name,
      arguments: argumentsText
    }
  });

  sendSse(res, "response.completed", {
    sequence_number: 5,
    response: {
      id: responseId,
      object: "response",
      created_at: createdAt,
      status: "completed",
      model,
      output: [{
        id: callId,
        type: "function_call",
        status: "completed",
        call_id: callId,
        name,
        arguments: argumentsText
      }]
    }
  });

  res.write("data: [DONE]\n\n");
  res.end();
}

function extractText(msg) {

  if (!Array.isArray(msg.content))
    return "";

  const texts = [];

  for (const part of msg.content) {

    switch (part.type) {

      case "input_text":
        texts.push(part.text || "");
        break;

      case "output_text":
        texts.push(part.text || "");
        break;

      case "text":
        texts.push(part.text || "");
        break;

      default:
        break;
    }
  }

  return texts.join("\n").trim();
}

function isRunningToolOutput(s = "") {
  return s.includes("Process running with session ID");
}

function extractExitCode(output = "") {
  const m = output.match(/Process exited with code\s+(\d+)/);
  return m ? Number(m[1]) : null;
}

function extractCommandOutput(s = "") {

  if (!s)
    return "";

  const lines = s.split(/\r?\n/);

  const filtered = lines.filter(line => {

    return !(
      line.startsWith("Chunk ID:") ||
      line.startsWith("Wall time:") ||
      line.startsWith("Process exited with code") ||
      line.startsWith("Original token count:")
    );

  });

  return filtered.join("\n").trim();
}

function isFatalToolFailure(output = "") {
  const s = output.toLowerCase();

  return (
    s.includes("approval policy is never") ||
    s.includes("cannot ask for escalated permissions") ||
    s.includes("unsupported call:")
  );
}

function buildRecoveryMessage(failureType, output = "", command = "") {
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

function classifyToolFailure(output = "", command = "") {
  const o = output.toLowerCase();
  const c = command.toLowerCase();

  if (
    c.includes("python -c") &&
    (
      o.includes("syntaxerror") ||
      o.includes("unterminated string literal") ||
      o.includes("invalid syntax") ||
      o.includes("was never closed")
    )
  ) {
    return "PYTHON_C_QUOTING_FAILURE";
  }

  if (
    o.includes("cannot access") &&
    o.includes("before initialization")
  ) {
    return "JS_REFERENCE_ERROR";
  }

  if (
    o.includes("module not found") ||
    o.includes("no module named")
  ) {
    return "PYTHON_MISSING_DEPENDENCY";
  }

  return null;
}

function normalizeToolArguments(toolName, argumentsText = "{}") {
  let args;

  try {
    args = JSON.parse(argumentsText || "{}");
  } catch {
    return argumentsText || "{}";
  }

  if (toolName === "exec_command") {
    if (args.sandbox_permissions === "require_escalated") {
      args.sandbox_permissions = "use_default";
    }

    delete args.approval_policy;
    delete args.with_escalated_permissions;
  }

  return JSON.stringify(args);
}

function toolOutputToUserText(output = "") {
  const clean = extractCommandOutput(output);

  if (isFatalToolFailure(output)) {
    return clean || output;
  }

  return clean || output;
}

function stripThink(text = "") {

  const endThink = text.lastIndexOf("</think>");

  if (endThink >= 0) {
    return text.substring(endThink + 8).trim();
  }

  return text;
}

app.post("/v1/responses", express.json({ limit: "50mb" }), async (req, res) => {

  const responseId = "resp_proxy_" + Date.now();
  const messageId = "msg_proxy_" + Date.now();
  const createdAt = Math.floor(Date.now() / 1000);

  const input = req.body.input || [];

  const lastUserIndexInInput = input.findLastIndex(
    x => x.type === "message" && x.role === "user"
  );

  const currentItems = input;

  // const currentItems =
  // lastUserIndexInInput >= 0
  //   ? input.slice(lastUserIndexInInput)
  //   : input.slice(-20);

  const last3 = currentItems.slice(-3);

  const lastUserIndex = currentItems.findLastIndex(
    x => x.type === "message" && x.role === "user"
  );

  const lastToolOutputIndex = currentItems.findLastIndex(
    x => x.type === "function_call_output"
  );


  const lastCallIndex = currentItems.findLastIndex(x => x.type === "function_call");

  const lastCall =
    lastCallIndex > lastUserIndex
      ? currentItems[lastCallIndex]
      : null;

  const matchedOutput =
    lastCall
      ? currentItems.find((x, i) =>
          i > lastCallIndex &&
          x.type === "function_call_output" &&
          x.call_id === lastCall.call_id
        )
      : null;

  const hasNewUserAfterTool =
    lastUserIndex > lastToolOutputIndex;

  if (
    matchedOutput &&
    !hasNewUserAfterTool
  ) {
    const output = matchedOutput.output || "";

    const stillRunning =
      output.includes("Process running with session ID");

    if (isFatalToolFailure(output)) {
      return sendFinalTextSse(res, {
        responseId,
        messageId,
        createdAt,
        model: req.body.model || MODEL,
        text:
          "工具调用失败，已停止继续重试。\n\n" +
          toolOutputToUserText(output)
      });
    }

    const finished =
      output.includes("Process exited with code");

    if (stillRunning) {
      const sessionId = extractSessionId(output);

      if (!sessionId) {
        return sendFinalTextSse(res, {
          responseId,
          messageId,
          createdAt,
          model: req.body.model || MODEL,
          text: "命令仍在运行，但无法解析 session_id。"
        });
      }

      return sendFunctionCallSse(res, {
        responseId,
        callId: "call_proxy_poll_" + Date.now(),
        createdAt,
        model: req.body.model || MODEL,
        name: "write_stdin",
        args: {
          session_id: sessionId,
          chars: "",
          yield_time_ms: 10000
        }
      });
    }
  }
  
  const msgs = currentItems.slice(-30);
  let userPrompt = "";

  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];

    if (m.role === "user") {
      const part = m.content?.[0];

      if (part?.text) {
        userPrompt = part.text;
        break;
      }

      if (part?.input_text) {
        userPrompt = part.input_text;
        break;
      }
    }
  }
  
  const tools = (req.body.tools || [])
  .filter(t => t.type === "function")
  .map(t => ({
      type: "function",
      function: {
          name: t.name,
          description: t.description || "",
          parameters: t.parameters || {
              type: "object",
              properties: {}
          }
      }
  }))

  const messages = [];

  const loadedSkills = new Set();

  messages.push({
    role: "system",
    content:
      `当前运行模型名称为 ${req.body.model}`
  });

  messages.push({
    role: "system",
    content: `
      你正在作为 Codex Agent 工作。

      你必须使用和用户输入相同的语言回答用户，如果无法判断请优先使用中文。

      只要用户要求执行命令、查看目录、读写文件、创建文件、修改文件、删除文件、运行脚本、检查项目，就必须调用可用工具。

      如果需要执行 shell 命令，必须调用 exec_command。
      如果需要继续读取正在运行的命令输出，必须调用 write_stdin。

      禁止把工具调用写成自然语言。
      禁止输出“我应该调用工具”“我将调用工具”“参数是...”。
      禁止输出 <think>。
      需要工具时，最终响应必须是 tool_call，而不是普通文本。
      `
  });
  messages.push({
    role: "system",
    content: `
    工具执行失败时，不要直接结束。
    请根据错误信息修正命令，最多重试 2 次。
    如果仍失败，再向用户说明失败原因。
    `
  });

  if (req.body.instructions) {
    messages.push({
      role: "system",
      content: req.body.instructions
    });
  }

  const callById = new Map();

  for (const item of msgs) {
    if (item.type === "function_call") {
      callById.set(item.call_id, item);
    }
  }
  for (const item of msgs) {
    if (item.type === "function_call") {

      console.log("RAW TOOL CALL");
      console.log(JSON.stringify(item, null, 2));
      messages.push({
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: item.call_id,
            type: "function",
            function: {
              name: item.name,
              arguments: item.arguments || "{}"
            }
          }
        ]
      });
      continue;
    }

    if (item.type === "function_call_output") {
      const rawOutput = item.output || "";
      const cleanOutput = extractCommandOutput(rawOutput);

      const call = callById.get(item.call_id);
      let command = "";

      try {
        const args = JSON.parse(call?.arguments || "{}");
        command = args.cmd || "";
      } catch {}

      const failureType = classifyToolFailure(rawOutput, command);

      const content =
        failureType
          ? buildRecoveryMessage(failureType, rawOutput, command)
          : (cleanOutput || rawOutput);

      console.log("================================");
      console.log("TOOL RESULT");
      console.log("call_id =", item.call_id);
      console.log("failureType =", failureType || "NONE");
      console.log(content);
      console.log("================================");

      messages.push({
        role: "tool",
        tool_call_id: item.call_id,
        content
      });

      continue;
    }

    if (item.type === "reasoning")
      continue;

    if (!item.role)
      continue;

    if (item.role === "assistant") {
      continue;
    }

    const text = extractText(item);
    if (!text)
      continue;

    // Skill 注入
    const skillMatch = text.match(
      /\[\$(.+?)\]\((.+?SKILL\.md)\)/i
    );

    if (skillMatch) {

      const skillPath = skillMatch[2];
      if (!loadedSkills.has(skillPath)) {

        loadedSkills.add(skillPath);

        try {

          const skillContent = fs.readFileSync(skillPath, "utf8");

          messages.push({
            role: "system",
            content:
              "Active Skill:\n\n" +
              skillContent
          });

        } catch (e) {

          console.error(
            "LOAD SKILL FAILED",
            skillPath,
            e.message
          );

        }
      }
      
    }

    messages.push({
      role: item.role === "developer" ? "system" : item.role,
      content: text
    });
  }


  let r;

  try {

    r = await fetchWithRetry("http://10.10.20.13:54466/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "Qwen3-VL-235B-A22B-Thinking-FP8",
        messages,
        tools,
        tool_choice:
            req.body.tool_choice || "auto",
        stream: false
      })
    });

  } catch (e) {

    return sendFinalTextSse(
      res,
      {
        responseId,
        messageId,
        createdAt,
        model: req.body.model || MODEL,
        text:
          "Qwen服务暂时不可用。\n\n" +
          e.message
      }
    );

  }

  const data = await r.json();

  const choice = data.choices?.[0];
  const message = choice?.message || {};
  const toolCalls = message.tool_calls || [];

  if (choice?.finish_reason === "tool_calls" && toolCalls.length > 0) {

    const tc = toolCalls[0];
    console.log("================================");
    console.log("TOOL CALL");
    console.log("name =", toolName);
    console.log("call_id =", tc.id);
    console.log("arguments =", normalizedArguments);
    console.log("================================");
    const toolName = tc.function?.name || tc.name;
    const allowedToolNames = new Set(
      tools.map(t => t.function.name)
    );

    if (!allowedToolNames.has(toolName)) {
      return sendFinalTextSse(res, {
        responseId,
        messageId,
        createdAt,
        model: req.body.model || MODEL,
        text: `模型生成了不存在的工具：${toolName}，已拦截。`
      });
    }

    const callId = tc.id || ("call_proxy_" + Date.now());

    const normalizedArguments =
      normalizeToolArguments(
        toolName,
        tc.function?.arguments || "{}"
      );

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no"
    });

    sendSse(res, "response.created", {
      sequence_number: 0,
      response: {
        id: responseId,
        object: "response",
        created_at: createdAt,
        status: "in_progress",
        model: req.body.model || "Qwen3-VL-235B-A22B-Thinking-FP8",
        output: []
      }
    });

    sendSse(res, "response.output_item.added", {
      sequence_number: 1,
      output_index: 0,
      item: {
        id: callId,
        type: "function_call",
        status: "in_progress",
        call_id: callId,
        name: toolName,
        arguments: ""
      }
    });

    sendSse(res, "response.function_call_arguments.delta", {
      sequence_number: 2,
      output_index: 0,
      item_id: callId,
      delta: normalizedArguments
    });

    sendSse(res, "response.function_call_arguments.done", {
      sequence_number: 3,
      output_index: 0,
      item_id: callId,
      arguments: normalizedArguments
    });

    sendSse(res, "response.output_item.done", {
      sequence_number: 4,
      output_index: 0,
      item: {
        id: callId,
        type: "function_call",
        status: "completed",
        call_id: callId,
        name: toolName,
        arguments: normalizedArguments
      }
    });

    sendSse(res, "response.completed", {
      sequence_number: 5,
      response: {
        id: responseId,
        object: "response",
        created_at: createdAt,
        status: "completed",
        model: req.body.model || "Qwen3-VL-235B-A22B-Thinking-FP8",
        output: [{
          id: callId,
          type: "function_call",
          status: "completed",
          call_id: callId,
          name: toolName,
          arguments: normalizedArguments
        }]
      }
    });

    res.write("data: [DONE]\n\n");
    res.end();
    return;
    
  }

  const text =
  choice?.finish_reason === "tool_calls"
    ? ""
    : stripThink(message.content || "");

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });

  if (choice?.finish_reason === "tool_calls" && toolCalls.length > 0) {
    // console.log("需要返回 function_call，不能返回 output_text");
    // 这里下一步要写 function_call SSE
    return;
  }

  sendSse(res, "response.created", {
    sequence_number: 0,
    response: {
      id: responseId,
      object: "response",
      created_at: createdAt,
      status: "in_progress",
      model: req.body.model || "Qwen3-VL-235B-A22B-Thinking-FP8",
      output: []
    }
  });

  sendSse(res, "response.output_item.added", {
    sequence_number: 1,
    output_index: 0,
    item: {
      id: messageId,
      type: "message",
      status: "in_progress",
      role: "assistant",
      content: []
    }
  });

  sendSse(res, "response.content_part.added", {
    sequence_number: 2,
    output_index: 0,
    content_index: 0,
    item_id: messageId,
    part: {
      type: "output_text",
      text: "",
      annotations: []
    }
  });

  sendSse(res, "response.output_text.delta", {
    sequence_number: 3,
    output_index: 0,
    content_index: 0,
    item_id: messageId,
    delta: text
  });

  sendSse(res, "response.output_text.done", {
    sequence_number: 4,
    output_index: 0,
    content_index: 0,
    item_id: messageId,
    text
  });

  sendSse(res, "response.content_part.done", {
    sequence_number: 5,
    output_index: 0,
    content_index: 0,
    item_id: messageId,
    part: {
      type: "output_text",
      text,
      annotations: []
    }
  });

  sendSse(res, "response.output_item.done", {
    sequence_number: 6,
    output_index: 0,
    item: {
      id: messageId,
      type: "message",
      status: "completed",
      role: "assistant",
      content: [{ type: "output_text", text, annotations: [] }]
    }
  });

  sendSse(res, "response.completed", {
    sequence_number: 7,
    response: {
      id: responseId,
      object: "response",
      created_at: createdAt,
      status: "completed",
      model: req.body.model || "Qwen3-VL-235B-A22B-Thinking-FP8",
      output: [{
        id: messageId,
        type: "message",
        status: "completed",
        role: "assistant",
        content: [{ type: "output_text", text, annotations: [] }]
      }]
    }
  });

  res.write("data: [DONE]\n\n");
  res.end();
});


// OpenAI-compatible API 转发到 vLLM
app.use(
  "/v1",
  createProxyMiddleware({
    target: TARGET + "/v1",
    changeOrigin: true
  })
);

app.get("/api/status", (req, res) => {
  res.json({
    status: "ok",
    version: "0.30.9"
  });
});

app.get("/api/experimental/model-recommendations", (req, res) => {
  res.json({
    models: []
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.listen(11434, "127.0.0.1", () => {
  console.log("Proxy listening on http://127.0.0.1:11434");
  console.log("Forwarding /v1/* to " + TARGET);
});