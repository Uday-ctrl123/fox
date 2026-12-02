export type ConfidenceBand = 'high' | 'medium' | 'low';

export const MAX_JPEG_BYTES = 300 * 1024; // 300 KB per frame

export function getFaceServiceConfig() {
  const url = (Deno.env.get('FACE_SERVICE_URL') ?? 'http://localhost:8000').replace(/\/+$/, '');
  const key = Deno.env.get('FACE_SERVICE_KEY') ?? '';
  const thresholdRaw = Number(Deno.env.get('FACE_DISTANCE_THRESHOLD') ?? '0.68');
  const threshold = Number.isFinite(thresholdRaw) && thresholdRaw > 0 && thresholdRaw < 2
    ? thresholdRaw
    : 0.68;
  return { url, key, threshold };
}

export function stripBase64DataUrl(input: string): { valid: boolean; rawBase64: string; error?: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, rawBase64: '', error: 'Empty image frame.' };
  }

  let rawBase64 = trimmed;
  if (trimmed.startsWith('data:')) {
    const match = /^data:image\/(jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/i.exec(trimmed);
    if (!match) {
      return { valid: false, rawBase64: '', error: 'Only JPEG base64 frames are accepted.' };
    }
    rawBase64 = match[2];
  } else if (!/^[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return { valid: false, rawBase64: '', error: 'Malformed base64 image payload.' };
  }

  const approxBytes = Math.floor((rawBase64.length * 3) / 4);
  if (approxBytes <= 0 || approxBytes > MAX_JPEG_BYTES) {
    return {
      valid: false,
      rawBase64: '',
      error: `Frame size (${Math.round(approxBytes / 1024)} KB) exceeds 300 KB limit.`,
    };
  }

  return { valid: true, rawBase64 };
}

export function validateJpegFrames(framesInput: unknown): {
  valid: boolean;
  frames: string[];
  error?: string;
} {
  if (!Array.isArray(framesInput) || framesInput.length === 0 || framesInput.length > 3) {
    return { valid: false, frames: [], error: 'Provide 1 to 3 JPEG camera frames.' };
  }

  const frames: string[] = [];
  for (const item of framesInput) {
    if (typeof item !== 'string') {
      return { valid: false, frames: [], error: 'Each frame must be a base64 JPEG string.' };
    }
    const parsed = stripBase64DataUrl(item);
    if (!parsed.valid) {
      return { valid: false, frames: [], error: parsed.error };
    }
    frames.push(parsed.rawBase64);
  }

  return { valid: true, frames };
}

export function averageNormalizedEmbedding(embeddings: number[][]): number[] {
  if (embeddings.length === 0) return [];
  const dim = embeddings[0].length;
  const avg = new Array<number>(dim).fill(0);
  for (const vec of embeddings) {
    for (let i = 0; i < dim; i++) {
      avg[i] += vec[i];
    }
  }
  let normSq = 0;
  for (let i = 0; i < dim; i++) {
    avg[i] /= embeddings.length;
    normSq += avg[i] * avg[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  return avg.map((v) => Number((v / norm).toFixed(6)));
}

export function distanceToConfidenceBand(distance: number, threshold: number): ConfidenceBand {
  if (distance <= threshold * 0.72) return 'high';
  if (distance <= threshold) return 'medium';
  return 'low';
}

export class FaceServiceUnavailableError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.status = status;
  }
}

export async function callFaceService<T>(
  path: '/represent' | '/identify' | '/verify',
  payload: Record<string, unknown>,
): Promise<T> {
  const { url, key } = getFaceServiceConfig();
  if (!key) {
    throw new FaceServiceUnavailableError(
      'Face recognition service key is not configured on the server.',
      503,
    );
  }

  let res: Response;
  try {
    res = await fetch(`${url}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Face-Service-Key': key,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    throw new FaceServiceUnavailableError(
      'Face verification service is currently offline or unreachable. Emergency care continues in parallel.',
      503,
    );
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON error body
  }

  if (!res.ok) {
    const detail =
      typeof data.detail === 'string'
        ? data.detail
        : typeof data.error === 'string'
          ? data.error
          : `Face service returned status ${res.status}.`;
    throw new FaceServiceUnavailableError(detail, res.status >= 500 ? 503 : res.status);
  }

  return data as T;
}
