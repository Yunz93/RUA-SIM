export const prompt =
  'Return ONLY one JSON object with exactly these fields: {"skill":"pick_place","target":"<target id>","destination":"<destination id>"}. Use the IDs from the supplied objects. Resolve Chinese or English instructions. If ambiguous, unsupported or impossible, return {}. Never send motion commands.';
