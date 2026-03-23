const { normalizeText } = require("./utils");

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasChinese(text) {
  return /[\u4e00-\u9fff]/.test(text);
}

function buildPattern(term) {
  const normalized = normalizeText(term);
  if (!normalized) return null;
  if (hasChinese(normalized)) {
    return normalized;
  }
  const words = normalized.split(" ").filter(Boolean).map(escapeRegex);
  if (!words.length) return null;
  return new RegExp(words.map((w) => `\\b${w}\\b`).join("\\s+"), "i");
}

function matchTerms(normalized, terms = []) {
  const hits = [];
  terms.forEach((term) => {
    const pattern = buildPattern(term);
    if (!pattern) return;
    if (typeof pattern === "string") {
      if (normalized.includes(pattern)) hits.push(term);
      return;
    }
    if (pattern.test(normalized)) hits.push(term);
  });
  return hits;
}

function detectAttritionLevel(rawText = "") {
  const lower = rawText.toLowerCase();
  if (!/(loss to follow-up|lost to follow-up|dropout|attrition|missing data|withdrawal)/.test(lower)) {
    return null;
  }
  const percents = [...rawText.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]));
  const maxPercent = percents.length ? Math.max(...percents) : null;
  if (maxPercent !== null) {
    if (maxPercent >= 20) return "high";
    if (maxPercent >= 10) return "some";
    return "some";
  }
  if (/(complete follow-up|no missing|full follow-up)/.test(lower)) return "low";
  return "some";
}

function buildReason(hits) {
  const parts = [];
  if (hits.high.length) parts.push(`高風險: ${hits.high.slice(0, 5).join(", ")}`);
  if (hits.some.length) parts.push(`疑慮: ${hits.some.slice(0, 5).join(", ")}`);
  if (hits.low.length) parts.push(`低風險: ${hits.low.slice(0, 5).join(", ")}`);
  return parts.length ? parts.join(" | ") : "未命中關鍵字";
}

function assessDomain(rawText, rules) {
  const normalized = normalizeText(rawText);
  const hits = {
    low: matchTerms(normalized, rules.low || []),
    some: matchTerms(normalized, rules.some || []),
    high: matchTerms(normalized, rules.high || []),
  };

  let level = "some";
  if (hits.high.length && !hits.low.length) level = "high";
  else if (hits.low.length && !hits.high.length) level = "low";
  else if (hits.high.length && hits.low.length) level = rules.preferHigh ? "high" : "some";
  else if (hits.some.length) level = "some";

  if (typeof rules.adjust === "function") {
    level = rules.adjust({ rawText, normalized, hits, level }) || level;
  }

  return { level, hits, reason: buildReason(hits) };
}

function autoRobAssessment(input = "") {
  const text = typeof input === "string" ? input : `${input.title || ""} ${input.abstractEn || ""}`;

  const rules = {
    d1: {
      low: [
        "allocation concealment",
        "sealed opaque envelope",
        "central randomization",
        "web-based randomization",
        "telephone randomization",
        "computer generated",
        "random sequence",
        "block randomization",
        "stratified randomization",
        "concealed allocation",
        "隨機",
        "分配隱匿",
      ],
      some: [
        "randomized",
        "randomised",
        "randomly assigned",
        "random allocation",
        "random sequence generation",
        "random",
        "隨機分派",
      ],
      high: [
        "nonrandom",
        "non-random",
        "nonrandomized",
        "quasi experimental",
        "quasi-experimental",
        "quasi random",
        "alternate allocation",
        "odd even",
        "convenience sample",
        "historical control",
        "before after",
        "self selected",
        "非隨機",
      ],
      preferHigh: true,
    },
    d2: {
      low: [
        "double blind",
        "double-blind",
        "triple blind",
        "placebo controlled",
        "masked participants",
        "blinded investigators",
        "intention to treat",
        "itt",
        "盲法",
        "雙盲",
      ],
      some: [
        "single blind",
        "single-blind",
        "protocol deviation",
        "adherence",
        "per protocol",
      ],
      high: [
        "open label",
        "open-label",
        "unblinded",
        "not blinded",
        "treatment switch",
        "cross-over",
        "crossover",
        "偏離治療",
      ],
      preferHigh: true,
    },
    d3: {
      low: ["complete follow-up", "no missing", "full follow-up", "low attrition", "無缺失"],
      some: ["loss to follow-up", "dropout", "missing data", "attrition", "imputation", "退出"],
      high: ["high dropout", "substantial loss", "missing not at random"],
      adjust: ({ rawText, hits, level }) => {
        const attrition = detectAttritionLevel(rawText);
        if (attrition === "high") return "high";
        if (attrition === "low") return "low";
        if (hits.high.length) return "high";
        return level;
      },
      preferHigh: true,
    },
    d4: {
      low: [
        "blinded outcome assessor",
        "assessor blind",
        "blinded assessor",
        "validated",
        "objective",
        "lab confirmed",
        "影像判讀盲化",
      ],
      some: ["self reported", "questionnaire", "survey", "subjective"],
      high: ["unblinded", "not blinded", "open label outcome"],
      preferHigh: true,
    },
    d5: {
      low: [
        "trial registration",
        "clinicaltrials.gov",
        "protocol",
        "prospero",
        "registered protocol",
        "試驗註冊",
      ],
      some: ["registered"],
      high: ["selective reporting", "outcome switching", "post hoc", "未註冊"],
      preferHigh: true,
    },
  };

  const domains = Object.keys(rules).reduce((acc, key) => {
    acc[key] = assessDomain(text, rules[key]);
    return acc;
  }, {});

  const levels = Object.values(domains).map((d) => d.level);
  let overall = "Low";
  if (levels.includes("high")) overall = "High";
  else if (levels.includes("some")) overall = "Some concerns";

  return { overall, domains };
}

module.exports = {
  autoRobAssessment,
};
