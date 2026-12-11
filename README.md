# Apigee LLM Gateway

`LLMGateway` is an Apigee API proxy that exposes an OpenAI-compatible `/llmgateway` chat-completions endpoint and routes requests to Google Vertex AI, AWS Bedrock, or NVIDIA NIM.

## Supported providers

| Provider value | Target endpoint | Provider API |
|---|---|---|
| `vertex` | Vertex AI | Google Vertex OpenAI-compatible chat completions |
| `bedrock` | AWS Bedrock | Bedrock Converse API |
| `nvidianim` | NVIDIA NIM | NVIDIA OpenAI-compatible chat completions |

## Request format

Send a JSON chat-completions request with an additional `provider` field:

```json
{
  "provider": "<vertex|bedrock|nvidianim>",
  "model": "<provider-model-id>",
  "messages": [
    {
      "role": "system",
      "content": "<system prompt>"
    },
    {
      "role": "user",
      "content": "<user prompt>"
    }
  ],
  "temperature": 0.2,
  "max_tokens": 1024
}
```

Include the consumer API key:

```text
x-api-key: <APIGEE_API_KEY>
```

Example request:

```bash
curl --request POST \
  --url "https://<APIGEE_HOST>/llmgateway" \
  --header "x-api-key: <APIGEE_API_KEY>" \
  --header "Content-Type: application/json" \
  --data @request.json
```

The provider field is routing metadata and is removed from requests sent to Vertex AI and NVIDIA NIM.

### Vertex AI sample

```json
{
  "provider": "vertex",
  "model": "google/gemini-3.8-flash",
  "messages": [
    {
      "role": "system",
      "content": "You are a technical recruiter. Analyze and summarize candidate CVs and resumes shared by the user. Extract and evaluate technical competencies, work history, key achievements, and role suitability. Provide structured summaries highlighting candidate strengths, potential skill gaps, and suggested follow-up interview questions."
    },
    {
      "role": "user",
      "content": "Candidate CV:\nSenior Backend Engineer, 6 years Go and Kubernetes, distributed microservices on GCP. Led migration to gRPC reducing p99 latency by 35%."
    }
  ],
  "temperature": 0.2,
  "max_tokens": 1024
}
```

### AWS Bedrock sample

```json
{
  "provider": "bedrock",
  "model": "eu.amazon.nova-pro-v1:0",
  "messages": [
    {
      "role": "system",
      "content": "You are a technical recruiter. Analyze and summarize candidate CVs and resumes shared by the user. Extract and evaluate technical competencies, work history, key achievements, and role suitability. Provide structured summaries highlighting candidate strengths, potential skill gaps, and suggested follow-up interview questions."
    },
    {
      "role": "user",
      "content": "Candidate CV:\nSenior Backend Engineer, 6 years Go and Kubernetes, distributed microservices on GCP. Led migration to gRPC reducing p99 latency by 35%."
    }
  ],
  "temperature": 0.3,
  "max_tokens": 2048
}
```

The gateway converts this OpenAI-style payload into Bedrock Converse format before forwarding it.

### NVIDIA NIM sample

```json
{
  "provider": "nvidianim",
  "model": "meta/llama-3.1-70b-instruct",
  "messages": [
    {
      "role": "system",
      "content": "You are a technical recruiter. Analyze and summarize candidate CVs and resumes shared by the user. Extract and evaluate technical competencies, work history, key achievements, and role suitability. Provide structured summaries highlighting candidate strengths, potential skill gaps, and suggested follow-up interview questions."
    },
    {
      "role": "user",
      "content": "Candidate CV:\nSenior Backend Engineer, 6 years Go and Kubernetes, distributed microservices on GCP. Led migration to gRPC reducing p99 latency by 35%."
    }
  ],
  "temperature": 0.2,
  "max_tokens": 1024
}
```

## Request flow

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Apigee X LLMGateway
    participant V as GCP VertexAI
    participant B as AWS Bedrock 
    participant N as NVIDIA NIM

    C->>A: POST /llmgateway with x-api-key
    A->>A: Enforce quota and spike arrest
    A->>A: Verify API key and TechnicalRecruiter app
    A->>A: Extract provider and model
    A->>A: Remove provider from request

    alt provider = vertex
        A->>V: Forward OpenAI-compatible request
        V-->>A: Chat completion response
        A->>A: Add provider to successful response
    else provider = bedrock
        A->>A: Load bedrock-api-key from aws-bedrock-kvm
        A->>A: Convert OpenAI request to Bedrock Converse
        A->>B: Invoke Bedrock model
        B-->>A: Bedrock Converse response
        A->>A: Convert response to OpenAI format
    else provider = nvidianim
        A->>A: Load nvidianim-api-key from nvidia-nim-kvm
        A->>N: Forward OpenAI-compatible request
        N-->>A: Chat completion response
        A->>A: Add provider to successful response
    end

    A-->>C: Chat completion JSON
```

The client sends an HTTP POST request to `/llmgateway` with the gateway API key in `x-api-key` and a JSON payload containing `provider`, `model`, and `messages`.

At the proxy endpoint, Apigee processes the request in the following order:

1. `Qu-RateLimit` applies a distributed quota of 2 requests per minute, using the `client_id` request header as the quota identifier.
2. `SA-Throttle` performs a 30 requests-per-minute spike-arrest check to smooth sudden traffic bursts.
3. `VerifyClientKey` verifies the key supplied in `x-api-key`.
4. `RF-WrongApp` rejects the request with HTTP 401 when the key is not associated with the `TechnicalRecruiter` developer app.
5. `EV-ExtractProvider` reads `provider` and `model` from the JSON body and stores them as flow variables.
6. `RemoveProviderFromRequest` deletes the routing-only `provider` field before the payload is forwarded to a model provider.

The proxy then evaluates the extracted provider value:

1. The proxy routes to the matching target:

   - `provider = "vertex"`
   - `provider = "bedrock"`
   - `provider = "nvidianim"`

- **Vertex AI:** `provider = "vertex"` selects `VertexTarget`. A Google Cloud access token is added using the Vertex service-account configuration and the request is sent to the configured Vertex OpenAI-compatible chat-completions endpoint. The response is treated as OpenAI-compatible and the selected provider is added by `AddProviderToResponse` when the response status is successful.
- **AWS Bedrock:** `provider = "bedrock"` selects `BedrockTarget`. Apigee retrieves the Bedrock credential from the `aws-bedrock-kvm` environment key-value map and converts the OpenAI-style payload into Bedrock Converse format. System and developer messages become Bedrock system content, while user and assistant messages become conversation messages. Generation fields such as temperature and token limits are mapped to Bedrock inference settings. Apigee constructs a dynamic model URL and converts the successful Bedrock response back into an OpenAI-style `chat.completion`, including text, finish reason, model, provider, and token usage.
- **NVIDIA NIM:** `provider = "nvidianim"` selects `NvidiaNimTarget`. Apigee retrieves the NVIDIA API key from the `nvidia-nim-kvm` environment key-value map, sends the remaining OpenAI-compatible payload to the NVIDIA chat-completions endpoint, and adds the provider field to successful responses.

Finally, Apigee returns the provider response to the client as JSON. Provider transformations ensure that clients receive a consistent chat-completion-style response shape even though the upstream APIs use different native formats.

## Bedrock conversion

The Bedrock target converts OpenAI-style messages into the AWS Bedrock Converse format:

- `system` and `developer` messages become Bedrock system content.
- `user` and `assistant` messages become Bedrock conversation messages.
- Consecutive messages with the same role are merged.
- `temperature`, `top_p`, `stop`, `max_tokens`, and `max_completion_tokens` are mapped to Bedrock inference settings.
- Bedrock responses are converted back into an OpenAI-style `chat.completion`.

The Bedrock target constructs a dynamic URL using the requested model:

```text
https://bedrock-runtime.eu-north-1.amazonaws.com/model/<model>/converse
```

## Apigee configuration

### Environment key-value maps

Create these environment KVM entries before deploying:

| KVM | Key | Purpose |
|---|---|---|
| `aws-bedrock-kvm` | `bedrock-api-key` | AWS credential or gateway value used by the Bedrock target |
| `nvidia-nim-kvm` | `nvidianim-api-key` | NVIDIA NIM API key |

The workspace policies expect KVM values to be available in the target environment.

### Vertex AI

The Vertex target uses Apigee's `GoogleAccessToken` authentication with:

- Google Cloud scope: `https://www.googleapis.com/auth/cloud-platform`
- Vertex project, location, and endpoint defined in `VertexTarget.xml`

For the configured project and service account, grant:

- `roles/aiplatform.user` to the Apigee Vertex proxy service account.
- `roles/iam.serviceAccountTokenCreator` to the Apigee service agent.
- `roles/iam.serviceAccountUser` to users who deploy or attach the service account.

## Repository layout

```text
apiproxy/
  LLMGateway.xml                 # Proxy manifest
  proxies/default.xml            # Proxy flow and provider routing
  targets/                       # Vertex, Bedrock, and NVIDIA targets
  policies/                      # Apigee policies
  resources/jsc/                 # Request/response transformations
```

## Deploy

Bundle the `apiproxy` directory using the standard Apigee proxy bundle format, then deploy it through Apigee UI, Apigee CLI tooling, or the Apigee management API.

The deployment must include:

- The `TechnicalRecruiter` developer app.
- An API product containing the `LLMGateway` proxy.
- A consumer API key accepted by `VerifyClientKey`.
- The AWS and NVIDIA environment KVM entries.
- Google Cloud IAM permissions for the Vertex target.

## Demo

# GCP VertexAI
<img width="1100" height="693" alt="image" src="https://github.com/user-attachments/assets/002d320d-5d5b-405a-a37d-c8b9d717cd24" />

# AWS Bedrock
<img width="1100" height="584" alt="image" src="https://github.com/user-attachments/assets/cd05bfef-39e5-4e38-99df-0971f28f30d9" />

# Nvidia NIM
<img width="1100" height="694" alt="image" src="https://github.com/user-attachments/assets/50bff4ce-e812-4645-834b-399d2e5975a7" />

## Related Medium Article
https://medium.com/@khalid.mtwaly/one-api-three-model-providers-building-a-multi-provider-llm-gateway-with-apigee-x-292175f282c1

## Author
https://www.linkedin.com/in/khalidgalal

