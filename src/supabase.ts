// Database credentials now stay in the server environment. The browser talks only to
// the same-origin API and can never configure a Supabase client or expose a secret.
export function getSupabaseCredentials(): { url: string; key: string; source: 'env' | 'local' | 'none' } {
  return { url: '/api', key: '', source: 'env' };
}

export function isSupabaseConfigured(): boolean {
  return true;
}

export function saveManualSupabaseCredentials(_url: string, _key: string): void {
  // Intentionally disabled: database credentials must only be managed on the server.
}

export async function testSupabaseConnection(): Promise<{ ok: boolean; message: string }> {
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    return response.ok
      ? { ok: true, message: 'Secure inventory API is available.' }
      : { ok: false, message: 'Inventory API is unavailable.' };
  } catch {
    return { ok: false, message: 'Could not reach the inventory API.' };
  }
}
