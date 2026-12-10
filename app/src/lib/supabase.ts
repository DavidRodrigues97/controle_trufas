import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configurado = !!(url && chave);

export const supabase = createClient(url || 'http://localhost', chave || 'sem-chave', {
  auth: { persistSession: true, autoRefreshToken: true },
});

export const BUCKET = 'comprovantes';

/** Envia um arquivo ao Storage e devolve o caminho salvo. */
export async function enviarArquivo(pasta: string, arquivo: Blob, nome?: string): Promise<string> {
  const ext = (nome ?? (arquivo as File).name ?? 'arquivo').split('.').pop()?.toLowerCase() || 'bin';
  const caminho = `${pasta}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(caminho, arquivo, {
    contentType: arquivo.type || undefined,
  });
  if (error) throw error;
  return caminho;
}

export async function urlArquivo(caminho: string): Promise<string | null> {
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(caminho, 3600);
  return data?.signedUrl ?? null;
}

/** Lança o erro do Supabase, se houver, e devolve os dados. */
export function ok<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}
