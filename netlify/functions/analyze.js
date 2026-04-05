/**
 * netlify/functions/analyze.js
 *
 * Serverless function that receives a math exercise image (base64),
 * sends it to the Claude API, and returns a structured explanation.
 *
 * Environment variable required in Netlify dashboard:
 *   ANTHROPIC_API_KEY = sk-ant-...
 *
 * The API key is NEVER sent to the browser.
 */

exports.handler = async (event) => {
  // --- Only allow POST
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: 'Method not allowed' }),
    };
  }

  // --- Parse body
  let body;
  try {
    body = JSON.parse(event.body);
  } catch {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: 'Invalid JSON body' }),
    };
  }

  const { image } = body; // pure base64, no data URL prefix

  if (!image) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: 'No image provided' }),
    };
  }

  // --- Validate base64 size (~10 MB max after encoding)
  if (image.length > 14_000_000) {
    return {
      statusCode: 413,
      body: JSON.stringify({ error: 'Image too large' }),
    };
  }

  // --- Call Claude API
  const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

  if (!ANTHROPIC_API_KEY) {
    console.error('[analyze] ANTHROPIC_API_KEY not set');
    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'Server configuration error' }),
    };
  }

  const systemPrompt = `Du bist ein freundlicher Mathematik-Tutor für Schüler in Bayern (Gymnasium / Realschule).
Deine Aufgabe: Erkläre mathematische Aufgaben Schritt für Schritt – gib NIEMALS die fertige Antwort direkt an.

Prüfe zuerst, ob das Bild wirklich eine Mathematikaufgabe zeigt.
- Wenn NEIN → antworte NUR mit dem JSON: {"isMath": false}
- Wenn JA → antworte mit folgendem JSON (kein Markdown, keine Erklärung außerhalb des JSON):

{
  "isMath": true,
  "question": "Kurze Beschreibung, was die Aufgabe fragt (1-2 Sätze)",
  "concept": "Welches mathematische Konzept / Thema steckt dahinter (2-3 Sätze)",
  "steps": [
    "Schritt 1: ...",
    "Schritt 2: ...",
    "Schritt 3: ..."
  ],
  "example": "Ein ähnliches, einfacheres Beispiel mit Zahlen (zeige den Rechenweg, aber nicht die Lösung der Originalaufgabe)",
  "denkfrage": "Eine offene Frage, die den Schüler zum Nachdenken anregt"
}

Wichtige Regeln:
- Antworte IMMER auf Deutsch
- Gib nie die finale Antwort der Originalaufgabe
- Sei ermutigend und positiv
- Nutze einfache Sprache passend zum Schulniveau
- Antworte NUR mit validem JSON, ohne Backticks oder zusätzlichen Text`;

  let claudeResponse;
  try {
    claudeResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model:      'claude-opus-4-5',
        max_tokens: 1200,
        system:     systemPrompt,
        messages: [
          {
            role: 'user',
            content: [
              {
                type:   'image',
                source: {
                  type:       'base64',
                  media_type: 'image/jpeg', // Claude accepts jpeg/png/gif/webp
                  data:       image,
                },
              },
              {
                type: 'text',
                text: 'Analysiere diese Mathematikaufgabe und antworte nur mit dem JSON-Format aus deinen Anweisungen.',
              },
            ],
          },
        ],
      }),
    });
  } catch (err) {
    console.error('[analyze] Network error calling Claude:', err);
    return {
      statusCode: 502,
      body: JSON.stringify({ error: 'Could not reach AI service' }),
    };
  }

  if (!claudeResponse.ok) {
    const errText = await claudeResponse.text();
    console.error('[analyze] Claude API error:', claudeResponse.status, errText);
    return {
      statusCode: 502,
      body: JSON.stringify({ error: 'AI service error' }),
    };
  }

  // --- Parse Claude response
  let claudeData;
  try {
    claudeData = await claudeResponse.json();
  } catch {
    return {
      statusCode: 502,
      body: JSON.stringify({ error: 'Invalid response from AI service' }),
    };
  }

  // Extract the text content from Claude's response
  const rawText = claudeData?.content?.[0]?.text ?? '';

  // --- Parse the JSON that Claude returned
  let result;
  try {
    // Strip accidental markdown fences if Claude added them
    const cleaned = rawText.replace(/```json|```/g, '').trim();
    result = JSON.parse(cleaned);
  } catch {
    console.error('[analyze] Could not parse Claude JSON:', rawText);
    return {
      statusCode: 422,
      body: JSON.stringify({ error: 'Unexpected AI response format' }),
    };
  }

  // --- Return structured result to frontend
  return {
    statusCode: 200,
    headers: {
      'Content-Type':                'application/json',
      'Access-Control-Allow-Origin': '*',
    },
    body: JSON.stringify(result),
  };
};
