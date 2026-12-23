const ABSTAIN_PATTERNS = [
  /\b(?:does|do|did) not (?:\w+ ){0,3}(?:contain|provide|mention|specify|include|state|say|indicate|address|discuss|give|have)\b/,
  /\b(?:doesn't|don't|didn't) (?:\w+ ){0,3}(?:contain|provide|mention|specify|include|state|say|indicate|address|discuss|give|have)\b/,
  /\b(?:no|not enough|insufficient) (?:\w+ ){0,3}(?:information|mention|evidence|details?|context)\b/,
  /\b(?:cannot|can't|unable to|not possible to) (?:\w+ ){0,2}(?:answer|determine|find|say|provide|identify)\b/,
  /\b(?:is|are|was|were) not (?:\w+ )?(?:mentioned|provided|specified|stated|given|included|discussed|available|found)\b/,
];

// Did the model say the documents don't answer the question?
export function isAbstention(answer: string): boolean {
  const text = answer.toLowerCase().replace(/[’‘]/g, "'");
  return ABSTAIN_PATTERNS.some((pattern) => pattern.test(text));
}
