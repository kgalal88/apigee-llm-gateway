var responseBody = context.getVariable("response.content");

if (responseBody) {
    var response = JSON.parse(responseBody);

    response.provider = context.getVariable("provider");

    if (!response.provider) {    
      response.provider = requestBody.provider;
    }

    context.setVariable(
        "response.content",
        JSON.stringify(response)
    );
}