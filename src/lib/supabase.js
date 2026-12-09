// =============================================================================
// Campus Lost & Found Registry — Official Supabase Browser Client
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// Uses ONLY the public publishable key (`VITE_SUPABASE_PUBLISHABLE_KEY`).
// NEVER import or reference `SUPABASE_SECRET_KEY` in frontend code.
// =============================================================================

import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export default supabase;
