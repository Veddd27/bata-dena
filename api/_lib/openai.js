// One Chat Completions call with Structured Outputs and a hard timeout, shared by /api/parse and
// /api/narrate. Vercel doesn't turn files under a leading "_" into endpoints, so this stays a
// helper. The key is passed in by the caller (read from process.env there), never stored here.

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const TIMEOUT_MS = 6000;
const MAX_OUTPUT_TOKENS = 400;

/**
 * Returns the model's JSON text, or throws on timeout, HTTP error, refusal or truncation.
 * @param {object[]} messages
 * @param {{ apiKey: string, model: string, schema: object, fetchImpl?: typeof fetch, temperature?: number }} options
 */
const callModel = async (messages, { apiKey, model, schema, fetchImpl = fetch, temperature = 0 }) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(OPENAI_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature,
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        response_format: { type: "json_schema", json_schema: schema },
        messages,
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`OpenAI HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
    const choice = (await response.json()).choices?.[0];
    // A refusal is a valid answer in Structured Outputs, but it carries no content we can use.
    if (choice?.message?.refusal) throw new Error(`model refused: ${choice.message.refusal}`);
    if (choice?.finish_reason === "length") throw new Error("model hit the output token limit");
    return choice?.message?.content ?? "";
  } finally {
    clearTimeout(timer);
  }
};

/** Vercel may hand over the body already parsed, or as a string. */
const readBody = (req) => {
  if (typeof req.body !== "string") return req.body;
  try {
    return JSON.parse(req.body);
  } catch {
    return null;
  }
};

export { MAX_OUTPUT_TOKENS, TIMEOUT_MS, callModel, readBody };
