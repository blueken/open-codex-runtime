第一个 Bug（100%）

这里：

const tc = toolCalls[0];

console.log("================================");
console.log("TOOL CALL");
console.log("name =", toolName);
console.log("call_id =", tc.id);
console.log("arguments =", normalizedArguments);
console.log("================================");

const toolName = tc.function?.name || tc.name;
...
const normalizedArguments =
    normalizeToolArguments(...)

这里打印发生在定义之前。

也就是说：

第一次进入：

toolName
normalizedArguments

还是

ReferenceError

应该写成：

const tc = toolCalls[0];

const toolName =
    tc.function?.name || tc.name;

const normalizedArguments =
    normalizeToolArguments(
        toolName,
        tc.function?.arguments || "{}"
    );

console.log("================================");
console.log("TOOL CALL");
console.log("name =", toolName);
console.log("call_id =", tc.id);
console.log("arguments =", normalizedArguments);
console.log("================================");
第二个 Bug（昨天502最大的嫌疑）

这一句：

const data = await r.json();

没有任何保护。

如果：

Qwen返回：

502

或者

500

或者

Gateway Timeout

或者

<html>...</html>

这里：

await r.json()

直接 throw。

Express 返回500。

Codex看到：

502 Bad Gateway

其实真正错误已经丢了。

建议改成：

const body = await r.text();

console.log("==========QWEN RAW==========");
console.log(body);
console.log("============================");

if (!r.ok) {

    return sendFinalTextSse(res,{
        responseId,
        messageId,
        createdAt,
        model:req.body.model||MODEL,
        text:
            `Qwen HTTP ${r.status}\n\n`+
            body
    });

}

let data;

try{

    data=JSON.parse(body);

}catch(e){

    return sendFinalTextSse(res,{
        responseId,
        messageId,
        createdAt,
        model:req.body.model||MODEL,
        text:
            "Qwen返回了非法JSON。\n\n"+
            body
    });

}

以后：

所有：

vLLM

Nginx

FastAPI

Gateway


错误都会直接显示。

不用猜。

第三个建议（必须）

你现在：

fetch()

↓

choices

↓

toolcall


中间没有任何日志。

建议全部打。

Request

就在：

fetchWithRetry

前：

const payload={

    model:"Qwen3-VL-235B-A22B-Thinking-FP8",

    messages,

    tools,

    tool_choice:
        req.body.tool_choice||"auto",

    stream:false

};

console.log("==========REQUEST==========");
console.log(JSON.stringify(payload,null,2));

r=await fetchWithRetry(...payload...)
Response

刚才已经说了：

await text()

全部打印。

Tool Calls

不要只打印：

toolCalls[0]

改：

console.log(
    JSON.stringify(toolCalls,null,2)
);

否则：

Qwen如果一次生成：

exec_command

write_file

exec_command

你根本不知道。

第四个建议（我昨天说的）

你现在：

toolCalls[0]

以后一定要改。

虽然：

Codex目前：

99%

只有一个。

但是：

OpenAI Responses

Claude Code

Gemini CLI

都是：

tool_calls:[

...

...

...

]

以后一定会一次多个。

至少先打印：

toolCalls.length
第五个建议（也是昨天502定位神器）

进入：

app.post("/v1/responses")

第一句：

console.log("=============INPUT==============");
console.log(JSON.stringify(req.body,null,2));
console.log("================================");

以后：

Codex发什么。

Skill发什么。

Developer Prompt是什么。

全部知道。

第六个建议（我认为最重要）

把整个流程编号。

例如：

[STEP1]
收到请求

↓

[STEP2]
解析messages

↓

[STEP3]
调用Qwen

↓

[STEP4]
Qwen回复

↓

[STEP5]
解析tool

↓

[STEP6]
返回SSE

日志：

[STEP1]

[STEP2]

[STEP3]

...


以后：

用户说：

502

一眼知道卡哪一步。

我如果维护这个 Proxy，会增加一个 Logger

不是：

console.log(...)

而是：

logStep(

    "CALL_QWEN",

    payload

)

logStep(

    "QWEN_REPLY",

    body

)

logStep(

    "TOOL_CALL",

    tc

)

logStep(

    "TOOL_RESULT",

    output

)

logStep(

    "SEND_SSE",

    responseId

)

输出效果：

[CALL_QWEN]
----------------------------
...

[QWEN_REPLY]
----------------------------
...

[TOOL_CALL]
----------------------------
...

[TOOL_RESULT]
----------------------------
...

[SEND_SSE]
----------------------------
...

这是 Claude Code、Codex Runtime、OpenHands 等 Agent Runtime 常见的调试方式。

我还有一个建议

我觉得你现在这个 Proxy 已经到了一个值得"工程化"的时候了，而不是继续在一个 900 多行的 proxy.js 上打补丁。

我建议下一步就做：

Proxy235B/
│
├── proxy.js           (入口，<100 行)
│
├── logger.js          ⭐ 日志系统
├── self-healing.js    ⭐ Agent Self-Healing
├── qwen-client.js     ⭐ fetchWithRetry
├── sse.js             ⭐ Responses SSE
├── tools.js           ⭐ Tool Runtime
├── messages.js        ⭐ Responses→ChatCompletion 转换
├── config.js

这样后面你要做的 Self-Healing Layer、Skill Runtime Standard、OpenCodex Runtime 都可以独立演进，而不是全部堆在 proxy.js 里。以你现在这个项目的发展方向，我认为这是下一阶段最值得投入的重构。