import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Environment variables from Vite (set in Render or .env)
const envUrl = (import.meta as any).env?.VITE_SUPABASE_URL || '';
const envAnonKey = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY || '';

// LocalStorage keys for optional manual config or development preview
const LS_URL_KEY = 'zingstock_supabase_url';
const LS_KEY_KEY = 'zingstock_supabase_anon_key';

export function getSupabaseCredentials(): { url: string; key: string; source: 'env' | 'local' | 'none' } {
  if (envUrl && envAnonKey) {
    return { url: envUrl.trim(), key: envAnonKey.trim(), source: 'env' };
  }
  try {
    const localUrl = localStorage.getItem(LS_URL_KEY) || '';
    const localKey = localStorage.getItem(LS_KEY_KEY) || '';
    if (localUrl && localKey) {
      return { url: localUrl.trim(), key: localKey.trim(), source: 'local' };
    }
  } catch {
    // ignore local storage error
  }
  return { url: '', key: '', source: 'none' };
}

let cachedClient: SupabaseClient | null = null;
let lastUrl = '';
let lastKey = '';

export function getSupabase(): SupabaseClient | null {
  const { url, key } = getSupabaseCredentials();
  if (!url || !key) {
    return null;
  }

  if (cachedClient && lastUrl === url && lastKey === key) {
    return cachedClient;
  }

  try {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
    lastUrl = url;
    lastKey = key;
    return cachedClient;
  } catch (err) {
    console.error('Failed to initialize Supabase client:', err);
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = getSupabaseCredentials();
  return Boolean(url && key);
}

export function saveManualSupabaseCredentials(url: string, key: string): void {
  try {
    if (!url || !key) {
      localStorage.removeItem(LS_URL_KEY);
      localStorage.removeItem(LS_KEY_KEY);
    } else {
      localStorage.setItem(LS_URL_KEY, url.trim());
      localStorage.setItem(LS_KEY_KEY, key.trim());
    }
    cachedClient = null;
    lastUrl = '';
    lastKey = '';
  } catch (err) {
    console.error('Failed to save Supabase credentials:', err);
  }
}

export async function testSupabaseConnection(): Promise<{ ok: boolean; message: string; tableCount?: number }> {
  const client = getSupabase();
  if (!client) {
    return { ok: false, message: 'Supabase URL and Anon Key are not configured.' };
  }
  try {
    // Try to query the products table
    const { data, error } = await client.from('products').select('product_id').limit(1);
    if (error) {
      // If table doesn't exist yet, give a clear hint
      if (error.code === '42P01') {
        return {
          ok: false,
          message: 'Connected to Supabase project, but "products" table was not found. Please run the SQL migration script in your Supabase SQL Editor.',
        };
      }
      return { ok: false, message: `Supabase error: ${error.message} (${error.code || ''})` };
    }
    return { ok: true, message: 'Connected successfully to Supabase database!' };
  } catch (err: any) {
    return { ok: false, message: err?.message || 'Failed to connect to Supabase.' };
  }
}
