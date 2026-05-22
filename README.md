# Assistant Test Gemini Backend

This is a minimal backend service that can be registered as a KalbeGPT custom provider. It calls Gemini `2.5 Flash` through the Google Generative Language API.

## Run

```bash
cp .env.example .env
# Fill GEMINI_API_KEY in .env or export it in your shell.
npm start
```

If you do not use an `.env` loader, export the variables manually:

```bash
set GEMINI_API_KEY=your-gemini-api-key
set PORT=8787
npm start
```

PowerShell:

```powershell
$env:GEMINI_API_KEY="your-gemini-api-key"
$env:PORT="8787"
npm start
```

## Endpoints

```text
GET  /health
POST /chat
POST /title
POST /ingest
```

The frontend-to-backend auth token is hardcoded for testing:

```text
<auth_secret>
```

Send it as:

```text
Authorization: Bearer <auth_secret>
```

## Register In KalbeGPT Admin

Use these values in the custom provider form:

```text
Provider ID: test-gemini
Display Name: Test Gemini 2.5 Flash
Model ID: gemini-2.5-flash
Model Display Name: Gemini 2.5 Flash
Base URL: http://localhost:8787
Chat Endpoint: /chat
Title Endpoint: /title
Supports Ingestion: true
Ingestion Endpoint: /ingest
Auth Type: bearer
Auth Secret Ref: TEST_GEMINI_BACKEND_TOKEN
```

Set this env var in the KalbeGPT frontend/backend runtime:

```text
TEST_GEMINI_BACKEND_TOKEN=<auth_secret> (matching the one hard-coded in the assistant)
```

## Chat Contract

KalbeGPT sends:

```json
{
  "model": "gemini-2.5-flash",
  "messages": [
    {
      "role": "user",
      "content": "Hello"
    }
  ],
  "stream": true,
  "metadata": {
    "providerId": "test-gemini",
    "userId": "user-id"
  }
}
```

This backend returns:

```json
{
  "answer": "Hello, how can I help?"
}
```

KalbeGPT converts that JSON answer into the frontend streaming format.

## Title Contract

Request:

```json
{
  "model": "gemini-2.5-flash",
  "messages": [
    {
      "role": "user",
      "content": "Explain sales performance Q1"
    }
  ]
}
```

Response:

```json
{
  "title": "Q1 Sales Performance"
}
```

KalbeGPT stores `titleEndpoint` in the provider registry, but title generation is not wired yet in the current frontend implementation.

## Ingestion Approach

This sample implements a simple in-memory `/ingest` endpoint for demonstration only.

Request:

```json
{
  "documentId": "optional-id",
  "title": "Product SOP",
  "text": "Document text to use during chat"
}
```

Response:

```json
{
  "documentId": "doc_123",
  "status": "ingested"
}
```

Then `/chat` can receive ingestion IDs in metadata:

```json
{
  "metadata": {
    "ingestionIds": ["doc_123"]
  }
}
```

For production, ingestion should not stay in memory. Recommended production flow:

- Accept files, URLs, or raw text.
- Extract text server-side.
- Chunk long documents.
- Store chunks in a durable database or vector store.
- Return stable `documentId` or `collectionId` values.
- During chat, retrieve relevant chunks and pass them as context to the model.
- Enforce access control so users can only use documents they are allowed to access.
- Define retention/deletion rules for sensitive documents.

For the current KalbeGPT custom provider MVP, ingestion metadata is stored in the provider registry but generic frontend ingestion is not wired yet. Treat `/ingest` here as a contract example and backend proof of concept.
