/**
 * Question Stem Normalization & Jaccard Similarity Deduplication
 * Ensures zero repeated or slightly rephrased questions inside a single test.
 */

export function normalizeQuestionStem(text: string): string {
  return String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\$\$?|\(|\)|\\\[|\\\]/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTokenSet(normalized: string): Set<string> {
  const words = normalized.split(' ').filter((w) => w.length > 1);
  return new Set(words);
}

export function stemJaccardSimilarity(stemA: string, stemB: string): number {
  const normA = normalizeQuestionStem(stemA);
  const normB = normalizeQuestionStem(stemB);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const setA = getTokenSet(normA);
  const setB = getTokenSet(normB);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  setA.forEach((tok) => {
    if (setB.has(tok)) intersection++;
  });
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function isDuplicateQuestionStem(
  candidateStem: string,
  existingStems: string[],
  threshold = 0.65
): boolean {
  const candidateNorm = normalizeQuestionStem(candidateStem);
  if (!candidateNorm) return true;

  for (const existing of existingStems) {
    const existingNorm = normalizeQuestionStem(existing);
    if (!existingNorm) continue;
    if (candidateNorm === existingNorm) return true;
    if (stemJaccardSimilarity(candidateNorm, existingNorm) > threshold) {
      return true;
    }
  }
  return false;
}

export function createUniqueQuestionId(
  testId: string,
  questionIndexZeroBased: number
): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 6)
      : Math.random().toString(36).slice(2, 8);
  return `q_${testId}_${questionIndexZeroBased + 1}_${rand}`;
}
