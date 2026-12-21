function editDistance(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost,
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function words(value: string) {
  return value
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function singular(word: string) {
  if (word.length > 3 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("es")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s")) return word.slice(0, -1);
  return word;
}

/** True when every typed word loosely matches a word in the label (plurals and small typos allowed). */
export function fuzzyMatches(query: string, label: string) {
  const typed = words(query);
  const target = words(label);
  if (typed.length === 0) return false;
  return typed.every((word) => {
    const limit = word.length <= 3 ? 0 : word.length <= 5 ? 1 : 2;
    return [word, singular(word)].some((variant) =>
      target.some(
        (candidate) =>
          candidate.includes(variant) ||
          editDistance(variant, candidate, limit) <= limit ||
          (candidate.length > variant.length &&
            editDistance(variant, candidate.slice(0, variant.length), limit) <= limit),
      ),
    );
  });
}
