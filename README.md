# MedPICO Assistant

醫療研究導向聊天機器人：臨床問題 → PICO‑T → PubMed/MeSH 檢索 → ROB 2.0 + GRADE → PRISMA 2020 報告。

## 需求
- Node.js 18+
- （選用）Python 3.10+ 以訓練 ML 模型

## 啟動
1. 建立環境檔：
   - 複製 `.env.example` 成 `.env`
   - 填入 `OPENAI_API_KEY`、`GEMINI_API_KEY`（可擇一）
   - （選用）填入 `NCBI_API_KEY` 以提升 PubMed 速率
2. 安裝依賴：
   - `npm install`
3. 啟動：
   - `npm run dev`
4. 開啟 `http://localhost:5173`

## 環境變數
- `PICO_LLM`（預設 `auto`）：控制是否用 LLM 草擬 PICO；設 `off` 關閉、`on` 強制開啟，只要有 API 金鑰即可。
- `PICO_LLM_PROVIDER`（預設 `auto`）：`openai` / `gemini` / `auto`，決定要優先呼叫哪套模型。
- `PICO_TRANSLATE_TO_EN`（預設 `true`）：遇到繁體中文問題時，先翻譯成英文再丟給 LLM 拆解。
- `PUBMED_TRANSLATE_KEYWORDS`（預設 `auto`）：自動把輸入的檢索關鍵字翻成英文再搜尋 PubMed，設 `off` 跳過翻譯。
- `PUBMED_TRANSLATE_KEYWORDS_TARGET`（預設 `English`）：翻譯後使用的語言名稱，可以改成 `English (US)` 或其他語系。

## 功能更新
- 輸入研究問題後，系統會自動拆解成 PICO‑T 並翻譯成英文（有 LLM 金鑰時），避免中英文混用造成檢索遺漏。
- 確認 PICO 後，PubMed 檢索關鍵字會自動彙整各 PICO 段落的英文 MeSH 可能詞並組成查詢字串，可直接用於 PubMed。

## ML 模型訓練（選用）
- 編輯 `ml/sample_train.csv` 或改成你的訓練資料
- 於專案根目錄執行：
  - `python ml/train.py`
- 會覆寫 `ml/model.json`，後端即使用新模型分數

## 注意事項
- 若未設定 LLM 金鑰，系統會回傳提示訊息。
- PubMed 摘要翻譯會根據 LLM 金鑰執行，未啟用時將顯示「尚未翻譯」。
- PubMed / MeSH 會使用本地快取以降低重複請求，快取檔位於 `server/.cache/`。
- GRADE 可勾選「自動套用規則」，並可輸入 `I2`、間接性、Large Effect、Knowledge Gap 以輔助評級。
- ROB 2.0 提供自動評讀命中關鍵字說明與 Q&A 問答流程，可套用問答結果到評讀結果。
- ROB 2.0 命中關鍵字可點擊高亮於「證據片段」，支援快速核對。
