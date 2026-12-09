// =============================================================================
// Campus Lost & Found Registry — Server-Side Supabase Clients
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// - supabaseAdmin uses SUPABASE_SECRET_KEY (service role) — strictly backend-only.
// - supabasePublic uses SUPABASE_PUBLISHABLE_KEY for standard Auth API calls.
// =============================================================================

import { createClient } from '@supabase/supabase-js';

let cachedAdminClient = null;
let cachedPublicClient = null;

export function getSupabaseAdmin() {
  if (cachedAdminClient) return cachedAdminClient;

  const url = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!url || !secretKey) {
    throw new Error(
      '[Supabase] SUPABASE_URL and SUPABASE_SECRET_KEY must be set in backend/.env.'
    );
  }

  cachedAdminClient = createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  return cachedAdminClient;
}

export function getSupabasePublic() {
  if (cachedPublicClient) return cachedPublicClient;

  const url = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    throw new Error(
      '[Supabase] SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be set in backend/.env.'
    );
  }

  cachedPublicClient = createClient(url, publishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  return cachedPublicClient;
}
