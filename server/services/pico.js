const { normalizeText } = require("./utils");
const { callOpenAI, callGemini } = require("./llm");
const { generateTextWords, getDefaultComparisonWords } = require("./textwords");
const { suggestMeshForPico } = require("./mesh");

const CJK_REGEX = /[\u4e00-\u9fff]/;

function hasCjk(text) {
  return CJK_REGEX.test(text || "");
}

function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  const lowered = String(value).trim().toLowerCase();
  return ["1", "true", "yes", "on"].includes(lowered);
}

function shouldUseLlm() {
  const setting = String(process.env.PICO_LLM || "auto").trim().toLowerCase();
  const hasKey = Boolean(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY);
  if (["off", "false", "0", "no"].includes(setting)) return false;
  if (["on", "true", "1", "yes"].includes(setting)) return hasKey;
  return hasKey;
}

function pickProvider() {
  const provider = String(process.env.PICO_LLM_PROVIDER || "auto").trim().toLowerCase();
  if (provider === "openai") return process.env.OPENAI_API_KEY ? "openai" : "none";
  if (provider === "gemini") return process.env.GEMINI_API_KEY ? "gemini" : "none";
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.OPENAI_API_KEY) return "openai";
  return "none";
}

async function callPreferredLlm(prompt) {
  const provider = pickProvider();
  if (provider === "gemini") {
    const gemini = await callGemini(prompt);
    if (gemini) return gemini;
    return (await callOpenAI(prompt)) || null;
  }
  if (provider === "openai") {
    const openai = await callOpenAI(prompt);
    if (openai) return openai;
    return (await callGemini(prompt)) || null;
  }
  return null;
}

function cleanField(value, maxLen = 120) {
  if (!value) return "";
  const cleaned = String(value).replace(/\s+/g, " ").replace(/^[-–—:\s]+/, "").trim();
  if (cleaned.length > maxLen) return cleaned.slice(0, maxLen).trim();
  return cleaned;
}

function parseJsonObject(text) {
  if (!text) return null;
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  const raw = match[0];
  try {
    return JSON.parse(raw);
  } catch (err) {
    const cleaned = raw.replace(/,\s*}/g, "}").replace(/,\s*]/g, "]");
    try {
      return JSON.parse(cleaned);
    } catch (err2) {
      return null;
    }
  }
}

async function draftPicoHeuristic(question = "") {
  const trimmed = question.trim();
  const lower = trimmed.toLowerCase();
  const vsMatch = trimmed.split(/\s+vs\s+|\s+versus\s+|相比|對照/);
  let intervention = "Intervention";
  let comparison = "Standard care or placebo";
  if (vsMatch.length > 1) {
    intervention = vsMatch[0].slice(0, 40).trim();
    comparison = vsMatch[1].slice(0, 40).trim();
  }

  let population = "Target population";
  const zhPop = trimmed.match(/(在|對於|針對)([^，。,.]{2,30})/);
  const enPop = trimmed.match(/in ([a-zA-Z\s]{3,40})/i);
  if (zhPop && zhPop[2]) population = zhPop[2].trim();
  else if (enPop && enPop[1]) population = enPop[1].trim();

  let outcome = "Primary outcome";
  if (lower.includes("mortality") || trimmed.includes("死亡")) outcome = "Mortality";
  if (lower.includes("quality of life") || trimmed.includes("生活品質")) outcome = "Quality of life";

  let time = "Follow-up 6-12 months";
  const timeMatch = trimmed.match(/(\d+\s*(週|月|年|week|month|year))/i);
  if (timeMatch && timeMatch[1]) time = timeMatch[1];

  const pico = {
    question: trimmed,
    P: population,
    I: intervention,
    C: comparison,
    O: outcome,
    T: time,
  };

  // 確保 fallback 的所有欄位也是英文
  const fieldsToCheck = ["P", "I", "C", "O", "T"];
  for (const key of fieldsToCheck) {
    if (pico[key] && hasCjk(pico[key])) {
      const translated = await translateToEnglish(pico[key]);
      if (translated) pico[key] = cleanField(translated);
    }
  }

  return pico;
}

async function translateToEnglish(text) {
  if (!text) return "";
  const prompt = `請將以下繁體中文臨床問題翻譯成精簡英文，保留醫學專有名詞，只輸出翻譯結果：\n\n${text}`;
  const result = await callPreferredLlm(prompt);
  if (!result) return "";
  return result.trim().split("\n")[0];
}

async function draftPico(question = "") {
  const trimmed = question.trim();
  const fallback = await draftPicoHeuristic(trimmed);
  if (!trimmed) return fallback;
  if (!shouldUseLlm()) return fallback;

  let questionEn = trimmed;
  const allowTranslate = toBool(process.env.PICO_TRANSLATE_TO_EN, true);
  if (allowTranslate && hasCjk(trimmed)) {
    const translated = await translateToEnglish(trimmed);
    if (translated) questionEn = translated;
  }

  const prompt = `You are a clinical research assistant. Extract PICO-T from the clinical question.
Return ONLY JSON in this exact shape: {"P":"","I":"","C":"","O":"","T":""}
CRITICAL: ALL fields MUST be in English only. If the question contains Chinese, translate to English.
Use concise English noun phrases. Leave empty strings if information is missing.
Question (original): ${trimmed}
Question (English): ${questionEn}`;

  const response = await callPreferredLlm(prompt);
  const parsed = parseJsonObject(response || "");
  if (!parsed || typeof parsed !== "object") return fallback;

  const pico = {
    question: trimmed,
    P: cleanField(parsed.P),
    I: cleanField(parsed.I),
    C: cleanField(parsed.C),
    O: cleanField(parsed.O),
    T: cleanField(parsed.T),
  };

  // 確保所有欄位都是英文，如果檢測到中文則翻譯
  const fieldsToTranslate = ["P", "I", "C", "O", "T"];
  for (const key of fieldsToTranslate) {
    if (pico[key] && hasCjk(pico[key])) {
      const translated = await translateToEnglish(pico[key]);
      if (translated) pico[key] = cleanField(translated);
    }
  }

  const merged = { ...fallback };
  ["P", "I", "C", "O", "T"].forEach((key) => {
    if (pico[key]) merged[key] = pico[key];
  });
  merged.question = trimmed;

  // 再次確保 merged 結果中所有欄位都是英文
  for (const key of fieldsToTranslate) {
    if (merged[key] && hasCjk(merged[key])) {
      const translated = await translateToEnglish(merged[key]);
      if (translated) merged[key] = cleanField(translated);
    }
  }

  return merged;
}

function picoToText(pico) {
  return [pico.P, pico.I, pico.C, pico.O, pico.T].filter(Boolean).join(" ");
}

function buildKeywordString(pico, meshTerms = []) {
  const parts = [];
  if (pico.P) parts.push(`(${pico.P})`);
  if (pico.I) parts.push(`(${pico.I})`);
  if (pico.C) parts.push(`(${pico.C})`);
  if (pico.O) parts.push(`(${pico.O})`);
  if (pico.T) parts.push(`(${pico.T})`);
  if (meshTerms.length) {
    parts.push(`(${meshTerms.map((m) => `"${m}"[MeSH]`).join(" OR ")})`);
  }
  return parts.join(" AND ");
}

function normalizePico(pico) {
  return {
    question: pico.question || "",
    P: normalizeText(pico.P || ""),
    I: normalizeText(pico.I || ""),
    C: normalizeText(pico.C || ""),
    O: normalizeText(pico.O || ""),
    T: normalizeText(pico.T || ""),
  };
}

/**
 * Generate complete search strategy with MeSH terms and text words
 * @param {Object} pico - PICO object with P, I, C, O, T fields
 * @returns {Promise<Object>} Search strategy with meshTerms, textWords, and steps
 */
async function generateSearchStrategy(pico) {
  const fields = ["P", "I", "C", "O", "T"];
  const strategy = {};
  const steps = [];
  let stepCounter = 1;

  // Generate MeSH terms and text words for each PICO field
  for (const field of fields) {
    const value = pico[field] || "";

    // Initialize field strategy
    strategy[field] = {
      meshTerms: [],
      textWords: [],
    };

    if (!value || !value.trim()) {
      // Special case: provide default comparison words for C field
      if (field === "C") {
        strategy[field].textWords = getDefaultComparisonWords();
      }
      continue;
    }

    // Generate MeSH terms (use existing function)
    try {
      const meshTerms = await suggestMeshForPico(field, value);
      strategy[field].meshTerms = meshTerms.slice(0, 6); // Limit to 6 MeSH terms
    } catch (err) {
      console.error(`Failed to generate MeSH terms for ${field}:`, err.message);
    }

    // Generate text words (keywords with wildcards)
    try {
      const textWords = await generateTextWords(value, field);
      strategy[field].textWords = textWords;
    } catch (err) {
      console.error(`Failed to generate text words for ${field}:`, err.message);
    }
  }

  // Generate search steps
  const fieldSteps = {};

  for (const field of fields) {
    const { meshTerms, textWords } = strategy[field];

    if (meshTerms.length === 0 && textWords.length === 0) continue;

    const parts = [];

    // Add MeSH terms
    if (meshTerms.length > 0) {
      const meshQuery = meshTerms.map((term) => `"${term}"[Mesh]`).join(" OR ");
      parts.push(meshQuery);
    }

    // Add text words
    if (textWords.length > 0) {
      const textQuery = textWords.map((word) => `${word}[tiab]`).join(" OR ");
      parts.push(textQuery);
    }

    if (parts.length > 0) {
      const query = parts.length === 1 ? parts[0] : `(${parts.join(" OR ")})`;
      steps.push({
        id: `#${stepCounter}`,
        field,
        query,
      });
      fieldSteps[field] = `#${stepCounter}`;
      stepCounter++;
    }
  }

  // Generate combination steps with full queries
  const activeFields = Object.keys(fieldSteps);
  const stepQueries = {}; // Map step IDs to their full queries

  // Store all field step queries
  steps.forEach(step => {
    stepQueries[step.id] = step.query;
  });

  if (activeFields.length >= 2) {
    // Combine P and I if both exist
    if (fieldSteps.P && fieldSteps.I) {
      const pQuery = stepQueries[fieldSteps.P];
      const iQuery = stepQueries[fieldSteps.I];
      const piFullQuery = `(${pQuery}) AND (${iQuery})`;

      steps.push({
        id: `#${stepCounter}`,
        field: "P+I",
        query: `${fieldSteps.P} AND ${fieldSteps.I}`,
        expandedQuery: piFullQuery,
      });
      const piStepId = `#${stepCounter}`;
      stepQueries[piStepId] = piFullQuery;
      stepCounter++;

      // Add other fields
      const combineParts = [piFullQuery];

      if (fieldSteps.C) {
        combineParts.push(`(${stepQueries[fieldSteps.C]})`);
      }
      if (fieldSteps.O) {
        combineParts.push(`(${stepQueries[fieldSteps.O]})`);
      }
      if (fieldSteps.T) {
        combineParts.push(`(${stepQueries[fieldSteps.T]})`);
      }

      if (combineParts.length > 1) {
        const finalFullQuery = combineParts.join(" AND ");
        const finalRefQuery = [piStepId];
        if (fieldSteps.C) finalRefQuery.push(fieldSteps.C);
        if (fieldSteps.O) finalRefQuery.push(fieldSteps.O);
        if (fieldSteps.T) finalRefQuery.push(fieldSteps.T);

        steps.push({
          id: `#${stepCounter}`,
          field: "Final",
          query: finalRefQuery.join(" AND "),
          expandedQuery: finalFullQuery,
        });
      }
    } else {
      // Simple combination if P or I is missing
      const combineParts = activeFields.map(f => `(${stepQueries[fieldSteps[f]]})`);
      const finalFullQuery = combineParts.join(" AND ");
      const finalRefQuery = activeFields.map(f => fieldSteps[f]).join(" AND ");

      steps.push({
        id: `#${stepCounter}`,
        field: "Final",
        query: finalRefQuery,
        expandedQuery: finalFullQuery,
      });
    }
  }

  return {
    strategy,
    steps,
  };
}

module.exports = {
  draftPico,
  picoToText,
  buildKeywordString,
  normalizePico,
  generateSearchStrategy,
};
