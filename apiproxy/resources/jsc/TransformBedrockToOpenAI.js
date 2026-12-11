var rawResponse = context.getVariable("response.content");
var bedrock = JSON.parse(rawResponse);

var requestBody = JSON.parse(
        context.getVariable("request.content")
    );
    
// Use the requested model from the request flow.
var model =
    context.getVariable("llm.model") ||
    context.getVariable("model") ||
    bedrock.model;

if (!model) {    
    model = requestBody.model;
}

// Use the requested provider from the request flow.
var provider =
    context.getVariable("llm.provider") ||
    context.getVariable("provider") ||
    bedrock.provider;

if (!provider) {    
    provider = requestBody.provider;
}

// Extract text blocks from Bedrock Converse output.
var contentBlocks =
    bedrock.output &&
    bedrock.output.message &&
    bedrock.output.message.content
        ? bedrock.output.message.content
        : [];

var textContent = contentBlocks
    .filter(function (block) {
        return typeof block.text === "string";
    })
    .map(function (block) {
        return block.text;
    })
    .join("");

var stopReason = bedrock.stopReason || "end_turn";

var finishReason = "stop";

if (stopReason === "max_tokens") {
    finishReason = "length";
} else if (stopReason === "tool_use") {
    finishReason = "tool_calls";
}

var usage = bedrock.usage || {};

var promptTokens = usage.inputTokens || 0;
var completionTokens = usage.outputTokens || 0;

var openAIResponse = {
    id: "chatcmpl-" + Date.now(),
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: model,
    provider: provider,
    choices: [
        {
            index: 0,
            message: {
                role: "assistant",
                content: textContent
            },
            finish_reason: finishReason
        }
    ],
    usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: usage.totalTokens ||
            (promptTokens + completionTokens)
    }
};

context.setVariable(
    "response.content",
    JSON.stringify(openAIResponse)
);

context.setVariable("response.header.Content-Type", "application/json");