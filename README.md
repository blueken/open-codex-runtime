# OpenCodex Runtime

> OpenAI Compatible API ≠ Codex Compatible Runtime
>
> OpenCodex Runtime bridges the gap.

Run OpenAI Codex App on Qwen, DeepSeek, GLM, Kimi and other self-hosted models.

OpenCodex Runtime is a compatibility layer that enables OpenAI Codex App to work with self-hosted and enterprise-hosted models such as Qwen, DeepSeek, GLM, Kimi and GPT OSS.

The project focuses exclusively on Codex App compatibility.

---

## Why Enterprises Need It

Many enterprises have already deployed private models:

- Qwen
- DeepSeek
- GLM
- Kimi

However, they cannot directly use Codex App because Codex depends on:

- Responses API
- Tool Calling
- Tool Loops
- Skills
- Agent Runtime semantics

OpenCodex Runtime bridges this gap.

---

## The Compatibility Gap

Most self-hosted models already expose an OpenAI-compatible API.

However, Codex App requires much more than simple chat completion compatibility.

Codex expects:

- Responses API semantics
- Multi-turn tool loops
- Function call output chaining
- Skills loading
- Agent runtime behaviors
- Structured execution lifecycle

As a result:

OpenAI Compatible API ≠ Codex Compatible Runtime

OpenCodex Runtime fills this compatibility gap.

---

## Architecture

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

## Internal Architecture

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

## Codex Tool Loop Lifecycle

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

## Example

### Without OpenCodex Runtime

```text
Codex
 ↓
Qwen

Tool Call
 ↓
Tool Output
 ↓
Qwen

✗ Stops
✗ Invalid Responses API Event
✗ Tool Loop Broken
```

### With OpenCodex Runtime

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
Continue
 ↓
Final Answer

✓ Works
```

---

## Problems Solved

- Codex Compatibility
- Skill Injection
- Tool Loop Support
- Tool Output Cleaning
- Thinking Removal
- Error Recovery

---

## Why Not Just Use a Normal Proxy?

```text
Normal Proxy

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

## Supported Models

- Qwen3
- Qwen3-VL
- DeepSeek
- GLM
- Kimi
- GPT OSS

---

## Feature Matrix

| Capability | Qwen | DeepSeek | GLM | Kimi |
|------------|-------|----------|------|------|
| Responses API | ✓ | ✓ | ✓ | ✓ |
| Tool Loop | ✓ | ✓ | ✓ | ✓ |
| Skills | ✓ | ✓ | ✓ | ✓ |
| MCP | Planned | Planned | Planned | Planned |

---

## Current Capabilities

Implemented:

- Responses API adapter
- Skill loading
- Tool loop forwarding
- Tool output cleaning
- Thinking removal
- OpenAI compatibility layer

Planned:

- MCP support
- Docker deployment
- Desktop launcher
- Codex Local Runtime

---

## Non-Goals

OpenCodex Runtime is NOT:

- A universal agent framework
- A Claude Code replacement
- A Cursor replacement
- An OpenHands replacement
- A multi-agent orchestration platform

The project focuses on one goal:

Make Codex App work on self-hosted models.

---

## Roadmap

Phase 1:
Codex App → Open Models

Phase 2:
Codex Local Runtime

Phase 3:
Enterprise Deployment Toolkit

---

## Vision

Codex App should not be tied to a single model vendor.

OpenCodex Runtime enables enterprises and individuals to run Codex on their own models, infrastructure and data.

Your models.
Your tools.
Your environment.
Your Codex.
