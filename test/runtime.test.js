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
          finish_reason: "tool_calls",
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

  await new Promise(resolve => setTimeout(resolve, 50));
  for (let step = 1; step <= 6; step++) {
    assert.match(logs, new RegExp(`\\[STEP${step}\\]`));
  }
});
