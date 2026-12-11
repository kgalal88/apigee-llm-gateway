var requestBody = context.getVariable("request.content");

if (!requestBody) {
    throw new Error("Request body is empty");
}

var payload = JSON.parse(requestBody);

function getText(content) {
    if (typeof content === "string") {
        return content;
    }

    if (Array.isArray(content)) {
        var result = [];

        for (var i = 0; i < content.length; i++) {
            var item = content[i];

            if (item.type === "text" && item.text) {
                result.push(item.text);
            } else {
                throw new Error(
                    "Unsupported message content type: " + item.type
                );
            }
        }

        return result.join("\n");
    }

    if (content === null || content === undefined) {
        return "";
    }

    throw new Error("Unsupported message content format");
}

var systemMessages = [];
var bedrockMessages = [];

if (!Array.isArray(payload.messages)) {
    throw new Error("messages must be an array");
}

for (var j = 0; j < payload.messages.length; j++) {
    var message = payload.messages[j];

    var role = message.role;
    var text = getText(message.content);

    if (role === "system" || role === "developer") {
        systemMessages.push({
            text: text
        });
    } else if (role === "user" || role === "assistant") {

        // Bedrock Converse supports user and assistant roles.
        // Merge consecutive messages with the same role.

        var lastMessage = bedrockMessages.length > 0
            ? bedrockMessages[bedrockMessages.length - 1]
            : null;

        if (lastMessage && lastMessage.role === role) {
            lastMessage.content.push({
                text: text
            });
        } else {
            bedrockMessages.push({
                role: role,
                content: [
                    {
                        text: text
                    }
                ]
            });
        }

    } else {
        throw new Error("Unsupported message role: " + role);
    }
}

var bedrockPayload = {
    messages: bedrockMessages
};

// Bedrock Converse accepts system prompts separately.
if (systemMessages.length > 0) {
    bedrockPayload.system = systemMessages;
}

// OpenAI generation parameters -> Bedrock inferenceConfig
var inferenceConfig = {};

if (payload.temperature !== undefined) {
    inferenceConfig.temperature = payload.temperature;
}

if (payload.max_tokens !== undefined) {
    inferenceConfig.maxTokens = payload.max_tokens;
} else if (payload.max_completion_tokens !== undefined) {
    inferenceConfig.maxTokens = payload.max_completion_tokens;
}

if (payload.top_p !== undefined) {
    inferenceConfig.topP = payload.top_p;
}

if (payload.stop !== undefined) {
    if (typeof payload.stop === "string") {
        inferenceConfig.stopSequences = [payload.stop];
    } else if (Array.isArray(payload.stop)) {
        inferenceConfig.stopSequences = payload.stop;
    }
}

if (Object.keys(inferenceConfig).length > 0) {
    bedrockPayload.inferenceConfig = inferenceConfig;
}

// Replace request body with Bedrock Converse payload.
context.setVariable(
    "request.content",
    JSON.stringify(bedrockPayload)
);