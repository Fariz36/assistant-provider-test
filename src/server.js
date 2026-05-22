import http from 'node:http';
import 'dotenv/config';

const PORT = Number(process.env.PORT || 8787);
const FRONTEND_API_TOKEN = 'this-is-test-secret-api-token';
const GEMINI_MODEL = 'gemini-2.5-flash';

const ingestedDocuments = new Map();

const sendJson = (res, statusCode, body) => {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
  });
  res.end(JSON.stringify(body));
};

const readJson = async (req) => {
  const chunks = [];

  for await (const chunk of req) {
    chunks.push(chunk);
  }

  if (chunks.length === 0) return {};

  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};

const requireAuth = (req, res) => {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : auth;

  if (token !== FRONTEND_API_TOKEN) {
    sendJson(res, 401, { error: 'Unauthorized' });
    return false;
  }

  return true;
};

const toGeminiContents = (messages) => {
  return messages
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .map((message) => ({
      parts: [{ text: String(message.content || '') }],
      role: message.role === 'assistant' ? 'model' : 'user',
    }));
};

const getSystemInstruction = (messages, ingestionIds = []) => {
  const systemMessages = messages
    .filter((message) => message.role === 'system')
    .map((message) => String(message.content || ''));

  const ingestionContext = ingestionIds
    .map((id) => ingestedDocuments.get(id))
    .filter(Boolean)
    .map((doc) => `Document: ${doc.title}\n${doc.text}`)
    .join('\n\n---\n\n');

  return [...systemMessages, ingestionContext && `Use this ingested context when relevant:\n${ingestionContext}`]
    .filter(Boolean)
    .join('\n\n');
};

const callGemini = async ({ messages, ingestionIds = [] }) => {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not set');
  }

  const systemInstruction = getSystemInstruction(messages, ingestionIds);
  const body = {
    contents: toGeminiContents(messages),
    generationConfig: {
      temperature: 0.7,
    },
    ...(systemInstruction
      ? {
          systemInstruction: {
            parts: [{ text: systemInstruction }],
          },
        }
      : {}),
  };

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      body: JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
      },
      method: 'POST',
    },
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini API returned ${response.status}: ${errorText}`);
  }

  const data = await response.json();
  const answer =
    data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim() || '';

  return answer;
};

const handleChat = async (req, res) => {
  if (!requireAuth(req, res)) return;

  try {
    const body = await readJson(req);
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const ingestionIds = Array.isArray(body.metadata?.ingestionIds) ? body.metadata.ingestionIds : [];

    if (messages.length === 0) {
      sendJson(res, 400, { error: 'messages is required' });
      return;
    }

    const answer = await callGemini({ ingestionIds, messages });

    sendJson(res, 200, { answer });
  } catch (error) {
    console.error('[chat] error:', error);
    sendJson(res, 500, { error: error instanceof Error ? error.message : 'Internal server error' });
  }
};

const handleTitle = async (req, res) => {
  if (!requireAuth(req, res)) return;

  try {
    const body = await readJson(req);
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const firstUserMessage = messages.find((message) => message.role === 'user')?.content || '';

    const title = await callGemini({
      messages: [
        {
          content: `Create a short chat title, maximum 6 words. Return only the title. User message: ${firstUserMessage}`,
          role: 'user',
        },
      ],
    });

    sendJson(res, 200, { title: title.replace(/^['"]|['"]$/g, '') });
  } catch (error) {
    console.error('[title] error:', error);
    sendJson(res, 500, { error: error instanceof Error ? error.message : 'Internal server error' });
  }
};

const handleIngest = async (req, res) => {
  if (!requireAuth(req, res)) return;

  try {
    const body = await readJson(req);
    const title = String(body.title || 'Untitled document');
    const text = String(body.text || '');

    if (!text.trim()) {
      sendJson(res, 400, { error: 'text is required' });
      return;
    }

    const documentId = body.documentId ? String(body.documentId) : `doc_${Date.now()}`;
    ingestedDocuments.set(documentId, {
      createdAt: new Date().toISOString(),
      text,
      title,
    });

    sendJson(res, 200, {
      documentId,
      status: 'ingested',
    });
  } catch (error) {
    console.error('[ingest] error:', error);
    sendJson(res, 500, { error: error instanceof Error ? error.message : 'Internal server error' });
  }
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/chat') {
    await handleChat(req, res);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/title') {
    await handleTitle(req, res);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/ingest') {
    await handleIngest(req, res);
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(`Gemini assistant test backend listening on http://localhost:${PORT}`);
});
