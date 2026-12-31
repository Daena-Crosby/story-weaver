/**
 * A word is a run between whitespace or en/em dashes containing a letter or digit.
 * Must stay in step with private.count_words in the database, which is authoritative.
 */
export function countWords(text: string): number {
  return text.split(/[\s\u2013\u2014]+/u).filter((part) => /[\p{L}\p{N}]/u.test(part)).length;
}
