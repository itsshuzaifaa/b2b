import { extractKeywords, normalizeBarcode } from './match-types';

type Request = { product_name: string; barcode_or_sku?: string | null };
type Product = { title: string; brand?: string | null; barcode_or_sku?: string | null };

function bigrams(token: string): Set<string> {
  const grams = new Set<string>();
  if (token.length === 1) grams.add(`=${token}`);
  for (let i = 0; i + 1 < token.length; i++) grams.add(token.slice(i, i + 2));
  return grams;
}

/** Find a superset of possible matches before running the full matcher. */
export function createMatchCandidateIndex<T extends Request>(requests: T[]) {
  const noBarcode: T[] = [];
  const barcodes = new Map<string, number[]>();
  const tokenRequests = new Map<string, number[]>();
  const gramTokens = new Map<string, Set<string>>();
  requests.forEach((request, index) => {
    const barcode = normalizeBarcode(request.barcode_or_sku);
    if (!barcode) noBarcode.push(request);
    if (barcode) {
      const indexes = barcodes.get(barcode) || [];
      indexes.push(index);
      barcodes.set(barcode, indexes);
    }
    for (const token of extractKeywords(request.product_name)) {
      let indexes = tokenRequests.get(token);
      if (!indexes) {
        indexes = [];
        tokenRequests.set(token, indexes);
        for (const gram of bigrams(token)) {
          const tokens = gramTokens.get(gram) || new Set<string>();
          tokens.add(token);
          gramTokens.set(gram, tokens);
        }
      }
      indexes.push(index);
    }
  });

  return (product: Product): T[] => {
    const code = normalizeBarcode(product.barcode_or_sku);
    if (code) {
      const exact = (barcodes.get(code) || []).map(index => requests[index]);
      return exact.concat(noBarcode);
    }
    const indexes = new Set<number>();
    for (const token of extractKeywords(`${product.brand || ''} ${product.title || ''}`)) {
      const possibleTokens = new Set<string>();
      for (const gram of bigrams(token)) {
        for (const candidate of gramTokens.get(gram) || []) possibleTokens.add(candidate);
      }
      for (const candidate of possibleTokens) {
        if (token.includes(candidate) || candidate.includes(token)) {
          for (const index of tokenRequests.get(candidate) || []) indexes.add(index);
        }
      }
    }
    return [...indexes].sort((a, b) => a - b).map((index) => requests[index]);
  };
}
