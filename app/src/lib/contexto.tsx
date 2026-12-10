import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ok, supabase } from './supabase';
import type { Cliente, Conta, Perfil, Socio } from './tipos';

interface Ctx {
  sessao: Session | null;
  carregando: boolean;
  perfil: Perfil | null;
  perfis: Perfil[];
  socios: Socio[];
  contas: Conta[];
  clientes: Cliente[];
  recarregar: () => Promise<void>;
  nomeConta: (id: number | null | undefined) => string;
  nomeSocio: (id: number | null | undefined) => string;
  nomeCliente: (id: number | null | undefined) => string;
}

const C = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(C);

export function AppProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [perfis, setPerfis] = useState<Perfil[]>([]);
  const [socios, setSocios] = useState<Socio[]>([]);
  const [contas, setContas] = useState<Conta[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);

  const recarregar = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) { setPerfil(null); return; }
    const p = ok(await supabase.from('perfis').select('*').eq('id', u.user.id).maybeSingle()) as Perfil | null;
    setPerfil(p);
    if (!p?.aprovado) return;
    const [pp, s, c, cl] = await Promise.all([
      supabase.from('perfis').select('*').order('nome'),
      supabase.from('socios').select('*').order('id'),
      supabase.from('contas').select('*').order('id'),
      supabase.from('clientes').select('*').order('nome'),
    ]);
    setPerfis(ok(pp) as Perfil[]);
    setSocios(ok(s) as Socio[]);
    setContas(ok(c) as Conta[]);
    setClientes(ok(cl) as Cliente[]);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSessao(data.session);
      if (data.session) await recarregar().catch(console.error);
      setCarregando(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((evento, s) => {
      setSessao(s);
      if (evento === 'SIGNED_IN' || evento === 'USER_UPDATED') setTimeout(() => recarregar().catch(console.error), 0);
      if (evento === 'SIGNED_OUT') setPerfil(null);
    });
    return () => sub.subscription.unsubscribe();
  }, [recarregar]);

  const nomeConta = (id: number | null | undefined) => (id == null ? 'CAPITAL' : contas.find((c) => c.id === id)?.nome ?? '?');
  const nomeSocio = (id: number | null | undefined) => socios.find((s) => s.id === id)?.nome ?? '';
  const nomeCliente = (id: number | null | undefined) => clientes.find((c) => c.id === id)?.nome ?? '';

  return (
    <C.Provider value={{ sessao, carregando, perfil, perfis, socios, contas, clientes, recarregar, nomeConta, nomeSocio, nomeCliente }}>
      {children}
    </C.Provider>
  );
}

/** Hook simples para carregar dados assíncronos com recarga. */
export function useCarregar<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let vivo = true;
    fn().then((d) => vivo && (setDados(d), setErro(null))).catch((e) => vivo && setErro(String(e.message ?? e)));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, versao]);
  return { dados, erro, recarregar: () => setVersao((v) => v + 1) };
}
