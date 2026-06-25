const fs = require("fs");
const express = require("express");
const {
  HOST,
  MODEL,
  PORT,
  TARGET
} = require("./config");
const { logStep } = require("./logger");
const {
  extractText,
  stripThink
} = require("./messages");
const { requestQwen } = require("./qwen-client");
const {
  buildRecoveryMessage,
  classifyToolFailure
} = require("./self-healing");
const {
  sendFinalTextSse,
  sendFunctionCallSse,
  sendFunctionCallsSse
} = require("./sse");
const {
  extractCommandOutput,
  extractSessionId,
  isFatalToolFailure,
  normalizeToolArguments,
  toolOutputToUserText
} = require("./tools");

const app = express();
app.use((req, res, next) => {
  console.log(new Date().toISOString(), req.method, req.url);
  next();
});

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


app.post("/v1/responses", express.json({ limit: "50mb" }), async (req, res) => {
  logStep(1, "RECEIVE_REQUEST", req.body);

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

      logStep(2, "TOOL_CALL_HISTORY", item);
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

      logStep(2, "TOOL_RESULT", {
        call_id: item.call_id,
        failureType: failureType || "NONE",
        content
      });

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
  const payload = {
    model: "Qwen3-VL-235B-A22B-Thinking-FP8",
    messages,
    tools,
    tool_choice:
      req.body.tool_choice || "auto",
    stream: false
  };

  logStep(2, "PARSE_MESSAGES", {
    inputItems: currentItems.length,
    messages: messages.length,
    tools: tools.length
  });
  logStep(3, "CALL_QWEN", payload);

  try {

    r = await requestQwen(payload);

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

  const body = await r.text();

  logStep(4, "QWEN_REPLY", {
    status: r.status,
    ok: r.ok,
    body
  });

  if (!r.ok) {
    return sendFinalTextSse(res, {
      responseId,
      messageId,
      createdAt,
      model: req.body.model || MODEL,
      text:
        `Qwen HTTP ${r.status}\n\n` +
        body
    });
  }

  let data;

  try {
    data = JSON.parse(body);
  } catch (e) {
    return sendFinalTextSse(res, {
      responseId,
      messageId,
      createdAt,
      model: req.body.model || MODEL,
      text:
        "Qwen返回了非法JSON。\n\n" +
        body
    });
  }

  const choice = data.choices?.[0];
  const message = choice?.message || {};
  const toolCalls = message.tool_calls || [];

  logStep(5, "PARSE_TOOL_CALLS", {
    count: toolCalls.length,
    toolCalls
  });

  if (choice?.finish_reason === "tool_calls" && toolCalls.length > 0) {
    const allowedToolNames = new Set(
      tools.map(t => t.function.name)
    );
    const normalizedToolCalls = toolCalls.map((toolCall, index) => {
      const name = toolCall.function?.name || toolCall.name;

      return {
        callId:
          toolCall.id ||
          `call_proxy_${Date.now()}_${index}`,
        name,
        arguments: normalizeToolArguments(
          name,
          toolCall.function?.arguments || "{}"
        )
      };
    });
    const invalidToolCall = normalizedToolCalls.find(
      toolCall => !allowedToolNames.has(toolCall.name)
    );

    if (invalidToolCall) {
      return sendFinalTextSse(res, {
        responseId,
        messageId,
        createdAt,
        model: req.body.model || MODEL,
        text: `模型生成了不存在的工具：${invalidToolCall.name}，已拦截。`
      });
    }

    for (const toolCall of normalizedToolCalls) {
      logStep(5, "TOOL_CALL", {
        name: toolCall.name,
        call_id: toolCall.callId,
        arguments: toolCall.arguments
      });
    }

    return sendFunctionCallsSse(res, {
      responseId,
      createdAt,
      model: req.body.model || MODEL,
      calls: normalizedToolCalls
    });
  }

  const text =
  choice?.finish_reason === "tool_calls"
    ? ""
    : stripThink(message.content || "");

  return sendFinalTextSse(res, {
    responseId,
    messageId,
    createdAt,
    model: req.body.model || MODEL,
    text
  });
});


// OpenAI-compatible API 转发到 vLLM
app.use(
  "/v1",
  express.raw({
    type: "*/*",
    limit: "50mb"
  }),
  async (req, res) => {
    try {
      const headers = { ...req.headers };
      delete headers.host;
      delete headers["content-length"];

      const upstream = await fetch(
        TARGET + req.originalUrl,
        {
          method: req.method,
          headers,
          body: ["GET", "HEAD"].includes(req.method)
            ? undefined
            : req.body
        }
      );
      const responseHeaders = {};

      upstream.headers.forEach((value, name) => {
        if (
          ![
            "content-encoding",
            "content-length",
            "transfer-encoding"
          ].includes(name)
        ) {
          responseHeaders[name] = value;
        }
      });

      const body = Buffer.from(
        await upstream.arrayBuffer()
      );
      res
        .status(upstream.status)
        .set(responseHeaders)
        .send(body);
    } catch (error) {
      res.status(502).json({
        error: "Upstream proxy request failed",
        detail: error.message
      });
    }
  }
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

function start() {
  return app.listen(PORT, HOST, () => {
    console.log(`Proxy listening on http://${HOST}:${PORT}`);
    console.log("Forwarding /v1/* to " + TARGET);
  });
}

module.exports = {
  app,
  start
};
