function getAllowedOrigins(): string[] {
  const raw = Deno.env.get('WEBAUTHN_ORIGINS') ?? 'http://localhost:5173';
  const parsed = raw
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => item.length > 0);
  return parsed.length > 0 ? parsed : ['http://localhost:5173'];
}

export function buildCorsHeaders(req?: Request): Record<string, string> {
  const allowed = getAllowedOrigins();
  const requestOrigin = req?.headers.get('Origin')?.trim().replace(/\/+$/, '') ?? '';
  const allowOrigin = allowed.includes(requestOrigin) ? requestOrigin : allowed[0];

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export const corsHeaders: Record<string, string> = buildCorsHeaders();

export function handleCors(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }
  return null;
}

export function jsonResponse(body: unknown, status = 200, req?: Request): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...buildCorsHeaders(req), 'Content-Type': 'application/json' },
  });
}
