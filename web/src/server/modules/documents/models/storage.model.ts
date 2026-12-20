import "server-only";

/** The characters Storage accepts in an object key; anything else becomes "_". */
const UNSAFE_KEY_CHARS = /[^A-Za-z0-9_!\-.*'() &$@=;:+,?]/g;

/**
 * A key Storage accepts that still reads like the file name: "Học phí [Đợt 1].pdf" becomes
 * "Hoc phi _Dot 1_.pdf". Storage refuses non-ASCII keys, and Vietnamese names are the norm here.
 * The same rule as storage_name() in scripts/load-drive-files.py, so both write the same paths.
 * The name shown to people stays in documents.name; this is only where the bytes live.
 */
export function storageName(name: string): string {
  const folded = name.replaceAll("đ", "d").replaceAll("Đ", "D").normalize("NFKD");
  const plain = folded.replace(/\p{M}/gu, "");
  return plain.replace(UNSAFE_KEY_CHARS, "_");
}

/** `<documentId>/<storage name>`: the id keeps every path unique, whatever the name. */
export function storagePath(documentId: string, name: string): string {
  return `${documentId}/${storageName(name)}`;
}
