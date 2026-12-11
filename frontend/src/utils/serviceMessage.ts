// Apply only to application diagnostics. Keep questions, submissions and source text verbatim.
export function serviceMessage(message: string): string {
  return message
    .replace(/\bGEMINI_API_KEY\b/gi, "the grading service API key")
    .replace(/\bGEMINI_MODEL\b/gi, "the grading model setting")
    .replace(/\bgemini(?:-[a-z0-9.]+)+\b/gi, "the configured model")
    .replace(/\bGemini\b/gi, "AI service");
}
