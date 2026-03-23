const path = require("path");
const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");

const { draftPico, picoToText, buildKeywordString, generateSearchStrategy } = require("./services/pico");
const { suggestMeshTerms, suggestMeshForPico } = require("./services/mesh");
const { searchPubMed } = require("./services/pubmed");
const { autoRobAssessment } = require("./services/rob");
const { computeGrade } = require("./services/grade");
const { llmReflection } = require("./services/llm");
const { generateReport } = require("./services/report");
const { loadModel } = require("./services/ml");

dotenv.config();

const app = express();
const port = process.env.PORT || 5173;
const mlModel = loadModel();

app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/pico", async (req, res) => {
  try {
    const question = req.body?.question || "";
    const pico = question ? await draftPico(question) : req.body?.pico || {};

    // Generate search strategy (MeSH + text words + steps)
    const searchResult = await generateSearchStrategy(pico);

    // Keep backward compatibility: also generate mesh and keywords
    const mesh = await suggestMeshForPico(pico);
    const keywords = buildKeywordString(pico, mesh);

    res.json({
      pico,
      mesh,
      keywords,
      searchStrategy: searchResult.strategy,
      searchSteps: searchResult.steps
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/mesh", async (req, res) => {
  try {
    const pico = req.body?.pico || {};
    const text = req.body?.text || picoToText(pico);
    const mesh =
      (pico && Object.values(pico).some(Boolean) ? await suggestMeshForPico(pico) : null) ||
      (await suggestMeshTerms(text));
    const keywords = buildKeywordString(pico, mesh);
    res.json({ mesh, keywords });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/search", async (req, res) => {
  try {
    const { keywords, maxResults, translate, translateMax, dedupeThreshold } = req.body || {};
    const data = await searchPubMed({
      keywords,
      maxResults: Number(maxResults || 20),
      translate: Boolean(translate),
      translateMax: Number(translateMax || 8),
      dedupeThreshold: Number(dedupeThreshold || 0.92),
      mlModel,
    });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/rob", (req, res) => {
  try {
    const studies = req.body?.studies || [];
    const assessments = studies.map((study) => {
      const text = `${study.title || ""} ${study.abstractEn || ""}`;
      return {
        pmid: study.pmid,
        ...autoRobAssessment(text),
      };
    });
    res.json({ assessments });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/grade", (req, res) => {
  try {
    const { baseline, downgrades, upgrades, signals, useAuto } = req.body || {};
    res.json(computeGrade({ baseline, downgrades, upgrades, signals, useAuto }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/llm/reflection", async (req, res) => {
  try {
    const { context } = req.body || {};
    const result = await llmReflection(context || "");
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/report", (req, res) => {
  try {
    const report = generateReport(req.body || {});
    res.json({ report });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.use(express.static(path.join(__dirname, "..")));

app.listen(port, () => {
  console.log(`MedPICO Assistant running on http://localhost:${port}`);
});
