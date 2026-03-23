const fs = require("fs");
const path = require("path");
const { tokenize } = require("./utils");

const MODEL_PATH = path.join(__dirname, "..", "..", "ml", "model.json");

function loadModel() {
  try {
    const raw = fs.readFileSync(MODEL_PATH, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    return null;
  }
}

function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

function scoreWithModel(text, model) {
  if (!model || !model.vocab || !model.weights) return null;
  const tokens = tokenize(text);
  if (!tokens.length) return null;

  const counts = new Map();
  tokens.forEach((token) => {
    counts.set(token, (counts.get(token) || 0) + 1);
  });

  let score = model.bias || 0;
  model.vocab.forEach((term, idx) => {
    const weight = model.weights[idx] || 0;
    const tf = counts.get(term) || 0;
    score += weight * tf;
  });

  return Math.round(sigmoid(score) * 100);
}

function heuristicScore(text, keywords) {
  const tokens = tokenize(keywords);
  const corpus = tokenize(text).join(" ");
  if (!tokens.length) return 50;
  let hits = 0;
  tokens.forEach((token) => {
    if (corpus.includes(token)) hits += 1;
  });
  const ratio = hits / tokens.length;
  return Math.round(Math.min(1, 0.4 + ratio * 0.6) * 100);
}

module.exports = {
  loadModel,
  scoreWithModel,
  heuristicScore,
};
