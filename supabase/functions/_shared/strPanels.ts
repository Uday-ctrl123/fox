export type StrAllelePair = [number, number];

export interface StrPanelProfile {
  panel_version: string;
  loci: Record<string, StrAllelePair>;
}

export const STR_PANEL_VERSION = 'CODIS-13-SYNTHETIC-v1';
export const DNA_MATCH_THRESHOLD = 0.85;

export const CODIS_13_LOCI = [
  { name: 'CSF1PO', minRepeat: 6, maxRepeat: 16 },
  { name: 'FGA', minRepeat: 17, maxRepeat: 30 },
  { name: 'TH01', minRepeat: 4, maxRepeat: 11 },
  { name: 'TPOX', minRepeat: 6, maxRepeat: 13 },
  { name: 'vWA', minRepeat: 11, maxRepeat: 21 },
  { name: 'D3S1358', minRepeat: 12, maxRepeat: 20 },
  { name: 'D5S818', minRepeat: 7, maxRepeat: 16 },
  { name: 'D7S820', minRepeat: 6, maxRepeat: 15 },
  { name: 'D8S1179', minRepeat: 8, maxRepeat: 19 },
  { name: 'D13S317', minRepeat: 8, maxRepeat: 15 },
  { name: 'D16S539', minRepeat: 8, maxRepeat: 15 },
  { name: 'D18S51', minRepeat: 9, maxRepeat: 26 },
  { name: 'D21S11', minRepeat: 24, maxRepeat: 38 },
] as const;

export function normalizeAllelePair(pair: StrAllelePair): StrAllelePair {
  return pair[0] <= pair[1] ? [pair[0], pair[1]] : [pair[1], pair[0]];
}

export function validateStrProfile(profile: unknown): {
  valid: boolean;
  errors: string[];
  normalized?: StrPanelProfile;
} {
  if (!profile || typeof profile !== 'object') {
    return { valid: false, errors: ['STR profile payload must be an object.'] };
  }
  const obj = profile as { panel_version?: unknown; loci?: Record<string, unknown> };
  if (!obj.loci || typeof obj.loci !== 'object') {
    return { valid: false, errors: ['STR profile must include loci map.'] };
  }

  const errors: string[] = [];
  const normalizedLoci: Record<string, StrAllelePair> = {};

  for (const locus of CODIS_13_LOCI) {
    const raw = obj.loci[locus.name];
    if (!Array.isArray(raw) || raw.length !== 2) {
      errors.push(`Locus ${locus.name} requires 2 integer allele values.`);
      continue;
    }
    const a1 = Number(raw[0]);
    const a2 = Number(raw[1]);
    if (
      !Number.isInteger(a1) ||
      !Number.isInteger(a2) ||
      a1 < locus.minRepeat ||
      a1 > locus.maxRepeat ||
      a2 < locus.minRepeat ||
      a2 > locus.maxRepeat
    ) {
      errors.push(`Locus ${locus.name} alleles out of range (${locus.minRepeat}-${locus.maxRepeat}).`);
      continue;
    }
    normalizedLoci[locus.name] = normalizeAllelePair([a1, a2]);
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    normalized: {
      panel_version: typeof obj.panel_version === 'string' ? obj.panel_version : STR_PANEL_VERSION,
      loci: normalizedLoci,
    },
  };
}

export function compareStrProfiles(
  query: StrPanelProfile,
  reference: StrPanelProfile,
): { matchedLoci: number; totalLoci: number; score: number } {
  let matchedAlleles = 0;
  let matchedLoci = 0;
  const totalLoci = CODIS_13_LOCI.length;

  for (const locus of CODIS_13_LOCI) {
    const qRaw = query.loci[locus.name];
    const rRaw = reference.loci[locus.name];
    if (!qRaw || !rRaw) continue;
    const q = normalizeAllelePair(qRaw);
    const r = normalizeAllelePair(rRaw);

    if (q[0] === r[0] && q[1] === r[1]) {
      matchedAlleles += 2;
      matchedLoci += 1;
    } else if (q[0] === r[0] || q[0] === r[1] || q[1] === r[0] || q[1] === r[1]) {
      matchedAlleles += 1;
    }
  }

  return {
    matchedLoci,
    totalLoci,
    score: Number((matchedAlleles / (totalLoci * 2)).toFixed(4)),
  };
}
