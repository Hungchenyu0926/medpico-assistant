const { fetchJsonWithRetry, normalizeText } = require("./utils");
const { createCache } = require("./cache");

const NCBI_BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";
const meshCache = createCache({ namespace: "mesh", ttlMs: 7 * 24 * 60 * 60 * 1000, maxEntries: 500, persist: true });

const localMeshDictionary = [
  { key: "糖尿病", mesh: "Diabetes Mellitus" },
  { key: "diabetes", mesh: "Diabetes Mellitus" },
  { key: "高血壓", mesh: "Hypertension" },
  { key: "hypertension", mesh: "Hypertension" },
  { key: "心衰竭", mesh: "Heart Failure" },
  { key: "heart failure", mesh: "Heart Failure" },
  { key: "中風", mesh: "Stroke" },
  { key: "stroke", mesh: "Stroke" },
  { key: "癌", mesh: "Neoplasms" },
  { key: "cancer", mesh: "Neoplasms" },
  { key: "憂鬱", mesh: "Depressive Disorder" },
  { key: "depression", mesh: "Depressive Disorder" },
  { key: "新冠", mesh: "COVID-19" },
  { key: "covid", mesh: "COVID-19" },
  { key: "手術", mesh: "Surgical Procedures, Operative" },
];

function apiKeyParam() {
  return process.env.NCBI_API_KEY ? `&api_key=${process.env.NCBI_API_KEY}` : "";
}

function extractMeshTerms(summary, ids) {
  const terms = [];
  ids.forEach((id) => {
    const item = summary.result?.[id];
    if (!item) return;
    if (item.ds_meshterms) terms.push(...[].concat(item.ds_meshterms));
    if (item.term) terms.push(item.term);
    if (item.name) terms.push(item.name);
    if (item.ds_descriptorname) terms.push(item.ds_descriptorname);
  });
  return terms.map((term) => (typeof term === "string" ? term : term?.name)).filter(Boolean);
}

function suggestLocalMesh(text) {
  const lower = normalizeText(text);
  const hits = localMeshDictionary
    .filter((entry) => lower.includes(normalizeText(entry.key)))
    .map((entry) => entry.mesh);
  return Array.from(new Set(hits));
}

async function suggestMeshTerms(text, max = 6) {
  const cleaned = text?.trim();
  if (!cleaned) return [];

  const local = suggestLocalMesh(cleaned);
  const cacheKey = `mesh:${normalizeText(cleaned)}`;
  const cached = meshCache.get(cacheKey);
  if (cached) return cached;

  try {
    const term = encodeURIComponent(cleaned);
    const searchUrl = `${NCBI_BASE}esearch.fcgi?db=mesh&term=${term}&retmode=json&retmax=${max}${apiKeyParam()}`;
    const search = await fetchJsonWithRetry(searchUrl, { retries: 3 });
    const ids = search.esearchresult?.idlist || [];
    if (!ids.length) {
      meshCache.set(cacheKey, local, 2 * 60 * 60 * 1000);
      return local;
    }

    const summaryUrl = `${NCBI_BASE}esummary.fcgi?db=mesh&id=${ids.join(",")}&retmode=json${apiKeyParam()}`;
    const summary = await fetchJsonWithRetry(summaryUrl, { retries: 3 });
    const meshTerms = extractMeshTerms(summary, ids);
    const merged = Array.from(new Set([...meshTerms, ...local]));
    const result = merged.slice(0, max);
    meshCache.set(cacheKey, result);
    return result;
  } catch (err) {
    meshCache.set(cacheKey, local, 30 * 60 * 1000);
    return local;
  }
}

async function suggestMeshForPico(pico = {}, maxPerField = 8, totalMax = 30) {
  const fields = [pico.P, pico.I, pico.C, pico.O, pico.T].filter(Boolean);
  if (!fields.length) return [];
  const lists = await Promise.all(fields.map((text) => suggestMeshTerms(text, maxPerField)));
  const merged = Array.from(new Set(lists.flat()));
  return merged.slice(0, totalMax);
}

module.exports = {
  suggestMeshTerms,
  suggestMeshForPico,
};
