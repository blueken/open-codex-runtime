const assert = require("node:assert/strict");
const test = require("node:test");

const {
  getToolCallLoopState,
  normalizeRequestTools,
  parseTextToolCalls
} = require("../tools");
const {
  extractSkillReferences,
  getSkillPathCandidates,
  isWslRuntime,
  selectContextItems
} = require("../messages");

test("parseTextToolCalls accepts only isolated tool JSON", () => {
  assert.deepEqual(
    parseTextToolCalls(
      '{"name":"exec_command","arguments":{"cmd":"pwd"}}'
    ),
    [{
      name: "exec_command",
      arguments: "{\"cmd\":\"pwd\"}"
    }]
  );

  assert.equal(
    parseTextToolCalls(
      '```json\n{"name":"write_stdin","arguments":{"session_id":1}}\n```'
    )[0].name,
    "write_stdin"
  );

  assert.deepEqual(
    parseTextToolCalls(
      'Run this: {"name":"exec_command","arguments":{"cmd":"pwd"}}'
    ),
    []
  );
  assert.deepEqual(
    parseTextToolCalls(
      '{"name":"exec_command","arguments":"{\\"cmd\\":\\"pwd\\"}"}'
    ),
    []
  );
  assert.deepEqual(parseTextToolCalls("not json"), []);
});

test("namespace tools are not exposed as callable functions", () => {
  const tools = normalizeRequestTools([
    {
      type: "function",
      name: "exec_command",
      description: "Run a command",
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
  ]);

  assert.deepEqual(
    tools.map(tool => tool.function.name),
    ["exec_command"]
  );
});

test("tool loop state detects repeated calls but allows polling", () => {
  const user = {
    type: "message",
    role: "user",
    content: []
  };
  const repeated = [
    user,
    ...Array.from({ length: 3 }, (_, index) => ({
      type: "function_call",
      call_id: `call_${index}`,
      name: "exec_command",
      arguments: "{\"cmd\":\"pip install filelock\"}"
    }))
  ];
  const polling = [
    user,
    ...Array.from({ length: 5 }, (_, index) => ({
      type: "function_call",
      call_id: `poll_${index}`,
      name: "write_stdin",
      arguments:
        "{\"session_id\":1,\"chars\":\"\",\"yield_time_ms\":10000}"
    }))
  ];

  assert.equal(
    getToolCallLoopState(repeated).identicalTailCount,
    3
  );
  assert.equal(
    getToolCallLoopState(polling).identicalTailCount,
    0
  );
});

test("skill paths adapt to Windows, WSL, and Linux", () => {
  const windowsPath =
    "C:\\\\Users\\\\jiafe\\\\.codex\\\\skills\\\\codex-ppt\\\\SKILL.md";
  const nativeWindowsCandidates =
    getSkillPathCandidates(windowsPath, {
      platform: "win32",
      env: {},
      release: "Windows_NT"
    });
  const wslCandidates = getSkillPathCandidates(
    windowsPath,
    {
      platform: "linux",
      env: {
        WSL_DISTRO_NAME: "Ubuntu"
      },
      release: "microsoft-standard-WSL2"
    }
  );
  const customMountCandidates =
    getSkillPathCandidates(windowsPath, {
      platform: "linux",
      env: {
        WSL_DISTRO_NAME: "Ubuntu",
        WSL_WINDOWS_MOUNT_ROOT: "/windows"
      },
      release: "microsoft-standard-WSL2"
    });
  const linuxCandidates = getSkillPathCandidates(
    windowsPath,
    {
      platform: "linux",
      env: {},
      release: "generic-linux"
    }
  );

  assert.ok(
    nativeWindowsCandidates.includes(
      "C:\\Users\\jiafe\\.codex\\skills\\codex-ppt\\SKILL.md"
    )
  );
  assert.equal(
    nativeWindowsCandidates.some(
      candidate => candidate.startsWith("/mnt/")
    ),
    false
  );
  assert.ok(
    wslCandidates.includes(
      "/mnt/c/Users/jiafe/.codex/skills/codex-ppt/SKILL.md"
    )
  );
  assert.ok(
    customMountCandidates.includes(
      "/windows/c/Users/jiafe/.codex/skills/codex-ppt/SKILL.md"
    )
  );
  assert.equal(
    linuxCandidates.some(
      candidate => candidate.startsWith("/mnt/")
    ),
    false
  );
  assert.equal(
    isWslRuntime({
      platform: "linux",
      env: {},
      release: "5.15.0-microsoft-standard-WSL2"
    }),
    true
  );
});

test("skill references survive context trimming", () => {
  const skillMessage = {
    type: "message",
    role: "user",
    content: [{
      type: "input_text",
      text:
        "[$codex-ppt](C:\\\\Users\\\\jiafe\\\\.codex\\\\skills\\\\codex-ppt\\\\SKILL.md) 生成PPT"
    }]
  };
  const items = [
    skillMessage,
    ...Array.from({ length: 40 }, (_, index) => ({
      type: "message",
      role: "user",
      content: [{
        type: "input_text",
        text: `message ${index}`
      }]
    }))
  ];
  const references = extractSkillReferences(items);
  const selected = selectContextItems(items, 30);

  assert.equal(references[0].name, "codex-ppt");
  assert.equal(selected[0], skillMessage);
  assert.equal(selected.length, 31);
});
