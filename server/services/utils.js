const DEFAULT_TIMEOUT = 20000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeout || DEFAULT_TIMEOUT);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    return response;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchJson(url, options = {}) {
  const response = await fetchWithTimeout(url, options);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text}`);
  }
  return response.json();
}

async function fetchText(url, options = {}) {
  const response = await fetchWithTimeout(url, options);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text}`);
  }
  return response.text();
}

function shouldRetry(status) {
  return status === 429 || (status >= 500 && status < 600);
}

async function fetchWithRetry(url, options = {}) {
  const { retries = 3, backoffMs = 400, jitter = 0.25, ...fetchOptions } = options;
  let lastError;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetchWithTimeout(url, fetchOptions);
      if (response.ok) return response;

      if (shouldRetry(response.status) && attempt < retries) {
        const wait = backoffMs * Math.pow(2, attempt) * (1 + Math.random() * jitter);
        await sleep(wait);
        continue;
      }

      const text = await response.text();
      throw new Error(`HTTP ${response.status}: ${text}`);
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const wait = backoffMs * Math.pow(2, attempt) * (1 + Math.random() * jitter);
        await sleep(wait);
        continue;
      }
    }
  }

  throw lastError;
}

async function fetchJsonWithRetry(url, options = {}) {
  const response = await fetchWithRetry(url, options);
  return response.json();
}

async function fetchTextWithRetry(url, options = {}) {
  const response = await fetchWithRetry(url, options);
  return response.text();
}

function ensureArray(value) {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null) return [];
  return [value];
}

function normalizeText(text) {
  return (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text) {
  const normalized = normalizeText(text);
  return normalized ? normalized.split(" ") : [];
}

function jaccardSimilarity(aTokens, bTokens) {
  const aSet = new Set(aTokens);
  const bSet = new Set(bTokens);
  if (!aSet.size || !bSet.size) return 0;
  let intersection = 0;
  aSet.forEach((token) => {
    if (bSet.has(token)) intersection += 1;
  });
  const union = aSet.size + bSet.size - intersection;
  return union ? intersection / union : 0;
}

const CJK_REGEX = /[\u4e00-\u9fff]/;

function containsCjk(text) {
  return CJK_REGEX.test(text || "");
}

module.exports = {
  sleep,
  fetchJson,
  fetchText,
  fetchJsonWithRetry,
  fetchTextWithRetry,
  ensureArray,
  normalizeText,
  tokenize,
  jaccardSimilarity,
  containsCjk,
};
