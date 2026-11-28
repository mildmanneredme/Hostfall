export function entryFiles(html: string): string[];
export function measure(distDir: string): { files: string[]; bytes: number };
export function check(
  distDir: string,
  budgetKB: number,
): { ok: boolean; kb: number; budgetKB: number; files: string[] };
