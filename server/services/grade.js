const gradeScale = ["Very Low", "Low", "Moderate", "High"];
const downgradeKeys = ["risk", "inconsistency", "indirectness", "imprecision"];
const upgradeKeys = ["large", "gap"];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function toNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function parseRobSummary(text = "") {
  const lower = text.toLowerCase();
  if (lower.includes("high")) return 2;
  if (lower.includes("some")) return 1;
  if (lower.includes("low")) return 0;
  return 0;
}

function parseImprecision(note = "") {
  const lower = note.toLowerCase();
  if (/(非常嚴重|very serious|extremely|極度)/.test(lower)) return 2;
  if (/(嚴重|serious|過寬|wide|跨越|樣本不足|small sample)/.test(lower)) return 1;
  return 0;
}

function computeAutoDowngrades(signals = {}) {
  const auto = { risk: 0, inconsistency: 0, indirectness: 0, imprecision: 0 };
  if (signals.robSummary) {
    auto.risk = parseRobSummary(signals.robSummary);
  }

  const i2 = toNumber(signals.i2);
  if (i2 >= 75) auto.inconsistency = 2;
  else if (i2 >= 50) auto.inconsistency = 1;

  if (signals.indirectness === "very") auto.indirectness = 2;
  else if (signals.indirectness === "serious") auto.indirectness = 1;

  if (signals.imprecisionLevel) {
    auto.imprecision = clamp(toNumber(signals.imprecisionLevel), 0, 2);
  } else if (signals.imprecisionNote) {
    auto.imprecision = parseImprecision(signals.imprecisionNote);
  }

  return auto;
}

function computeAutoUpgrades(signals = {}, baseline = "High") {
  const auto = { large: 0, gap: 0 };
  if (baseline === "High") return auto;

  const largeEffect = toNumber(signals.largeEffect);
  if (largeEffect >= 5) auto.large = 2;
  else if (largeEffect >= 2) auto.large = 1;

  if (signals.knowledgeGap) auto.gap = 1;

  return auto;
}

function mergeOverrides(auto, manual, useAuto, keys) {
  const used = {};
  keys.forEach((key) => {
    const manualValue = toNumber(manual?.[key]);
    if (!useAuto) {
      used[key] = manualValue;
      return;
    }
    if (manualValue > 0) {
      used[key] = manualValue;
      return;
    }
    used[key] = toNumber(auto?.[key]);
  });
  return used;
}

function sumValues(obj) {
  return Object.values(obj).reduce((a, b) => a + toNumber(b), 0);
}

function buildNotes({ autoDowngrades, autoUpgrades, usedDowngrades, usedUpgrades, signals, useAuto }) {
  if (!useAuto) return "";
  const parts = [];
  if (autoDowngrades.risk) parts.push(`ROB2 提示 -${autoDowngrades.risk}`);
  if (autoDowngrades.inconsistency) parts.push(`I2 提示 -${autoDowngrades.inconsistency}`);
  if (autoDowngrades.indirectness) parts.push(`間接性 -${autoDowngrades.indirectness}`);
  if (autoDowngrades.imprecision) parts.push(`不精確性 -${autoDowngrades.imprecision}`);
  if (autoUpgrades.large) parts.push(`大效果 +${autoUpgrades.large}`);
  if (autoUpgrades.gap) parts.push(`Knowledge Gap +${autoUpgrades.gap}`);

  if (!parts.length) return "";
  return `Auto: ${parts.join(" | ")}`;
}

function computeGrade({ baseline = "High", downgrades = {}, upgrades = {}, signals = {}, useAuto = false }) {
  const autoDowngrades = computeAutoDowngrades(signals);
  const autoUpgrades = computeAutoUpgrades(signals, baseline);
  const usedDowngrades = mergeOverrides(autoDowngrades, downgrades, useAuto, downgradeKeys);
  const usedUpgrades = mergeOverrides(autoUpgrades, upgrades, useAuto, upgradeKeys);

  const baseIndex = baseline === "High" ? 3 : 1;
  const totalDowngrade = sumValues(usedDowngrades);
  const totalUpgrade = sumValues(usedUpgrades);
  const index = clamp(baseIndex - totalDowngrade + totalUpgrade, 0, 3);

  return {
    grade: gradeScale[index],
    totalDowngrade,
    totalUpgrade,
    usedDowngrades,
    usedUpgrades,
    autoDowngrades,
    autoUpgrades,
    notes: buildNotes({ autoDowngrades, autoUpgrades, usedDowngrades, usedUpgrades, signals, useAuto }),
  };
}

module.exports = {
  computeGrade,
};
