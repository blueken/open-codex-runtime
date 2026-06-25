const { logStep } = require("./logger");

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  "Connection": "keep-alive",
  "X-Accel-Buffering": "no"
};

function sendSse(res, type, data) {
  res.write(`event: ${type}\n`);
  res.write(
    `data: ${JSON.stringify({ type, ...data })}\n\n`
  );
}

function startResponse(res, context) {
  res.writeHead(200, SSE_HEADERS);
  sendSse(res, "response.created", {
    sequence_number: 0,
    response: {
      id: context.responseId,
      object: "response",
      created_at: context.createdAt,
      status: "in_progress",
      model: context.model,
      output: []
    }
  });
}

function completeResponse(res, sequenceNumber, context, output) {
  sendSse(res, "response.completed", {
    sequence_number: sequenceNumber,
    response: {
      id: context.responseId,
      object: "response",
      created_at: context.createdAt,
      status: "completed",
      model: context.model,
      output
    }
  });
  res.write("data: [DONE]\n\n");
  res.end();
}

function sendFinalTextSse(
  res,
  {
    responseId,
    messageId,
    createdAt,
    model,
    text
  }
) {
  const context = {
    responseId,
    createdAt,
    model
  };
  const completedItem = {
    id: messageId,
    type: "message",
    status: "completed",
    role: "assistant",
    content: [{
      type: "output_text",
      text,
      annotations: []
    }]
  };

  logStep(6, "SEND_SSE", {
    responseId,
    type: "text",
    text
  });
  startResponse(res, context);

  sendSse(res, "response.output_item.added", {
    sequence_number: 1,
    output_index: 0,
    item: {
      ...completedItem,
      status: "in_progress",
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
    part: completedItem.content[0]
  });
  sendSse(res, "response.output_item.done", {
    sequence_number: 6,
    output_index: 0,
    item: completedItem
  });
  completeResponse(res, 7, context, [completedItem]);
}

function sendFunctionCallsSse(
  res,
  {
    responseId,
    createdAt,
    model,
    calls
  }
) {
  const context = {
    responseId,
    createdAt,
    model
  };

  logStep(6, "SEND_SSE", {
    responseId,
    type: calls.length === 1
      ? "function_call"
      : "function_calls",
    calls
  });
  startResponse(res, context);

  let sequenceNumber = 1;

  calls.forEach((call, outputIndex) => {
    const completedItem = {
      id: call.callId,
      type: "function_call",
      status: "completed",
      call_id: call.callId,
      name: call.name,
      arguments: call.arguments
    };

    sendSse(res, "response.output_item.added", {
      sequence_number: sequenceNumber++,
      output_index: outputIndex,
      item: {
        ...completedItem,
        status: "in_progress",
        arguments: ""
      }
    });
    sendSse(
      res,
      "response.function_call_arguments.delta",
      {
        sequence_number: sequenceNumber++,
        output_index: outputIndex,
        item_id: call.callId,
        delta: call.arguments
      }
    );
    sendSse(
      res,
      "response.function_call_arguments.done",
      {
        sequence_number: sequenceNumber++,
        output_index: outputIndex,
        item_id: call.callId,
        arguments: call.arguments
      }
    );
    sendSse(res, "response.output_item.done", {
      sequence_number: sequenceNumber++,
      output_index: outputIndex,
      item: completedItem
    });
  });

  completeResponse(
    res,
    sequenceNumber,
    context,
    calls.map(call => ({
      id: call.callId,
      type: "function_call",
      status: "completed",
      call_id: call.callId,
      name: call.name,
      arguments: call.arguments
    }))
  );
}

function sendFunctionCallSse(
  res,
  {
    responseId,
    callId,
    createdAt,
    model,
    name,
    args
  }
) {
  return sendFunctionCallsSse(res, {
    responseId,
    createdAt,
    model,
    calls: [{
      callId,
      name,
      arguments: JSON.stringify(args)
    }]
  });
}

module.exports = {
  sendFinalTextSse,
  sendFunctionCallSse,
  sendFunctionCallsSse,
  sendSse
};
