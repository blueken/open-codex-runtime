# OpenCodex Runtime

> OpenAI Compatible API ≠ Codex Compatible Runtime
>
> OpenCodex Runtime 用于填补两者之间的鸿沟。

让 OpenAI Codex App 运行在 Qwen、DeepSeek、GLM、Kimi 等私有化模型之上。

OpenCodex Runtime 是一个兼容层，使 OpenAI Codex App 能够运行在企业自建或私有部署的大模型之上。

项目专注于一件事情：

让 Codex App 兼容开放模型。

---

## 为什么企业需要它

许多企业已经部署了私有模型：

- Qwen
- DeepSeek
- GLM
- Kimi

但它们无法直接使用 Codex App。

因为 Codex 依赖：

- Responses API
- Tool Calling
- Tool Loop
- Skills
- Agent Runtime 语义

OpenCodex Runtime 正是为了解决这一问题。

---

## 兼容性鸿沟

很多模型已经提供 OpenAI Compatible API。

但 Codex App 需要的远不止 Chat Completion 兼容。

Codex 还依赖：

- Responses API 语义
- 多轮 Tool Loop
- Function Call Output 链路
- Skills 加载机制
- Agent Runtime 行为
- 结构化执行生命周期

因此：

OpenAI Compatible API ≠ Codex Compatible Runtime

OpenCodex Runtime 用于填补这一兼容性鸿沟。

---

## 整体架构

```text
Codex App
     │
     ▼
OpenCodex Runtime
     │
 ┌───┼──────────────┐
 ▼   ▼              ▼
Qwen DeepSeek      GLM
```

## 内部架构

```text
Codex
  │
  ▼
Request Normalizer
Skill Loader
Tool Loop Manager
Tool Output Cleaner
Thinking Cleaner
Error Recovery
  │
  ▼
Open Models
```

---

## Tool Loop 生命周期

```text
User
 ↓
Codex
 ↓ tool_call
Bridge
 ↓
Tool
 ↓
Bridge
 ↓ function_call_output
Model
 ↓
Final Answer
```

---

## 示例

### 普通 Proxy

```text
Codex
 ↓
Qwen

Tool Call
 ↓
Tool Output
 ↓
Qwen

✗ 中断
✗ Responses API 不兼容
✗ Tool Loop 失效
```

### OpenCodex Runtime

```text
Codex
 ↓
Runtime
 ↓
Qwen

Tool Call
 ↓
Tool
 ↓
function_call_output
 ↓
Qwen
 ↓
继续执行
 ↓
Final Answer

✓ 正常工作
```

---

## 解决的问题

- Codex 兼容性
- Skill 注入
- Tool Loop 支持
- Tool 输出清洗
- Thinking 移除
- 异常恢复

---

## 为什么不是普通 Proxy

```text
普通 Proxy

Codex
 ↓
Qwen

✗ Skills
✗ Tool Loop
✗ Responses API

OpenCodex Runtime

Codex
 ↓
Runtime
 ↓
Qwen

✓ Skills
✓ Tool Loop
✓ Responses API
✓ Agent Workflow
```

---

## 支持模型

- Qwen3
- Qwen3-VL
- DeepSeek
- GLM
- Kimi
- GPT OSS

---

## 功能矩阵

| 能力 | Qwen | DeepSeek | GLM | Kimi |
|------|------|-----------|------|------|
| Responses API | ✓ | ✓ | ✓ | ✓ |
| Tool Loop | ✓ | ✓ | ✓ | ✓ |
| Skills | ✓ | ✓ | ✓ | ✓ |
| MCP | 规划中 | 规划中 | 规划中 | 规划中 |

---

## 当前能力

已实现：

- Responses API 适配
- Skill 加载
- Tool Loop 转发
- Tool 输出清洗
- Thinking 移除
- OpenAI 兼容层

规划中：

- MCP 支持
- Docker 部署
- 桌面启动器
- Codex Local Runtime

---

## 非目标

OpenCodex Runtime 不是：

- 通用 Agent Framework
- Claude Code 替代品
- Cursor 替代品
- OpenHands 替代品
- 多 Agent 编排平台

项目专注于一个目标：

让 Codex App 运行在私有模型上。

---

## Roadmap

Phase 1:
Codex App → Open Models

Phase 2:
Codex Local Runtime

Phase 3:
Enterprise Deployment Toolkit

---

## 愿景

Codex App 不应该绑定在某一家模型厂商之上。

OpenCodex Runtime 让企业和个人能够在自己的模型、基础设施和数据之上运行 Codex。

你的模型。

你的工具。

你的环境。

你的 Codex。
