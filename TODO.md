如果让我排优先级：

P0 fetch timeout + retry
P1 tool trace log
P2 multi tool call
P3 runtime dependency layer

先把 P0 做完，你的 OpenCodex Runtime 稳定性会提升一个档次。


=====

我觉得目前 OpenCodex Runtime 最大缺口已经出现了

以前我们讨论：

tool loop
skill
responses api

都做了。


现在出现：

Agent Self-Healing Layer

GPT5.5：

失败
↓
换思路

Qwen：

失败
↓
同思路继续撞墙
建议立刻加一个保护

你已经有：

call_id
tool output

日志。

再加：

sameCommandCount

统计。

例如：

const retryKey =
  toolName +
  normalizedArguments;

维护：

Map<retryKey,count>

如果：

同一个命令
连续失败3次

直接不给模型继续。

返回：

该命令已连续失败3次。

请换一种实现方式，
不要继续使用相同的 python -c 命令。
更进一步（推荐）

检测：

SyntaxError

同时命令包含：

python -c

直接改写 Tool Output：

Python one-line command failed due to quoting.

Do not retry python -c.

Create a file directly instead.

GPT会懂。

Qwen也能懂。

这次日志最大的收获

实际上不是发现 Proxy Bug。

而是发现了：

OpenCodex Runtime P0 缺陷

缺少：

Agent Anti-Stuck Layer

或者叫：

Tool Retry Guard

这是 GPT 系列内部已经有的能力。

Qwen 没有。

所以现在：

Codex App
→ OpenCodex Runtime
→ Qwen235B

最大的体验差距已经不是 Function Calling。

而是：

失败后的恢复能力（Recovery）

我认为这应该排到 README 的下一阶段路线图里，而且优先级甚至高于 MCP。因为你已经抓到了第一个真实案例。