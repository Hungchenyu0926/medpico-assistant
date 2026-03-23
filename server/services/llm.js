const { fetchJson } = require("./utils");

const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-1.5-flash";


async function callOpenAI(prompt) {
  if (!process.env.OPENAI_API_KEY) return null;
  try {
    const payload = {
      model: OPENAI_MODEL,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.3,
    };
    const response = await fetchJson("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });
    const text = response.choices?.[0]?.message?.content || "";
    return text || null;
  } catch (err) {
    console.error("OpenAI API error:", err.message);
    return null;
  }
}

async function callGemini(prompt) {
  if (!process.env.GEMINI_API_KEY) return null;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const payload = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
  };
  const response = await fetchJson(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = response.candidates?.[0]?.content?.parts?.[0]?.text || "";
  return text || null;
}

async function translateText(text, target = "zh-TW") {
  const prompt = `請將以下摘要翻譯成 ${target}，保留醫學專有名詞：\n\n${text}`;
  if (process.env.TRANSLATE_PROVIDER === "openai") {
    return (await callOpenAI(prompt)) || "";
  }
  const gemini = await callGemini(prompt);
  if (gemini) return gemini;
  const openai = await callOpenAI(prompt);
  return openai || "";
}

async function llmReflection(context) {
  const prompt = `你是醫療研究助理。請根據以下資訊產生簡潔的 LLM 反思（Reflection），指出檢索策略是否符合 PICO、可能的偏差與改進點：\n\n${context}`;
  const [gpt, gemini] = await Promise.all([callOpenAI(prompt), callGemini(prompt)]);
  const merged = [gpt ? `GPT:\n${gpt}` : "", gemini ? `Gemini:\n${gemini}` : ""]
    .filter(Boolean)
    .join("\n\n");
  return {
    gpt,
    gemini,
    reflection: merged || "未設定 LLM 金鑰，請先設定 OPENAI_API_KEY 或 GEMINI_API_KEY。",
  };
}

module.exports = {
  callOpenAI,
  callGemini,
  translateText,
  llmReflection,
};
