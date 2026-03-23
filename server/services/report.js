function generateReport({
  pico,
  keywords,
  prisma,
  filters,
  selectedStudies,
  robSummary,
  gradeSummary,
  reflection,
}) {
  const lines = [];
  lines.push("PRISMA 2020 報告摘要");
  if (prisma) lines.push(prisma);
  lines.push("");
  lines.push("PICO-T");
  lines.push(`P: ${pico?.P || ""}`);
  lines.push(`I: ${pico?.I || ""}`);
  lines.push(`C: ${pico?.C || ""}`);
  lines.push(`O: ${pico?.O || ""}`);
  lines.push(`T: ${pico?.T || ""}`);
  lines.push("");
  lines.push("關鍵字串");
  lines.push(keywords || "");
  lines.push("");
  if (filters?.length) {
    lines.push("篩選條件");
    lines.push(filters.join(", "));
    lines.push("");
  }
  lines.push("ROB 2.0");
  lines.push(robSummary || "");
  lines.push("");
  lines.push("GRADE");
  lines.push(gradeSummary || "");
  lines.push("");
  lines.push("結論");
  lines.push(`證據等級結論: ${gradeSummary || ""}`);
  const gradeText = String(gradeSummary || "").toLowerCase();
  let recommendation = "建議: 需更多研究以確認效果，臨床應審慎使用。";
  let implication = "臨床意涵: 目前證據不足以支持廣泛推廣。";
  if (gradeText.includes("high") || gradeText.includes("moderate")) {
    recommendation = "建議: 證據品質較佳，可考慮納入臨床決策。";
    implication = "臨床意涵: 具一定可信度，可作為臨床參考。";
  } else if (gradeText.includes("low") && !gradeText.includes("very")) {
    recommendation = "建議: 證據有限，需結合臨床判斷與病人偏好。";
    implication = "臨床意涵: 謹慎採用並持續追蹤新的研究。";
  } else if (gradeText.includes("very low")) {
    recommendation = "建議: 證據品質非常低，暫不建議作為主要依據。";
    implication = "臨床意涵: 適合列為研究方向與知識缺口。";
  }
  lines.push(recommendation);
  lines.push(implication);
  lines.push("");
  lines.push("LLM Reflection");
  lines.push(reflection || "");
  lines.push("");
  lines.push("納入文獻");
  (selectedStudies || []).forEach((item, index) => {
    lines.push(`${index + 1}. ${item.title} (${item.year}) - PMID ${item.pmid}`);
  });

  return lines.join("\n");
}

module.exports = {
  generateReport,
};
