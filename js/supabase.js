import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://udlspjbatatzjijaphvx.supabase.co";

const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkbHNwamJhdGF0emppamFwaHZ4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ5MTE3NDUsImV4cCI6MjEwMDQ4Nzc0NX0.oocYAEwKdSkFsRm-oJg28_k6G0kh4o4aJLsINIqpV1c";

export const supabase = createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
);

// Comprueba si el proyecto de Supabase responde. Se usa para distinguir
// "Supabase está caído o pausado" (plan Free: se pausa tras 7 días sin
// actividad) de otros errores, y enseñar un mensaje claro en vez de un
// spinner infinito. /auth/v1/health es un endpoint ligero del servicio de
// autenticación que no toca datos. Si no contesta en 8 s, se da por caído.
export async function isSupabaseReachable(){
    try {
        const res = await fetch(`${SUPABASE_URL}/auth/v1/health`, {
            headers: { apikey: SUPABASE_ANON_KEY },
            cache: "no-store",
            signal: AbortSignal.timeout(8000)
        });
        return res.ok;
    } catch {
        return false;
    }
}
