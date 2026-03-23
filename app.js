const state = {
  pico: {
    question: "",
    P: "",
    I: "",
    C: "",
    O: "",
    T: "",
  },
  keywords: "",
  mesh: [],
  results: [],
  filtered: [],
  selected: new Set(),
  counts: { total: 0, deduped: 0 },
  robByStudy: {},
  robAutoByStudy: {},
  robQaByStudy: {},
  robHighlightTerm: "",
  grade: {
    baseline: "High",
    downgrades: {},
    upgrades: {},
  },
  picoConfirmed: false,
};

const els = {};

const robDomains = [
  { id: "d1", title: "Domain 1: Randomization Process", hints: "random, allocation concealment" },
  { id: "d2", title: "Domain 2: Deviations from Intended Interventions", hints: "blinding, deviation, ITT" },
  { id: "d3", title: "Domain 3: Missing Outcome Data", hints: "missing data, loss to follow-up" },
  { id: "d4", title: "Domain 4: Measurement of Outcome", hints: "validated tool, assessor blinding" },
  { id: "d5", title: "Domain 5: Selection of Reported Results", hints: "trial registration, protocol" },
];

const robQuestions = {
  d1: [
    { text: "隨機序列產生是否適當？", weight: 2 },
    { text: "分配隱匿（Allocation concealment）是否足夠？", weight: 2 },
    { text: "是否描述隨機化工具/方法（電腦產生等）？", weight: 1 },
  ],
  d2: [
    { text: "是否雙盲或至少受試者與研究者之一盲化？", weight: 2 },
    { text: "是否採用 ITT 分析以處理偏離？", weight: 2 },
    { text: "是否有跨組/治療轉換情形？", weight: 1, riskOnYes: true },
  ],
  d3: [
    { text: "缺失數據比例是否偏低（<20%）？", weight: 2 },
    { text: "缺失是否在組間平衡或有合理處理？", weight: 1 },
    { text: "是否採用適當補值方法？", weight: 1 },
  ],
  d4: [
    { text: "結果測量方法是否適當且已驗證？", weight: 2 },
    { text: "結果評估者是否盲化？", weight: 2 },
    { text: "主要結局是否為客觀指標？", weight: 1 },
  ],
  d5: [
    { text: "是否有註冊研究計畫（如 ClinicalTrials.gov）？", weight: 2 },
    { text: "報告結果是否與註冊一致？", weight: 2 },
    { text: "是否有選擇性報告跡象？", weight: 1, riskOnYes: true },
  ],
};

const gradeFactors = [
  { id: "risk", title: "Risk of Bias", note: "依 ROB 2.0 判斷" },
  { id: "inconsistency", title: "Inconsistency", note: "I2 > 50%" },
  { id: "indirectness", title: "Indirectness", note: "PICO 不相符" },
  { id: "imprecision", title: "Imprecision", note: "CI 過寬或樣本不足" },
];

const gradeUpgrades = [
  { id: "large", title: "Large Effect", note: "RR > 2 或 5" },
  { id: "gap", title: "Knowledge Gap", note: "解決未解決問題" },
];

const defaultReflection = "結合 GPT 與 Gemini 的討論結論：此檢索初步符合 PICO‑T，建議優先使用 ROB 2.0 與 GRADE 完整評讀。";

function debounce(fn, delay = 400) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

async function apiPost(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || "Server error");
  }
  return response.json();
}

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    if (!res.ok) throw new Error("offline");
    els.statusChip.textContent = "Server Ready";
  } catch (err) {
    els.statusChip.textContent = "Static Mode";
  }
}

function init() {
  els.chatLog = document.getElementById("chatLog");
  els.chatForm = document.getElementById("chatForm");
  els.chatInput = document.getElementById("chatInput");
  els.statusChip = document.getElementById("statusChip");
  els.picoStatus = document.getElementById("picoStatus");
  els.picoQuestion = document.getElementById("picoQuestion");
  els.picoP = document.getElementById("picoP");
  els.picoI = document.getElementById("picoI");
  els.picoC = document.getElementById("picoC");
  els.picoO = document.getElementById("picoO");
  els.picoT = document.getElementById("picoT");
  els.keywordInput = document.getElementById("keywordInput");
  els.meshList = document.getElementById("meshList");
  els.maxResults = document.getElementById("maxResults");
  els.translateToggle = document.getElementById("translateToggle");
  els.translateMax = document.getElementById("translateMax");
  els.resultsList = document.getElementById("resultsList");
  els.filterGrid = document.getElementById("filterGrid");
  els.prismaSummary = document.getElementById("prismaSummary");
  els.compareTable = document.getElementById("compareTable");
  els.robStudySelect = document.getElementById("robStudySelect");
  els.robGrid = document.getElementById("robGrid");
  els.robSummary = document.getElementById("robSummary");
  els.robNotes = document.getElementById("robNotes");
  els.robQaGrid = document.getElementById("robQaGrid");
  els.applyRobQaBtn = document.getElementById("applyRobQaBtn");
  els.robEvidenceText = document.getElementById("robEvidenceText");
  els.clearHighlightBtn = document.getElementById("clearHighlightBtn");
  els.gradeBaseline = document.getElementById("gradeBaseline");
  els.gradeAutoToggle = document.getElementById("gradeAutoToggle");
  els.gradeI2 = document.getElementById("gradeI2");
  els.gradeIndirectness = document.getElementById("gradeIndirectness");
  els.gradeLargeEffect = document.getElementById("gradeLargeEffect");
  els.gradeKnowledgeGap = document.getElementById("gradeKnowledgeGap");
  els.gradeImprecisionNote = document.getElementById("gradeImprecisionNote");
  els.gradeGrid = document.getElementById("gradeGrid");
  els.gradeSummary = document.getElementById("gradeSummary");
  els.reportOutput = document.getElementById("reportOutput");
  els.reflectionInput = document.getElementById("reflectionInput");

  document.getElementById("confirmPicoBtn").addEventListener("click", confirmPico);
  document.getElementById("refreshKeywordsBtn").addEventListener("click", refreshKeywords);
  document.getElementById("searchBtn").addEventListener("click", runSearch);
  document.getElementById("generateReportBtn").addEventListener("click", generateReport);
  document.getElementById("generateReflectionBtn").addEventListener("click", generateReflection);
  document.getElementById("autoRobBtn").addEventListener("click", runAutoRob);
  document.getElementById("applyRobQaBtn").addEventListener("click", applyRobQa);
  if (els.clearHighlightBtn) {
    els.clearHighlightBtn.addEventListener("click", () => {
      state.robHighlightTerm = "";
      renderRobEvidence();
    });
  }
  document.getElementById("resetBtn").addEventListener("click", resetAll);

  els.chatForm.addEventListener("submit", handleChatSubmit);
  const debouncedRefresh = debounce(refreshKeywords, 500);
  [els.picoQuestion, els.picoP, els.picoI, els.picoC, els.picoO, els.picoT].forEach((input) => {
    input.addEventListener("input", () => {
      syncPicoFromInputs();
      debouncedRefresh();
    });
  });

  els.filterGrid.addEventListener("change", applyFilters);
  els.gradeBaseline.addEventListener("change", () => {
    state.grade.baseline = els.gradeBaseline.value;
    renderGrade();
  });
  [
    els.gradeAutoToggle,
    els.gradeI2,
    els.gradeIndirectness,
    els.gradeLargeEffect,
    els.gradeKnowledgeGap,
    els.gradeImprecisionNote,
  ].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", renderGrade);
    el.addEventListener("change", renderGrade);
  });

  els.robStudySelect.addEventListener("change", renderRob);
  els.robGrid.addEventListener("click", handleRobHitClick);
  els.reflectionInput.value = defaultReflection;

  seedIntro();
  renderRobDomains();
  renderRobQuestions();
  renderGradeInputs();
  checkHealth();
}

function seedIntro() {
  addMessage("bot", "請輸入研究題目或臨床問題，我會將其改寫為 PICO‑T 並建立 PubMed 檢索策略。");
}

function addMessage(role, text) {
  const div = document.createElement("div");
  div.className = `message ${role}`;
  div.textContent = text;
  els.chatLog.appendChild(div);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function handleChatSubmit(event) {
  event.preventDefault();
  const question = els.chatInput.value.trim();
  if (!question) return;
  addMessage("user", question);
  els.chatInput.value = "";
  await draftPico(question);
}

async function draftPico(question) {
  try {
    const data = await apiPost("/api/pico", { question });
    state.pico = data.pico;
    state.mesh = data.mesh || [];
    state.keywords = data.keywords || "";
    state.searchStrategy = data.searchStrategy || {};
    state.searchSteps = data.searchSteps || [];
    syncInputsFromPico();
    renderMesh();
    renderSearchStrategy(); // NEW: Render structured search strategy
    els.keywordInput.value = state.keywords;

    // Auto-confirm PICO after successful generation
    setPicoStatus(true);

    addMessage("bot", "已完成 PICO‑T 草擬與檢索策略生成，已自動確認。可直接開始檢索 PubMed。");
  } catch (err) {
    addMessage("bot", `PICO 產生失敗：${err.message}`);
  }
}

function syncInputsFromPico() {
  els.picoQuestion.value = state.pico.question || "";
  els.picoP.value = state.pico.P || "";
  els.picoI.value = state.pico.I || "";
  els.picoC.value = state.pico.C || "";
  els.picoO.value = state.pico.O || "";
  els.picoT.value = state.pico.T || "";
}

function syncPicoFromInputs() {
  state.pico = {
    question: els.picoQuestion.value.trim(),
    P: els.picoP.value.trim(),
    I: els.picoI.value.trim(),
    C: els.picoC.value.trim(),
    O: els.picoO.value.trim(),
    T: els.picoT.value.trim(),
  };
}

async function refreshKeywords() {
  try {
    const data = await apiPost("/api/mesh", { pico: state.pico });
    state.mesh = data.mesh || [];
    state.keywords = data.keywords || "";
    els.keywordInput.value = state.keywords;
    renderMesh();
  } catch (err) {
    addMessage("bot", `MeSH 更新失敗：${err.message}`);
  }
}

function applyKeywords() {
  state.keywords = els.keywordInput.value.trim();
  renderMesh();
}

function setPicoStatus(confirmed) {
  state.picoConfirmed = confirmed;
  els.picoStatus.textContent = confirmed ? "已確認" : "未確認";
  els.picoStatus.style.background = confirmed ? "rgba(31, 138, 112, 0.16)" : "rgba(224, 88, 88, 0.12)";
  els.picoStatus.style.color = confirmed ? "var(--accent-strong)" : "var(--danger)";
}

function confirmPico() {
  setPicoStatus(true);
  addMessage("bot", "PICO 已確認，可開始檢索 PubMed。請按下開始檢索。");
}

function renderMesh() {
  els.meshList.innerHTML = "";
  state.mesh.forEach((term) => {
    const span = document.createElement("span");
    span.className = "mesh-pill";
    span.textContent = term;
    els.meshList.appendChild(span);
  });
}

async function runSearch() {
  if (!state.picoConfirmed) {
    addMessage("bot", "請先確認 PICO，再開始檢索。");
    return;
  }

  try {
    const maxResults = Number(els.maxResults.value || 20);
    const translate = els.translateToggle.checked;
    const translateMax = Number(els.translateMax.value || 8);

    // Use the final search step query if available, otherwise fallback to keywords
    let searchQuery = els.keywordInput.value.trim();
    if (state.searchSteps && state.searchSteps.length > 0) {
      // Use the last step's expanded query (without #1, #2 references)
      const finalStep = state.searchSteps[state.searchSteps.length - 1];
      searchQuery = finalStep.expandedQuery || finalStep.query;
      console.log("Using search query:", searchQuery);
    }

    if (!searchQuery) {
      addMessage("bot", "請先生成檢索策略或輸入關鍵字。");
      return;
    }

    const data = await apiPost("/api/search", {
      keywords: searchQuery,
      maxResults,
      translate,
      translateMax,
    });
    state.results = data.results || [];
    state.counts = data.counts || { total: 0, deduped: 0 };
    state.selected = new Set();
    state.robByStudy = {};
    state.robAutoByStudy = {};
    state.robQaByStudy = {};
    state.robHighlightTerm = "";
    renderCompareTable();
    renderRobStudyOptions();
    applyFilters();
    if (data.meta?.warnings?.length) {
      addMessage("bot", `檢索提示：${data.meta.warnings.join("；")}`);
    }
    addMessage("bot", "已完成 PubMed Best Match 檢索，請勾選文獻並繼續評讀。");
  } catch (err) {
    addMessage("bot", `檢索失敗：${err.message}`);
  }
}

function applyFilters() {
  const active = Array.from(els.filterGrid.querySelectorAll("input:checked")).map(
    (input) => input.value
  );
  state.filtered = state.results
    .filter((item) => active.includes(item.type))
    .sort((a, b) => b.score - a.score);

  renderResults();
  renderPrisma();
}

/**
 * Render structured search strategy with PICO fields, MeSH terms, and text words
 */
function renderSearchStrategy() {
  const container = document.getElementById("searchStrategyDisplay");
  const stepsTextarea = document.getElementById("searchSteps");

  if (!container) return;

  // Clear existing content
  container.innerHTML = "";

  if (!state.searchStrategy || Object.keys(state.searchStrategy).length === 0) {
    container.innerHTML = "<p class='hint'>尚無檢索策略</p>";
    return;
  }

  const fields = ["P", "I", "C", "O", "T"];
  const fieldNames = {
    P: "Population (研究對象)",
    I: "Intervention (介入措施)",
    C: "Comparison (對照組)",
    O: "Outcome (結果指標)",
    T: "Timeframe (時間範圍)"
  };

  fields.forEach(field => {
    const strategy = state.searchStrategy[field];
    if (!strategy || (strategy.meshTerms.length === 0 && strategy.textWords.length === 0)) {
      return; // Skip empty fields
    }

    const fieldDiv = document.createElement("div");
    fieldDiv.className = "pico-search-group";

    const title = document.createElement("h4");
    title.innerHTML = `<strong>${field}</strong> - ${fieldNames[field]}`;
    fieldDiv.appendChild(title);

    const termsDiv = document.createElement("div");
    termsDiv.className = "search-terms";

    // MeSH Terms
    if (strategy.meshTerms.length > 0) {
      const meshDiv = document.createElement("div");
      meshDiv.className = "mesh-terms";
      meshDiv.innerHTML = "<strong>MeSH Terms:</strong> ";
      strategy.meshTerms.forEach(term => {
        const tag = document.createElement("span");
        tag.className = "tag";
        tag.textContent = `"${term}"[Mesh]`;
        meshDiv.appendChild(tag);
      });
      termsDiv.appendChild(meshDiv);
    }

    // Text Words
    if (strategy.textWords.length > 0) {
      const textDiv = document.createElement("div");
      textDiv.className = "text-words";
      textDiv.innerHTML = "<strong>Keywords:</strong> ";
      strategy.textWords.forEach(word => {
        const tag = document.createElement("span");
        tag.className = "tag tag-secondary";
        tag.textContent = `${word}[tiab]`;
        textDiv.appendChild(tag);
      });
      termsDiv.appendChild(textDiv);
    }

    fieldDiv.appendChild(termsDiv);
    container.appendChild(fieldDiv);
  });

  // Render search steps
  if (stepsTextarea && state.searchSteps && state.searchSteps.length > 0) {
    const stepsText = state.searchSteps.map(step => `${step.id} ${step.query}`).join("\n\n");
    stepsTextarea.value = stepsText;
  }
}

function renderResults() {
  els.resultsList.innerHTML = "";
  if (!state.filtered.length) {
    els.resultsList.innerHTML = "<p class=\"hint\">尚無文獻，請先檢索。</p>";
    return;
  }

  state.filtered.forEach((item) => {
    const card = document.createElement("div");
    card.className = "result-card";

    const title = document.createElement("strong");
    title.textContent = item.title || "(無標題)";

    const meta = document.createElement("div");
    meta.className = "result-meta";
    meta.innerHTML = `
      <span class="badge">${item.type}</span>
      <span>${item.year || ""}</span>
      <span>${item.journal || ""}</span>
      <span class="score">Best Match ${item.bestMatchScore}</span>
      <span class="score">ML ${item.mlScore}</span>
      <span class="score">Combined ${item.score}</span>
    `;

    const authors = document.createElement("div");
    authors.className = "result-meta";
    authors.textContent = item.authors || "";

    const abstractEn = document.createElement("div");
    abstractEn.textContent = `EN: ${item.abstractEn || ""}`;

    const abstractZh = document.createElement("div");
    abstractZh.textContent = `中: ${item.abstractZh || "(尚未翻譯)"}`;

    const row = document.createElement("div");
    row.className = "result-meta";
    row.innerHTML = `PMID: ${item.pmid}`;

    const link = document.createElement("a");
    link.href = item.link;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = "PubMed 連結";

    const selectWrap = document.createElement("label");
    selectWrap.style.display = "flex";
    selectWrap.style.gap = "6px";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = state.selected.has(item.pmid);
    checkbox.addEventListener("change", () => toggleSelect(item.pmid));
    selectWrap.appendChild(checkbox);
    selectWrap.appendChild(document.createTextNode("加入比較表"));

    card.appendChild(title);
    card.appendChild(meta);
    card.appendChild(authors);
    card.appendChild(abstractEn);
    card.appendChild(abstractZh);
    card.appendChild(row);
    card.appendChild(link);
    card.appendChild(selectWrap);

    els.resultsList.appendChild(card);
  });
}

function toggleSelect(pmid) {
  if (state.selected.has(pmid)) {
    state.selected.delete(pmid);
  } else {
    state.selected.add(pmid);
  }
  renderCompareTable();
  renderRobStudyOptions();
  renderRob();
  renderPrisma();
}

function renderCompareTable() {
  els.compareTable.innerHTML = "";
  const selectedItems = state.results.filter((item) => state.selected.has(item.pmid));
  selectedItems.forEach((item) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${state.pico.P || ""} | ${state.pico.I || ""}</td>
      <td>${item.title}</td>
      <td>${item.year || ""}</td>
      <td>${item.authors || ""}</td>
      <td>${item.journal || ""}</td>
      <td>${item.pmid}</td>
      <td>${item.variables || ""}</td>
      <td><a href="${item.link}" target="_blank" rel="noreferrer">全文</a></td>
    `;
    els.compareTable.appendChild(tr);
  });
}

function renderPrisma() {
  const total = state.counts.total || 0;
  const deduped = state.counts.deduped || 0;
  const screened = state.filtered.length;
  const selected = state.selected.size;
  const summary = `PRISMA 2020: 共檢索 ${total} 篇，去除重複後 ${deduped} 篇，篩選後 ${screened} 篇，納入比較 ${selected} 篇。`;
  els.prismaSummary.textContent = summary;
}

function renderRobDomains() {
  els.robGrid.innerHTML = "";
  robDomains.forEach((domain) => {
    const wrapper = document.createElement("div");
    wrapper.className = "rob-item";
    wrapper.innerHTML = `
      <strong>${domain.title}</strong>
      <div class="hint">關鍵字: ${domain.hints}</div>
      <div class="hint" data-domain-reason="${domain.id}">命中: -</div>
      <div class="traffic">
        <select data-domain="${domain.id}">
          <option value="low">綠燈 (Low)</option>
          <option value="some">黃燈 (Some concerns)</option>
          <option value="high">紅燈 (High)</option>
        </select>
        <input data-domain-note="${domain.id}" type="text" placeholder="評讀備註" />
      </div>
    `;
    els.robGrid.appendChild(wrapper);
  });

  els.robGrid.addEventListener("input", saveRobAssessment);
}

function renderRobQuestions() {
  if (!els.robQaGrid) return;
  els.robQaGrid.innerHTML = "";
  robDomains.forEach((domain) => {
    const wrapper = document.createElement("div");
    wrapper.className = "qa-item";
    wrapper.innerHTML = `<strong>${domain.title} 問答</strong>`;

    (robQuestions[domain.id] || []).forEach((question, index) => {
      const row = document.createElement("div");
      row.className = "qa-question";
      row.innerHTML = `
        <span>${question.text} <small>(權重 ${question.weight})</small></span>
        <select data-qa-domain="${domain.id}" data-qa-index="${index}">
          <option value="unclear">不確定</option>
          <option value="yes">是</option>
          <option value="no">否</option>
        </select>
      `;
      wrapper.appendChild(row);
    });

    const suggestion = document.createElement("div");
    suggestion.className = "qa-suggestion";
    suggestion.dataset.qaSuggestion = domain.id;
    suggestion.textContent = "Q&A 建議: -";
    wrapper.appendChild(suggestion);

    els.robQaGrid.appendChild(wrapper);
  });

  els.robQaGrid.addEventListener("change", saveRobQaAssessment);
}

function getRobQaState(pmid) {
  if (!state.robQaByStudy[pmid]) {
    state.robQaByStudy[pmid] = {};
  }
  return state.robQaByStudy[pmid];
}

function computeQaLevel(domainId, answers = []) {
  const questions = robQuestions[domainId] || [];
  if (!questions.length) return "some";
  const totalWeight = questions.reduce((sum, q) => sum + (q.weight || 1), 0);
  if (!totalWeight) return "some";

  let riskScore = 0;
  questions.forEach((q, index) => {
    const answer = answers[index] || "unclear";
    const weight = q.weight || 1;
    let risk = 0.5;
    if (answer === "yes") risk = q.riskOnYes ? 1 : 0;
    if (answer === "no") risk = q.riskOnYes ? 0 : 1;
    riskScore += weight * risk;
  });

  const ratio = riskScore / totalWeight;
  if (ratio >= 0.5) return "high";
  if (ratio >= 0.2) return "some";
  return "low";
}

function computeQaOverall(levels = []) {
  if (levels.includes("high")) return "High";
  if (levels.includes("some")) return "Some concerns";
  if (levels.includes("low")) return "Low";
  return "Some concerns";
}

function renderRobQa() {
  if (!els.robQaGrid) return;
  const pmid = els.robStudySelect.value;
  if (!pmid || pmid === "尚未選取文獻") return;

  const qaState = getRobQaState(pmid);
  robDomains.forEach((domain) => {
    const answers = qaState[domain.id] || [];
    const selects = els.robQaGrid.querySelectorAll(`select[data-qa-domain="${domain.id}"]`);
    selects.forEach((select, index) => {
      select.value = answers[index] || "unclear";
    });
  });

  renderRobQaSuggestion(pmid);
}

function renderRobQaSuggestion(pmid) {
  if (!els.robQaGrid) return;
  const qaState = getRobQaState(pmid);
  robDomains.forEach((domain) => {
    const answers = qaState[domain.id] || [];
    const level = computeQaLevel(domain.id, answers);
    const label = level === "high" ? "High" : level === "low" ? "Low" : "Some concerns";
    const el = els.robQaGrid.querySelector(`[data-qa-suggestion="${domain.id}"]`);
    if (el) {
      const scoreText = answers.length ? `(${answers.join(", ")})` : "";
      el.textContent = `Q&A 建議: ${label} ${scoreText}`;
    }
  });
}

function saveRobQaAssessment(event) {
  if (!els.robQaGrid) return;
  const target = event.target;
  if (!target || target.tagName !== "SELECT") return;
  const domain = target.dataset.qaDomain;
  const index = Number(target.dataset.qaIndex || 0);
  const pmid = els.robStudySelect.value;
  if (!pmid || pmid === "尚未選取文獻") return;

  const qaState = getRobQaState(pmid);
  if (!qaState[domain]) qaState[domain] = [];
  qaState[domain][index] = target.value;
  renderRobQaSuggestion(pmid);
  updateRobSummary();
}

function applyRobQa() {
  if (!els.robQaGrid) return;
  const pmid = els.robStudySelect.value;
  if (!pmid || pmid === "尚未選取文獻") return;
  const qaState = getRobQaState(pmid);
  if (!state.robByStudy[pmid]) state.robByStudy[pmid] = {};

  robDomains.forEach((domain) => {
    const answers = qaState[domain.id] || [];
    state.robByStudy[pmid][domain.id] = computeQaLevel(domain.id, answers);
  });

  renderRob();
}

function renderRobStudyOptions() {
  const selectedItems = state.results.filter((item) => state.selected.has(item.pmid));
  els.robStudySelect.innerHTML = "";
  if (!selectedItems.length) {
    els.robStudySelect.innerHTML = "<option>尚未選取文獻</option>";
    return;
  }
  selectedItems.forEach((item) => {
    const option = document.createElement("option");
    option.value = item.pmid;
    option.textContent = `${item.title.slice(0, 40)} (${item.year || ""})`;
    els.robStudySelect.appendChild(option);
  });
}

function renderRobEvidence() {
  const pmid = els.robStudySelect.value;
  if (!pmid || pmid === "尚未選取文獻") return;
  const auto = state.robAutoByStudy[pmid];
  robDomains.forEach((domain) => {
    const reasonEl = els.robGrid.querySelector(`[data-domain-reason="${domain.id}"]`);
    if (!reasonEl) return;
    if (!auto) {
      reasonEl.textContent = "命中: 未執行自動評讀";
      return;
    }
    const hits = auto?.domains?.[domain.id]?.hits;
    reasonEl.innerHTML = "";
    const label = document.createElement("span");
    label.textContent = "命中: ";
    reasonEl.appendChild(label);
    if (!hits) {
      reasonEl.appendChild(document.createTextNode("未命中關鍵字"));
      return;
    }

    const seen = new Set();
    const appendHits = (items, level) => {
      (items || []).forEach((term) => {
        if (!term || seen.has(term)) return;
        seen.add(term);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `hit-chip ${level} ${state.robHighlightTerm === term ? "active" : ""}`.trim();
        btn.dataset.term = term;
        btn.textContent = term;
        reasonEl.appendChild(btn);
      });
    };

    appendHits(hits.high, "high");
    appendHits(hits.some, "some");
    appendHits(hits.low, "low");

    if (!seen.size) {
      reasonEl.appendChild(document.createTextNode("未命中關鍵字"));
    }
  });

  renderRobEvidenceText();
}

function renderRobEvidenceText() {
  if (!els.robEvidenceText) return;
  const pmid = els.robStudySelect.value;
  if (!pmid || pmid === "尚未選取文獻") {
    els.robEvidenceText.textContent = "請先選取文獻。";
    return;
  }
  const study = state.results.find((item) => item.pmid === pmid);
  if (!study) {
    els.robEvidenceText.textContent = "尚未載入文獻內容。";
    return;
  }

  const raw = `${study.title || ""}\n${study.abstractEn || ""}`;
  const escaped = escapeHtml(raw).replace(/\n/g, "<br>");
  if (!state.robHighlightTerm) {
    els.robEvidenceText.innerHTML = escaped;
    return;
  }
  const regex = new RegExp(escapeRegExp(state.robHighlightTerm), "gi");
  els.robEvidenceText.innerHTML = escaped.replace(regex, (match) => `<mark>${match}</mark>`);
}

function handleRobHitClick(event) {
  const target = event.target.closest(".hit-chip");
  if (!target) return;
  state.robHighlightTerm = target.dataset.term || "";
  renderRobEvidence();
}

function renderRob() {
  const pmid = els.robStudySelect.value;
  if (!pmid || pmid === "尚未選取文獻") {
    els.robSummary.textContent = "請先選取文獻以進行 ROB 2.0 評讀。";
    return;
  }

  if (!state.robByStudy[pmid]) {
    state.robByStudy[pmid] = {
      d1: "some",
      d2: "some",
      d3: "some",
      d4: "some",
      d5: "some",
      notes: "",
    };
  }

  const data = state.robByStudy[pmid];
  robDomains.forEach((domain) => {
    const select = els.robGrid.querySelector(`select[data-domain="${domain.id}"]`);
    const note = els.robGrid.querySelector(`input[data-domain-note="${domain.id}"]`);
    if (select) select.value = data[domain.id] || "some";
    if (note) note.value = data[`${domain.id}Note`] || "";
  });
  els.robNotes.value = data.notes || "";
  renderRobEvidence();
  renderRobQa();
  updateRobSummary();
}

function saveRobAssessment() {
  const pmid = els.robStudySelect.value;
  if (!pmid || pmid === "尚未選取文獻") return;
  const entry = state.robByStudy[pmid] || {};
  robDomains.forEach((domain) => {
    const select = els.robGrid.querySelector(`select[data-domain="${domain.id}"]`);
    const note = els.robGrid.querySelector(`input[data-domain-note="${domain.id}"]`);
    entry[domain.id] = select ? select.value : "some";
    entry[`${domain.id}Note`] = note ? note.value : "";
  });
  entry.notes = els.robNotes.value;
  state.robByStudy[pmid] = entry;
  updateRobSummary();
}

function updateRobSummary() {
  const pmid = els.robStudySelect.value;
  if (!pmid || pmid === "尚未選取文獻") return;
  const entry = state.robByStudy[pmid] || {};
  const levels = Object.values(entry).filter((v) => ["low", "some", "high"].includes(v));
  let overall = "Low";
  if (levels.includes("high")) overall = "High";
  else if (levels.includes("some")) overall = "Some concerns";

  const auto = state.robAutoByStudy[pmid]?.overall || "";
  const qaState = state.robQaByStudy[pmid] || {};
  const qaLevels = robDomains.map((domain) => computeQaLevel(domain.id, qaState[domain.id] || []));
  const qaOverall = computeQaOverall(qaLevels);
  const qaAnswered = robDomains.some((domain) => (qaState[domain.id] || []).some(Boolean));

  const parts = [`ROB 2.0 整體判斷: ${overall}`];
  if (auto) parts.push(`Auto: ${auto}`);
  if (qaAnswered) parts.push(`Q&A: ${qaOverall}`);
  els.robSummary.textContent = parts.join(" | ");
  if (els.gradeAutoToggle && els.gradeAutoToggle.checked) {
    renderGrade();
  }
}

async function runAutoRob() {
  const selectedItems = state.results.filter((item) => state.selected.has(item.pmid));
  if (!selectedItems.length) {
    addMessage("bot", "請先選取文獻再進行自動評讀。");
    return;
  }
  try {
    const data = await apiPost("/api/rob", { studies: selectedItems });
    (data.assessments || []).forEach((assessment) => {
      state.robAutoByStudy[assessment.pmid] = assessment;
      state.robByStudy[assessment.pmid] = {
        d1: assessment.domains?.d1?.level || "some",
        d2: assessment.domains?.d2?.level || "some",
        d3: assessment.domains?.d3?.level || "some",
        d4: assessment.domains?.d4?.level || "some",
        d5: assessment.domains?.d5?.level || "some",
        notes: state.robByStudy[assessment.pmid]?.notes || "",
      };
    });
    renderRob();
  } catch (err) {
    addMessage("bot", `ROB 2.0 自動評讀失敗：${err.message}`);
  }
}

function renderGradeInputs() {
  els.gradeGrid.innerHTML = "";
  gradeFactors.forEach((factor) => {
    const wrapper = document.createElement("div");
    wrapper.className = "grade-item";
    wrapper.innerHTML = `
      <strong>${factor.title}</strong>
      <div class="hint">${factor.note}</div>
      <select data-grade="${factor.id}">
        <option value="0">無降級</option>
        <option value="1">-1 (嚴重)</option>
        <option value="2">-2 (非常嚴重)</option>
      </select>
    `;
    els.gradeGrid.appendChild(wrapper);
  });

  gradeUpgrades.forEach((factor) => {
    const wrapper = document.createElement("div");
    wrapper.className = "grade-item";
    wrapper.innerHTML = `
      <strong>升級: ${factor.title}</strong>
      <div class="hint">${factor.note}</div>
      <select data-upgrade="${factor.id}">
        <option value="0">不升級</option>
        <option value="1">+1</option>
        <option value="2">+2</option>
      </select>
    `;
    els.gradeGrid.appendChild(wrapper);
  });

  els.gradeGrid.addEventListener("change", renderGrade);
  renderGrade();
}

async function renderGrade() {
  const baseline = els.gradeBaseline.value;
  const downgrades = {};
  const upgrades = {};

  Array.from(els.gradeGrid.querySelectorAll("select[data-grade]")).forEach((select) => {
    downgrades[select.dataset.grade] = Number(select.value || 0);
  });
  Array.from(els.gradeGrid.querySelectorAll("select[data-upgrade]")).forEach((select) => {
    upgrades[select.dataset.upgrade] = Number(select.value || 0);
  });

  try {
    const signals = {
      robSummary: els.robSummary.textContent,
      i2: Number(els.gradeI2.value || 0),
      indirectness: els.gradeIndirectness.value,
      imprecisionNote: els.gradeImprecisionNote.value.trim(),
      largeEffect: Number(els.gradeLargeEffect.value || 0),
      knowledgeGap: els.gradeKnowledgeGap.checked,
    };
    const data = await apiPost("/api/grade", {
      baseline,
      downgrades,
      upgrades,
      signals,
      useAuto: els.gradeAutoToggle.checked,
    });
    state.grade = { baseline, downgrades, upgrades };
    const note = els.gradeImprecisionNote.value.trim();
    const extra = [];
    if (note) extra.push(`Imprecision: ${note}`);
    if (data.notes) extra.push(data.notes);
    const suffix = extra.length ? ` | ${extra.join(" | ")}` : "";
    els.gradeSummary.textContent = `GRADE 最終等級: ${data.grade} (降級 ${data.totalDowngrade}, 升級 ${data.totalUpgrade})${suffix}`;
  } catch (err) {
    els.gradeSummary.textContent = `GRADE 計算失敗：${err.message}`;
  }
}

async function generateReflection() {
  try {
    const context = buildReflectionContext();
    const data = await apiPost("/api/llm/reflection", { context });
    els.reflectionInput.value = data.reflection || defaultReflection;
  } catch (err) {
    addMessage("bot", `Reflection 產生失敗：${err.message}`);
  }
}

function buildReflectionContext() {
  const selectedItems = state.results.filter((item) => state.selected.has(item.pmid));
  const lines = [
    `問題: ${state.pico.question}`,
    `P: ${state.pico.P}`,
    `I: ${state.pico.I}`,
    `C: ${state.pico.C}`,
    `O: ${state.pico.O}`,
    `T: ${state.pico.T}`,
    `關鍵字: ${state.keywords}`,
    `納入文獻: ${selectedItems.length}`,
  ];
  selectedItems.slice(0, 5).forEach((item) => {
    lines.push(`- ${item.title} (${item.year})`);
  });
  return lines.join("\n");
}

async function generateReport() {
  const selectedItems = state.results.filter((item) => state.selected.has(item.pmid));
  try {
    const data = await apiPost("/api/report", {
      pico: state.pico,
      keywords: state.keywords,
      prisma: els.prismaSummary.textContent,
      filters: Array.from(els.filterGrid.querySelectorAll("input:checked")).map((input) => input.value),
      selectedStudies: selectedItems,
      robSummary: els.robSummary.textContent,
      gradeSummary: els.gradeSummary.textContent,
      reflection: els.reflectionInput.value.trim(),
    });
    els.reportOutput.value = data.report || "";
  } catch (err) {
    addMessage("bot", `報告產生失敗：${err.message}`);
  }
}

function resetAll() {
  state.pico = { question: "", P: "", I: "", C: "", O: "", T: "" };
  state.keywords = "";
  state.mesh = [];
  state.results = [];
  state.filtered = [];
  state.selected = new Set();
  state.robByStudy = {};
  state.robAutoByStudy = {};
  state.robQaByStudy = {};
  state.robHighlightTerm = "";
  state.counts = { total: 0, deduped: 0 };
  els.chatLog.innerHTML = "";
  seedIntro();
  syncInputsFromPico();
  els.keywordInput.value = "";
  renderMesh();
  setPicoStatus(false);
  renderResults();
  renderCompareTable();
  renderRobStudyOptions();
  renderRob();
  renderPrisma();
  if (els.gradeAutoToggle) els.gradeAutoToggle.checked = true;
  if (els.gradeI2) els.gradeI2.value = "";
  if (els.gradeIndirectness) els.gradeIndirectness.value = "none";
  if (els.gradeLargeEffect) els.gradeLargeEffect.value = "";
  if (els.gradeKnowledgeGap) els.gradeKnowledgeGap.checked = false;
  if (els.gradeImprecisionNote) els.gradeImprecisionNote.value = "";
  state.robHighlightTerm = "";
  if (els.robEvidenceText) els.robEvidenceText.textContent = "請先執行自動評讀並選取文獻。";
  renderGrade();
  els.reportOutput.value = "";
  els.reflectionInput.value = defaultReflection;
}

document.addEventListener("DOMContentLoaded", init);
