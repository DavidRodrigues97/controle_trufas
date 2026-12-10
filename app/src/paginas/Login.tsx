import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { Erro, useAcao } from '../ui';

export default function Login() {
  const [modo, setModo] = useState<'entrar' | 'cadastrar' | 'esqueci'>('entrar');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [nome, setNome] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const { ocupado, erro, rodar } = useAcao();

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    await rodar(async () => {
      if (modo === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
        if (error) throw new Error(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : error.message);
      } else if (modo === 'cadastrar') {
        const { data, error } = await supabase.auth.signUp({ email, password: senha, options: { data: { nome } } });
        if (error) throw error;
        if (!data.session) setMsg('Conta criada! Confirme pelo link enviado ao seu e-mail e depois entre.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin });
        if (error) throw error;
        setMsg('Enviamos um link para redefinir a senha.');
      }
    });
  }

  return (
    <div className="centro">
      <form className="login card" onSubmit={enviar}>
        <div className="logo">🍫</div>
        <h1 style={{ textAlign: 'center' }}>Controle de Trufas</h1>
        <Erro msg={erro} />
        {msg && <div className="ok-box">{msg}</div>}
        {modo === 'cadastrar' && (<><label>Seu nome</label><input value={nome} onChange={(e) => setNome(e.target.value)} required /></>)}
        <label>E-mail</label>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        {modo !== 'esqueci' && (<><label>Senha</label>
          <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required minLength={6}
            autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} /></>)}
        <button disabled={ocupado} style={{ width: '100%', marginTop: 16 }}>
          {ocupado ? 'Aguarde…' : modo === 'entrar' ? 'Entrar' : modo === 'cadastrar' ? 'Criar conta' : 'Enviar link'}
        </button>
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          {modo !== 'entrar' && <button type="button" className="link" onClick={() => setModo('entrar')}>Já tenho conta</button>}
          {modo === 'entrar' && <button type="button" className="link" onClick={() => setModo('cadastrar')}>Criar conta</button>}
          {modo === 'entrar' && <button type="button" className="link" onClick={() => setModo('esqueci')}>Esqueci a senha</button>}
        </div>
      </form>
    </div>
  );
}
