export interface PrepareChatMarkdownOptions {
  stripPlanJson?: boolean;
}

/**
 * Normalizes agent chat prose before Markdown rendering.
 * When `stripPlanJson` is true (used when PlanCard is rendered below), strips
 * the fenced ```json block so the user sees clean overview text + PlanCard.
 */
export function prepareChatMarkdown(
  content: string,
  options?: PrepareChatMarkdownOptions
): string {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!options?.stripPlanJson) {
    return normalized;
  }

  return normalized
    .replace(/```(?:json)?\s*[\s\S]*?```/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
