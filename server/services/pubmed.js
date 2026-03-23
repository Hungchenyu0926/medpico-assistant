const { XMLParser } = require("fast-xml-parser");
const {
  fetchJsonWithRetry,
  fetchTextWithRetry,
  ensureArray,
  tokenize,
  jaccardSimilarity,
  sleep,
  containsCjk,
} = require("./utils");
const { scoreWithModel, heuristicScore } = require("./ml");
const { translateText } = require("./llm");
const { createCache, hashKey } = require("./cache");

const NCBI_BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";

const searchCache = createCache({ namespace: "pubmed_search", ttlMs: 2 * 60 * 60 * 1000, maxEntries: 300, persist: true });
const summaryCache = createCache({ namespace: "pubmed_summary", ttlMs: 7 * 24 * 60 * 60 * 1000, maxEntries: 2000, persist: true });
const detailCache = createCache({ namespace: "pubmed_detail", ttlMs: 14 * 24 * 60 * 60 * 1000, maxEntries: 2000, persist: true });
const translationCache = createCache({ namespace: "pubmed_translate", ttlMs: 30 * 24 * 60 * 60 * 1000, maxEntries: 2000, persist: true });

const KEYWORD_TRANSLATION_MODE = (process.env.PUBMED_TRANSLATE_KEYWORDS || "auto").trim().toLowerCase();
const KEYWORD_TRANSLATION_TARGET = process.env.PUBMED_TRANSLATE_KEYWORDS_TARGET || "English";
const LLM_AVAILABLE = Boolean(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY);

function shouldTranslateKeywords(text) {
  if (!text) return false;
  if (["off", "false", "0", "no", "never"].includes(KEYWORD_TRANSLATION_MODE)) return false;
  if (!LLM_AVAILABLE) return false;
  if (["on", "true", "1", "always", "force"].includes(KEYWORD_TRANSLATION_MODE)) return true;
  return containsCjk(text);
}

async function translateKeywordsForSearch(text) {
  if (!shouldTranslateKeywords(text)) return text;
  try {
    const translated = await translateText(text, KEYWORD_TRANSLATION_TARGET);
    if (!translated) return text;
    return translated.replace(/\s+/g, " ").trim();
  } catch (err) {
    return text;
  }
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
});

function apiKeyParam() {
  return process.env.NCBI_API_KEY ? `&api_key=${process.env.NCBI_API_KEY}` : "";
}

function normalizePublicationType(types) {
  const joined = types.join(" | ").toLowerCase();
  if (joined.includes("meta-analysis")) return "Meta-analysis";
  if (joined.includes("systematic review")) return "Systematic Review";
  if (joined.includes("randomized controlled trial") || joined.includes("clinical trial")) return "RCT";
  if (joined.includes("cohort")) return "Cohort";
  if (joined.includes("observational") || joined.includes("case-control") || joined.includes("cross-sectional")) {
    return "Observational";
  }
  return "Observational";
}

function extractYear(article) {
  const pubDate = article?.Journal?.JournalIssue?.PubDate || {};
  if (pubDate.Year) return Number(pubDate.Year);
  if (pubDate.MedlineDate) {
    const match = String(pubDate.MedlineDate).match(/(19|20)\d{2}/);
    return match ? Number(match[0]) : null;
  }
  return null;
}

function extractAbstractText(abstract) {
  if (!abstract) return "";
  const text = ensureArray(abstract.AbstractText)
    .map((item) => {
      if (typeof item === "string") return item;
      const label = item.Label ? `${item.Label}: ` : "";
      return `${label}${item["#text"] || ""}`;
    })
    .filter(Boolean)
    .join(" ");
  return text;
}

function extractAuthors(authors) {
  return ensureArray(authors)
    .map((author) => {
      if (author.CollectiveName) return author.CollectiveName;
      const last = author.LastName || "";
      const first = author.Initials || author.ForeName || "";
      return `${last} ${first}`.trim();
    })
    .filter(Boolean)
    .join(", ");
}

function inferVariableType(text) {
  const lower = text.toLowerCase();
  if (/(mean|change|score|mmhg|sd|median|difference)/.test(lower)) return "連續變項";
  if (/(risk|odds|event|incidence|mortality|survival)/.test(lower)) return "二元變項";
  return "二元變項";
}

function dedupeBySimilarity(items, threshold = 0.92) {
  const kept = [];
  items.forEach((item) => {
    const tokens = tokenize(`${item.title} ${item.abstractEn}`);
    let merged = false;
    for (let i = 0; i < kept.length; i += 1) {
      const other = kept[i];
      const otherTokens = other._tokens;
      const similarity = jaccardSimilarity(tokens, otherTokens);
      if (similarity >= threshold) {
        merged = true;
        if (item.year && other.year && item.year < other.year) {
          kept[i] = { ...item, _tokens: tokens, bestMatchRank: Math.min(item.bestMatchRank, other.bestMatchRank) };
        }
        break;
      }
    }
    if (!merged) kept.push({ ...item, _tokens: tokens });
  });
  return kept.map(({ _tokens, ...rest }) => rest);
}

async function fetchSummary(pmids, warnings) {
  if (!pmids.length) return [];
  const cached = [];
  const missing = [];
  pmids.forEach((pmid) => {
    const cachedItem = summaryCache.get(`summary:${pmid}`);
    if (cachedItem) cached.push(cachedItem);
    else missing.push(pmid);
  });

  if (!missing.length) return cached;

  try {
    const url = `${NCBI_BASE}esummary.fcgi?db=pubmed&id=${missing.join(",")}&retmode=json${apiKeyParam()}`;
    const summary = await fetchJsonWithRetry(url, { retries: 3 });
    const result = summary.result || {};
    const fetched = missing.map((pmid) => result[pmid]).filter(Boolean);
    fetched.forEach((item) => {
      summaryCache.set(`summary:${item.uid}`, item);
    });
    return [...cached, ...fetched];
  } catch (err) {
    warnings.push("PubMed 摘要取得失敗，改用快取資料。" + (cached.length ? "" : ` (${err.message})`));
    return cached;
  }
}

async function fetchDetails(pmids, warnings) {
  if (!pmids.length) return [];
  const cached = [];
  const missing = [];
  pmids.forEach((pmid) => {
    const cachedItem = detailCache.get(`detail:${pmid}`);
    if (cachedItem) cached.push(cachedItem);
    else missing.push(pmid);
  });

  if (!missing.length) return cached;

  try {
    const url = `${NCBI_BASE}efetch.fcgi?db=pubmed&id=${missing.join(",")}&retmode=xml${apiKeyParam()}`;
    const xml = await fetchTextWithRetry(url, { retries: 3 });
    const parsed = parser.parse(xml);
    const articles = ensureArray(parsed?.PubmedArticleSet?.PubmedArticle);
    const fetched = articles.map((article) => {
      const citation = article.MedlineCitation || {};
      const articleData = citation.Article || {};
      const pubTypes = ensureArray(articleData.PublicationTypeList?.PublicationType).map((p) => (typeof p === "string" ? p : p["#text"]).trim());
      const pmid = citation.PMID?.["#text"] || citation.PMID || "";
      const title = typeof articleData.ArticleTitle === "string" ? articleData.ArticleTitle : articleData.ArticleTitle?.["#text"] || "";
      const abstractEn = extractAbstractText(articleData.Abstract);
      const year = extractYear(articleData) || Number(citation.DateCompleted?.Year) || null;
      const journal = articleData.Journal?.Title || citation.MedlineTA || "";
      const authors = extractAuthors(articleData.AuthorList?.Author);
      return {
        pmid,
        title,
        abstractEn,
        year,
        journal,
        authors,
        pubTypes,
        type: normalizePublicationType(pubTypes),
      };
    });
    fetched.forEach((item) => {
      if (item.pmid) detailCache.set(`detail:${item.pmid}`, item);
    });
    return [...cached, ...fetched];
  } catch (err) {
    warnings.push("PubMed 詳細內容取得失敗，改用快取資料。" + (cached.length ? "" : ` (${err.message})`));
    return cached;
  }
}

async function searchPubMed({ keywords, maxResults = 20, translate = false, translateMax = 8, mlModel, dedupeThreshold = 0.92 }) {
  const trimmed = (keywords || "").trim();
  if (!trimmed) return { results: [], counts: { total: 0, deduped: 0 }, meta: { warnings: ["請提供檢索關鍵字。"] } };
  const searchKeywords = await translateKeywordsForSearch(trimmed);
  const warnings = [];
  const cacheKey = `search:v1:${hashKey(`${searchKeywords}|${maxResults}`)}`;
  const cachedSearch = searchCache.get(cacheKey);
  let idList = cachedSearch?.idList || [];
  let total = cachedSearch?.total || 0;

  try {
    const term = encodeURIComponent(searchKeywords);
    const searchUrl = `${NCBI_BASE}esearch.fcgi?db=pubmed&term=${term}&retmode=json&retmax=${maxResults}&sort=bestmatch${apiKeyParam()}`;
    const search = await fetchJsonWithRetry(searchUrl, { retries: 3 });
    idList = search.esearchresult?.idlist || [];
    total = Number(search.esearchresult?.count || idList.length || 0);
    searchCache.set(cacheKey, { idList, total });
  } catch (err) {
    const stale = searchCache.get(cacheKey, { allowExpired: true });
    if (stale?.idList?.length) {
      idList = stale.idList;
      total = stale.total || idList.length;
      warnings.push("PubMed 檢索失敗，改用快取結果。" + ` (${err.message})`);
    } else {
      throw err;
    }
  }

  if (!idList.length) {
    return { results: [], counts: { total: 0, deduped: 0 }, meta: { warnings: warnings.concat("未找到符合條件的文獻。") } };
  }

  await sleep(120);
  const summaries = await fetchSummary(idList, warnings);
  await sleep(120);
  const details = await fetchDetails(idList, warnings);

  const detailMap = new Map(details.map((item) => [item.pmid, item]));

  let combined = idList.map((pmid, index) => {
    const summary = summaries.find((s) => s.uid === pmid) || {};
    const detail = detailMap.get(pmid) || {};
    const year = detail.year || Number(summary.pubdate?.match(/(19|20)\d{2}/)?.[0]) || null;
    const abstractEn = detail.abstractEn || "";
    return {
      pmid,
      title: detail.title || summary.title || "",
      authors: detail.authors || summary.sortfirstauthor || "",
      year,
      journal: detail.journal || summary.fulljournalname || summary.source || "",
      abstractEn,
      abstractZh: "",
      pubTypes: detail.pubTypes || summary.pubtype || [],
      type: detail.type || normalizePublicationType(detail.pubTypes || []),
      link: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      bestMatchRank: index + 1,
    };
  });

  combined = dedupeBySimilarity(combined, dedupeThreshold);

  const translateTargets = translate ? combined.slice(0, translateMax) : [];
  if (translateTargets.length) {
    await Promise.all(
      translateTargets.map(async (item) => {
        try {
          const cacheKey = `zh:${item.pmid || hashKey(item.abstractEn || item.title)}`;
          const cached = translationCache.get(cacheKey);
          if (cached) {
            item.abstractZh = cached;
            return;
          }
          const translated = await translateText(item.abstractEn, "zh-TW");
          item.abstractZh = translated || "(尚未翻譯)";
          if (translated) translationCache.set(cacheKey, translated);
        } catch (err) {
          item.abstractZh = "翻譯失敗，請稍後再試。";
        }
      })
    );
  }

  combined = combined.map((item) => {
    const text = `${item.title} ${item.abstractEn}`;
    const mlScore = scoreWithModel(text, mlModel) ?? heuristicScore(text, searchKeywords);
    const bestMatchScore = Math.max(0, 100 - item.bestMatchRank);
    const score = Math.round(bestMatchScore * 0.6 + mlScore * 0.4);
    return {
      ...item,
      bestMatchScore,
      mlScore,
      score,
      variables: inferVariableType(item.abstractEn || item.title),
    };
  });

  combined.sort((a, b) => b.score - a.score);

  return {
    results: combined,
    counts: {
      total: total || idList.length,
      deduped: combined.length,
    },
    meta: {
      warnings,
      cached: Boolean(cachedSearch),
    },
  };
}

module.exports = {
  searchPubMed,
};
