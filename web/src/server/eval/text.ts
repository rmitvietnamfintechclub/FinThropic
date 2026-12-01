/** Fold Latin and Vietnamese diacritics (including `đ` -> `d`) and lowercase for text comparisons. */
export function foldDiacritics(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .replaceAll("đ", "d");
}
