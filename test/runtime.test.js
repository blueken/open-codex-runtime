const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const http = require("node:http");
const test = require("node:test");

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise(resolve => server.close(resolve));
}

async function getFreePort() {
  const server = http.createServer();
  const port = await listen(server);
  await close(server);
  return port;
}

async function waitForHealth(port) {
  const deadline = Date.now() + 5000;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(
        `http://127.0.0.1:${port}/health`
      );

      if (response.ok) {
        return;
      }
    } catch {}

    await new Promise(resolve => setTimeout(resolve, 50));
  }

  throw new Error("proxy did not become healthy");
}

function parseSse(body) {
  return body
    .split(/\r?\n/)
    .filter(line => line.startsWith("data: {"))
    .map(line => JSON.parse(line.slice(6)));
}

test("proxy preserves upstream errors and supports multiple tool calls", async t => {
  const upstreamReplies = [
    {
      status: 502,
      contentType: "text/html",
      body: "<html>Bad Gateway</html>"
    },
    {
      status: 200,
      contentType: "text/plain",
      body: "Gateway Timeout"
    },
    {
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        choices: [{
          finish_reason: "stop",
          message: {
            tool_calls: [
              {
                id: "call_1",
                type: "function",
                function: {
                  name: "exec_command",
                  arguments: "{\"cmd\":\"pwd\"}"
                }
              },
              {
                id: "call_2",
                type: "function",
                function: {
                  name: "write_stdin",
                  arguments: "{\"session_id\":1}"
                }
              }
            ]
          }
        }]
      })
    },
    {
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        choices: [{
          finish_reason: "stop",
          message: {
            content: JSON.stringify({
              name: "exec_command",
              arguments: {
                cmd: "python -m pip install --upgrade pip",
                sandbox_permissions: "use_default",
                shell: "powershell",
                tty: true
              }
            })
          }
        }]
      })
    },
    {
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        choices: [{
          finish_reason: "tool_calls",
          message: {
            tool_calls: [{
              id: "call_namespace",
              type: "function",
              function: {
                name: "load_workspace_dependencies",
                arguments: "{}"
              }
            }]
          }
        }]
      })
    }
  ];
  const receivedPayloads = [];
  const upstream = http.createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", chunk => {
      body += chunk;
    });
    req.on("end", () => {
      receivedPayloads.push(JSON.parse(body));
      const reply = upstreamReplies.shift();
      res.writeHead(reply.status, {
        "Content-Type": reply.contentType
      });
      res.end(reply.body);
    });
  });
  const upstreamPort = await listen(upstream);
  const proxyPort = await getFreePort();
  const child = spawn(
    process.execPath,
    ["proxy.js"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(proxyPort),
        QWEN_BASE_URL:
          `http://127.0.0.1:${upstreamPort}`
      },
      stdio: ["ignore", "pipe", "pipe"]
    }
  );
  let logs = "";
  child.stdout.on("data", chunk => {
    logs += chunk;
  });
  child.stderr.on("data", chunk => {
    logs += chunk;
  });

  t.after(async () => {
    child.kill("SIGTERM");
    await close(upstream);
  });

  await waitForHealth(proxyPort);

  const requestBody = {
    model: "test-model",
    input: [{
      type: "message",
      role: "user",
      content: [{
        type: "input_text",
        text: "run tools"
      }]
    }],
    tools: [
      {
        type: "function",
        name: "exec_command",
        parameters: {
          type: "object",
          properties: {}
        }
      },
      {
        type: "function",
        name: "write_stdin",
        parameters: {
          type: "object",
          properties: {}
        }
      },
      {
        type: "namespace",
        name: "codex_app",
        tools: [{
          type: "function",
          name: "load_workspace_dependencies",
          description: "Locate bundled runtimes",
          parameters: {
            type: "object",
            properties: {}
          }
        }]
      },
      {
        type: "image_generation"
      }
    ]
  };
  const endpoint =
    `http://127.0.0.1:${proxyPort}/v1/responses`;

  const upstreamError = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(requestBody)
  });
  const upstreamErrorBody = await upstreamError.text();
  assert.match(upstreamErrorBody, /Qwen HTTP 502/);
  assert.match(upstreamErrorBody, /Bad Gateway/);

  const invalidJson = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(requestBody)
  });
  const invalidJsonBody = await invalidJson.text();
  assert.match(invalidJsonBody, /Qwen返回了非法JSON/);
  assert.match(invalidJsonBody, /Gateway Timeout/);

  const multipleTools = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(requestBody)
  });
  const multipleToolsBody = await multipleTools.text();
  const events = parseSse(multipleToolsBody);
  const added = events.filter(
    event =>
      event.type === "response.output_item.added"
  );
  const completed = events.find(
    event => event.type === "response.completed"
  );

  assert.equal(added.length, 2);
  assert.deepEqual(
    added.map(event => event.output_index),
    [0, 1]
  );
  assert.deepEqual(
    completed.response.output.map(item => item.call_id),
    ["call_1", "call_2"]
  );
  assert.equal(receivedPayloads.length, 3);
  assert.equal(receivedPayloads[0].stream, false);

  const textTool = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(requestBody)
  });
  const textToolBody = await textTool.text();
  const textToolEvents = parseSse(textToolBody);
  const textToolCompleted = textToolEvents.find(
    event => event.type === "response.completed"
  );

  assert.equal(
    textToolCompleted.response.output[0].type,
    "function_call"
  );
  assert.equal(
    textToolCompleted.response.output[0].name,
    "exec_command"
  );
  assert.deepEqual(
    JSON.parse(
      textToolCompleted.response.output[0].arguments
    ),
    {
      cmd: "python -m pip install --upgrade pip",
      sandbox_permissions: "use_default",
      shell: "powershell",
      tty: true
    }
  );
  assert.equal(receivedPayloads.length, 4);
  assert.deepEqual(
    receivedPayloads[0].tools.map(
      tool => tool.function.name
    ),
    [
      "exec_command",
      "write_stdin"
    ]
  );
  assert.match(
    receivedPayloads[0].messages
      .map(message => message.content || "")
      .join("\n"),
    /托管 image_generation 工具不能由该后端直接执行/
  );
  assert.match(
    receivedPayloads[0].messages
      .map(message => message.content || "")
      .join("\n"),
    /load_workspace_dependencies[\s\S]*不能通过普通 function_call 调用/
  );

  const namespaceCall = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(requestBody)
  });
  const namespaceCallBody = await namespaceCall.text();
  const namespaceEvents = parseSse(namespaceCallBody);
  const namespaceCompleted = namespaceEvents.find(
    event => event.type === "response.completed"
  );

  assert.equal(
    namespaceCompleted.response.output[0].type,
    "message"
  );
  assert.match(
    namespaceCompleted.response.output[0]
      .content[0].text,
    /模型生成了不存在的工具：load_workspace_dependencies/
  );
  assert.equal(receivedPayloads.length, 5);

  const repeatedCallRequest = {
    ...requestBody,
    input: [
      ...requestBody.input,
      ...Array.from({ length: 3 }, (_, index) => ({
        type: "function_call",
        call_id: `repeat_${index}`,
        name: "exec_command",
        arguments:
          "{\"cmd\":\"python -m pip install filelock\"}"
      }))
    ]
  };
  const repeatedCall = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(repeatedCallRequest)
  });
  const repeatedCallBody = await repeatedCall.text();

  assert.match(
    repeatedCallBody,
    /检测到相同工具调用连续重复/
  );
  assert.equal(receivedPayloads.length, 5);

  await new Promise(resolve => setTimeout(resolve, 50));
  for (let step = 1; step <= 6; step++) {
    assert.match(logs, new RegExp(`\\[STEP${step}\\]`));
  }
});
