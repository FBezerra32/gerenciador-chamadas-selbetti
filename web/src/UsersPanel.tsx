import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

export type PortalUser = { login: string; perfil: 'administrador' | 'operador' };

export function UsersPanel({ onExit }: { onExit: () => void }) {
  const [users, setUsers] = useState<PortalUser[]>();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<PortalUser['perfil']>('operador');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [success, setSuccess] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(false);
    fetch('/api/usuarios', { signal: controller.signal }).then(async response => {
      if (controller.signal.aborted) return;
      if (response.status === 401) { onExit(); return; }
      if (!response.ok) throw new Error();
      const data: PortalUser[] = await response.json();
      if (!controller.signal.aborted) setUsers(data);
    }).catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [refresh, onExit]);

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError('');
    setSuccess('');
    setPending(true);
    try {
      const response = await fetch('/api/usuarios', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login, senha: password, perfil: role })
      });
      if (response.status === 401) { onExit(); return; }
      if (response.status === 403) { setError('Apenas administradores podem criar usuários.'); return; }
      if (!response.ok) {
        const failure = await response.json();
        throw new Error(failure.message || 'Não foi possível criar a conta.');
      }
      const user: PortalUser = await response.json();
      setSuccess('Usuário ' + user.login + ' criado.');
      setLogin('');
      setPassword('');
      setRole('operador');
      setRefresh(current => current + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível criar a conta.');
    } finally {
      setPending(false);
    }
  }

  return <>
    <header><h1>Usuários</h1><p>Crie contas individuais para acessar o gerenciador.</p></header>
    <section className="card user-create" aria-labelledby="new-user-title">
      <h2 id="new-user-title">Novo usuário</h2>
      <form className="filters" onSubmit={createUser} autoComplete="off">
        <label>Login<input name="new-login" required maxLength={80} value={login} onChange={event => setLogin(event.target.value)} /></label>
        <label>Senha<input name="new-password" type="password" autoComplete="new-password" required minLength={12} maxLength={256} value={password} onChange={event => setPassword(event.target.value)} /></label>
        <label>Perfil<select value={role} onChange={event => setRole(event.target.value as PortalUser['perfil'])}>
          <option value="operador">Operador</option><option value="administrador">Administrador</option>
        </select></label>
        <button className="primary" disabled={pending} type="submit">{pending ? 'Criando…' : 'Criar usuário'}</button>
        <small className="filter-help">Senha com pelo menos 12 caracteres.</small>
        {error && <p className="login-error filter-help" role="alert">{error}</p>}
        {success && <p className="filter-help" role="status">{success}</p>}
      </form>
    </section>
    <section className="card results" aria-labelledby="users-title">
      <div className="table-heading"><h2 id="users-title">Contas cadastradas</h2></div>
      {loadError ? <div className="message" role="alert"><p>Não foi possível carregar os usuários.</p><button onClick={() => setRefresh(current => current + 1)}>Tentar novamente</button></div>
        : !users ? <p className="empty" role="status">Carregando usuários…</p>
        : <table><thead><tr><th scope="col">Login</th><th scope="col">Perfil</th></tr></thead>
          <tbody>{users.map(user => <tr key={user.login}><td>{user.login}</td><td>{user.perfil === 'administrador' ? 'Administrador' : 'Operador'}</td></tr>)}</tbody></table>}
    </section>
  </>;
}
