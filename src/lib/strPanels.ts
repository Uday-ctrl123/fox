import type { StrAllelePair, StrPanelProfile } from '../types/medbridge';

export const STR_PANEL_VERSION = 'CODIS-13-SYNTHETIC-v1';

export interface StrLocusDefinition {
  name: string;
  chromosome: string;
  minRepeat: number;
  maxRepeat: number;
}

export const CODIS_13_LOCI: StrLocusDefinition[] = [
  { name: 'CSF1PO', chromosome: '5q33.1', minRepeat: 6, maxRepeat: 16 },
  { name: 'FGA', chromosome: '4q31.3', minRepeat: 17, maxRepeat: 30 },
  { name: 'TH01', chromosome: '11p15.5', minRepeat: 4, maxRepeat: 11 },
  { name: 'TPOX', chromosome: '2p25.3', minRepeat: 6, maxRepeat: 13 },
  { name: 'vWA', chromosome: '12p13.31', minRepeat: 11, maxRepeat: 21 },
  { name: 'D3S1358', chromosome: '3p21.31', minRepeat: 12, maxRepeat: 20 },
  { name: 'D5S818', chromosome: '5q23.2', minRepeat: 7, maxRepeat: 16 },
  { name: 'D7S820', chromosome: '7q21.11', minRepeat: 6, maxRepeat: 15 },
  { name: 'D8S1179', chromosome: '8q24.13', minRepeat: 8, maxRepeat: 19 },
  { name: 'D13S317', chromosome: '13q31.1', minRepeat: 8, maxRepeat: 15 },
  { name: 'D16S539', chromosome: '16q24.1', minRepeat: 8, maxRepeat: 15 },
  { name: 'D18S51', chromosome: '18q21.33', minRepeat: 9, maxRepeat: 26 },
  { name: 'D21S11', chromosome: '21q21.1', minRepeat: 24, maxRepeat: 38 },
];

export const DNA_MATCH_THRESHOLD = 0.85;

export function normalizeAllelePair(pair: StrAllelePair): StrAllelePair {
  return pair[0] <= pair[1] ? [pair[0], pair[1]] : [pair[1], pair[0]];
}

export function validateStrProfile(profile: StrPanelProfile): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!profile || typeof profile !== 'object' || !profile.loci) {
    return { valid: false, errors: ['STR profile object with loci is required.'] };
  }

  for (const locus of CODIS_13_LOCI) {
    const pair = profile.loci[locus.name];
    if (!Array.isArray(pair) || pair.length !== 2) {
      errors.push(`Locus ${locus.name} must contain exactly 2 allele numbers.`);
      continue;
    }
    for (const allele of pair) {
      if (
        typeof allele !== 'number' ||
        Number.isNaN(allele) ||
        allele < locus.minRepeat ||
        allele > locus.maxRepeat
      ) {
        errors.push(
          `Locus ${locus.name} allele ${String(allele)} out of synthetic range (${locus.minRepeat}-${locus.maxRepeat}).`,
        );
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Compares two 13-locus synthetic STR profiles.
 * Note: This is an academic simulation using allele-pair overlap, NOT forensic likelihood-ratio calculation.
 */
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

    let locusMatches = 0;
    if (q[0] === r[0] && q[1] === r[1]) {
      locusMatches = 2;
      matchedLoci += 1;
    } else if (q[0] === r[0] || q[0] === r[1] || q[1] === r[0] || q[1] === r[1]) {
      locusMatches = 1;
    }
    matchedAlleles += locusMatches;
  }

  const score = Number((matchedAlleles / (totalLoci * 2)).toFixed(4));
  return { matchedLoci, totalLoci, score };
}

export function generateSyntheticStrProfile(seed?: number): StrPanelProfile {
  let state = seed ?? Math.floor(Math.random() * 100000) + 1;
  const nextRand = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };

  const loci: Record<string, StrAllelePair> = {};
  for (const locus of CODIS_13_LOCI) {
    const span = locus.maxRepeat - locus.minRepeat + 1;
    const a1 = locus.minRepeat + Math.floor(nextRand() * span);
    const a2 = locus.minRepeat + Math.floor(nextRand() * span);
    loci[locus.name] = normalizeAllelePair([a1, a2]);
  }

  return {
    panel_version: STR_PANEL_VERSION,
    loci,
  };
}
