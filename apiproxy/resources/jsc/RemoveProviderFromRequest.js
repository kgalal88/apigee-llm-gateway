var requestBody = context.getVariable("request.content");

if (requestBody) {
    var payload = JSON.parse(requestBody);

    delete payload.provider;

    context.setVariable(
        "request.content",
        JSON.stringify(payload)
    );
}