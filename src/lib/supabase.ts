import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
      }
    );
  }
  return cachedClient;
}

export async function signInAnonymously(): Promise<{
  userId: string | null;
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      userId: null,
      error: "Supabase is not configured in this environment.",
    };
  }
  const { data: sessionData } = await client.auth.getSession();
  if (sessionData.session?.user) {
    return { userId: sessionData.session.user.id, error: null };
  }
  const { data, error } = await client.auth.signInAnonymously();
  if (error) {
    return { userId: null, error: error.message };
  }
  return { userId: data.user?.id ?? null, error: null };
}
