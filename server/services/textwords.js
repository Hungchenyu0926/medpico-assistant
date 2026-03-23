const { callOpenAI, callGemini } = require("./llm");

/**
 * Generate text words (keywords) for a PICO field using LLM
 * @param {string} fieldValue - The value of the PICO field (e.g., "older adults living alone")
 * @param {string} fieldType - The type of field (P, I, C, O, or T)
 * @returns {Promise<string[]>} Array of text words with wildcard support
 */
async function generateTextWords(fieldValue, fieldType) {
    if (!fieldValue || !fieldValue.trim()) return [];

    const fieldNames = {
        P: "Population",
        I: "Intervention",
        C: "Comparison",
        O: "Outcome",
        T: "Timeframe",
    };

    const prompt = `Generate 5-10 relevant English keywords for the following PICO ${fieldNames[fieldType] || fieldType} field.
Include synonyms, variations, and truncated forms using the asterisk (*) wildcard for suffix matching (e.g., "intervention*" matches "interventions", "interventional").

Field content: "${fieldValue}"

Requirements:
- Return ONLY the keywords, one per line
- Use lowercase
- Include wildcard (*) where appropriate for word variations
- Include both single words and common phrases
- Focus on terms that would appear in PubMed titles/abstracts

Example output format:
older adult*
elderly
senior*
aged person*
geriatric patient*`;

    try {
        // Try Gemini first (usually faster and free)
        let response = await callGemini(prompt);

        // Fallback to OpenAI if Gemini fails
        if (!response || response.trim().length === 0) {
            response = await callOpenAI(prompt);
        }

        if (!response) return [];

        // Parse response into array of keywords
        const keywords = response
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.length > 0 && !line.startsWith("#") && !line.startsWith("-"))
            .slice(0, 10); // Limit to 10 keywords

        return keywords;
    } catch (err) {
        console.error(`Failed to generate text words for ${fieldType}:`, err.message);
        return [];
    }
}

/**
 * Generate common comparison text words if C field is empty
 * @returns {string[]}
 */
function getDefaultComparisonWords() {
    return ["usual care", "standard care", "control group*", "placebo", "no intervention", "waitlist control"];
}

module.exports = {
    generateTextWords,
    getDefaultComparisonWords,
};
