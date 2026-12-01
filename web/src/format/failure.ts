const MESSAGES: Record<string, string> = {
  extractor_timeout: 'Extraction took too long',
  extractor_unreachable: "The extractor wasn't reachable",
  stalled: 'Extraction stopped unexpectedly',
  invalid_extractor_response: 'The extractor returned something unreadable',
};

export function failureMessage(code: string | null): string {
  return (code && MESSAGES[code]) || 'Extraction failed';
}
