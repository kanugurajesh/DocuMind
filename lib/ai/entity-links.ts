// Decides which of a user's entities to link because their names are alike.
// Only names that share a word are compared, and the links per entity are
// limited, so the work doesn't grow with the square of the number of entities.

export interface NamedEntity {
  id: string;
  name: string;
  category: string;
}

export interface EntityLink {
  sourceId: string;
  targetId: string;
  type:
    | "SIMILAR_TO"
    | "SAME_AS"
    | "PROFESSIONAL_SIMILARITY"
    | "INDUSTRY_SIMILARITY"
    | "GEOGRAPHIC_CONTAINMENT";
  similarity: number;
}

// How many links of one type an entity can get at a time. Without a limit,
// every "University of ..." would be linked to every other one.
export const MAX_LINKS = 20;

// How many names to compare for each word of a name. Only matters for words that
// hundreds of names have: a pair that shares a rarer word is always found.
const MAX_PER_WORD = 200;

// Names with one of these words are linked to each other
const SHARED_TERMS: Record<
  string,
  { type: EntityLink["type"]; similarity: number; terms: string[] }
> = {
  PERSON: {
    type: "PROFESSIONAL_SIMILARITY",
    similarity: 0.6,
    terms: [
      "ceo",
      "cto",
      "manager",
      "director",
      "president",
      "founder",
      "engineer",
      "developer",
    ],
  },
  ORGANIZATION: {
    type: "INDUSTRY_SIMILARITY",
    similarity: 0.5,
    terms: [
      "tech",
      "technology",
      "software",
      "bank",
      "financial",
      "medical",
      "healthcare",
      "university",
      "college",
    ],
  },
};

const getWords = (name: string): string[] =>
  name.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? [];

// Whether one name appears in the other as whole words, so "Fresno" matches
// "Southwest Fresno" but "US" does not match "Houston"
export function containsName(name1: string, name2: string): boolean {
  return containsWords(getWords(name1), getWords(name2));
}

function containsWords(words1: string[], words2: string[]): boolean {
  const [shorter, longer] =
    words1.length <= words2.length ? [words1, words2] : [words2, words1];
  return (
    shorter.length > 0 &&
    longer.some((_, i) => shorter.every((word, k) => longer[i + k] === word))
  );
}

interface Match {
  index: number; // of the other entity
  overlap: number; // shared words as a part of all their words, from 0 to 1
  contained: boolean; // see containsName
}

// Finds the entities whose names share a word with a given name, optionally
// only those after a given index
function createNameIndex(entities: NamedEntity[]) {
  const names = entities.map(({ name }) => parseName(name));
  const byWord = new Map<string, number[]>();
  names.forEach(({ keys }, index) => {
    for (const key of keys) {
      const list = byWord.get(key);
      if (list) list.push(index);
      else byWord.set(key, [index]);
    }
  });

  return (name: string, after = -1): Match[] => {
    const { keys, parts, words } = parseName(name);
    const found = new Set<number>();
    for (const key of keys) {
      const list = byWord.get(key) ?? [];
      const start = firstAbove(list, after);
      for (const index of list.slice(start, start + MAX_PER_WORD)) {
        found.add(index);
      }
    }
    return Array.from(found, (index) => {
      const other = names[index];
      let shared = 0;
      for (const part of parts) if (other.parts.has(part)) shared++;
      return {
        index,
        overlap: shared / (parts.size + other.parts.size - shared),
        contained: containsWords(words, other.words),
      };
    });
  };
}

function parseName(name: string) {
  const parts = new Set(name.toLowerCase().split(/\s+/));
  const words = getWords(name);
  // Both, since they differ when there is punctuation, as in "Acme, Inc."
  return { parts, words, keys: new Set([...parts, ...words]) };
}

// Where the numbers above a limit start in an ascending list
function firstAbove(list: number[], limit: number): number {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (list[middle] > limit) high = middle;
    else low = middle + 1;
  }
  return low;
}

// Collects links up to the limit, so the best ones have to be added first
function createLinkList() {
  const links: EntityLink[] = [];
  const counts = new Map<string, number>();
  const add = (link: EntityLink) => {
    const keys = [link.sourceId, link.targetId].map(
      (id) => `${link.type}:${id}`,
    );
    if (keys.some((key) => (counts.get(key) ?? 0) >= MAX_LINKS)) return;
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    links.push(link);
  };
  return { links, add };
}

const bestFirst = (a: { similarity: number }, b: { similarity: number }) =>
  b.similarity - a.similarity;

// Links between the entities of one category
export function findClusterLinks(
  entities: NamedEntity[],
  category: string,
): EntityLink[] {
  const { links, add } = createLinkList();
  const findMatches = createNameIndex(entities);
  const shortFormsCount = category === "PERSON" || category === "ORGANIZATION";

  entities.forEach((entity, i) => {
    const matches = findMatches(entity.name, i); // each pair once

    // A shorter form of the same name ("Woodward" / "Ralph Woodward") is
    // likely related, but not certain enough to call the two the same entity
    const similar = matches
      .map(({ index, overlap, contained }) => ({
        target: entities[index],
        similarity:
          shortFormsCount &&
          contained &&
          entities[index].name.toLowerCase() !== entity.name.toLowerCase()
            ? 0.75
            : overlap,
      }))
      .filter(({ similarity }) => similarity > 0.4 && similarity <= 0.8)
      .sort(bestFirst);
    for (const { target, similarity } of similar) {
      add({
        sourceId: entity.id,
        targetId: target.id,
        type: "SIMILAR_TO",
        similarity,
      });
    }

    if (category === "LOCATION") {
      for (const { index, contained } of matches) {
        if (!contained) continue;
        add({
          sourceId: entity.id,
          targetId: entities[index].id,
          type: "GEOGRAPHIC_CONTAINMENT",
          similarity: 0.7,
        });
      }
    }
  });

  const shared = SHARED_TERMS[category];
  if (shared) {
    const pairs = new Set<string>(); // some share two terms
    for (const term of shared.terms) {
      const group = entities.filter(({ name }) =>
        name.toLowerCase().includes(term),
      );
      // To the next ones only: linking all pairs of a large group would take
      // too long even to list
      group.forEach((source, i) => {
        for (const target of group.slice(i + 1, i + 1 + MAX_LINKS)) {
          const pair = `${source.id}:${target.id}`;
          if (pairs.has(pair)) continue;
          pairs.add(pair);
          add({
            sourceId: source.id,
            targetId: target.id,
            type: shared.type,
            similarity: shared.similarity,
          });
        }
      });
    }
  }

  return links;
}

// Links from a document's entities to those the user already has, of the same
// category
export function findResolutionLinks(
  newEntities: NamedEntity[],
  existing: NamedEntity[],
): EntityLink[] {
  const { links, add } = createLinkList();
  const findMatches = createNameIndex(existing);

  for (const entity of newEntities) {
    const similar = findMatches(entity.name)
      .filter(({ index }) => existing[index].id !== entity.id)
      .map(({ index, overlap }) => ({
        target: existing[index],
        similarity: Math.min(1, 0.3 + overlap * 0.7), // 0.3 for the category
      }))
      .filter(({ similarity }) => similarity > 0.6)
      .sort(bestFirst);
    for (const { target, similarity } of similar) {
      add({
        sourceId: entity.id,
        targetId: target.id,
        type: similarity > 0.8 ? "SAME_AS" : "SIMILAR_TO",
        similarity,
      });
    }
  }

  return links;
}
