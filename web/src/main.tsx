import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { columnLabel, displayLabel, labelsByApplication } from './field-labels';
import type { FieldMapping } from './field-labels';
import { UsersPanel } from './UsersPanel';
import type { PortalUser } from './UsersPanel';
import './style.css';

type Filter = { inicio: string; fim: string; horaInicio: string; horaFim: string; aplicacao: string; ura: string; campo: string; valor: string };
type Log = Record<string, string | null>;
type Logs = { total: number; pagina: number; tamanho: number; itens: Log[] };
type Dashboard = {
  total: number; aplicacoes: number; uras: number;
  dias: { data: string; total: number }[]; ranking: { nome: string; total: number }[];
  duracao: { amostra: number; mediaSegundos: number | null; minimoSegundos: number | null; maximoSegundos: number | null };
};
type Screen = 'applog' | 'dashboard';
type FilterState = Record<Screen, { draft: Filter; applied: Filter }>;
type FilterOptions = { aplicacoes: string[]; uras: string[]; campos: FieldMapping[] };
const commonFields = [{ campo: 'NUM_A', rotulo: 'Número de A' }, { campo: 'NUM_B', rotulo: 'Número de B' }];
const columns = ['ID', 'DATA_HORA', 'APLICACAO', 'URA', 'NUM_A', 'NUM_B'];
const labels = ['ID', 'Data e hora', 'Aplicação', 'URA', 'Número de A', 'Número de B'];
const extraFields = Array.from({ length: 20 }, (_, index) => 'CAMPO' + (index + 1));
const defaultFieldLabel = (field: string) => field.replace(/^CAMPO(\d+)$/, 'Campo $1');
const number = new Intl.NumberFormat('pt-BR');
const secondsLabel = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const dayLabel = (value: string) => value.slice(5, 10).split('-').reverse().join('/');
const dateLabel = (value: string) => value.slice(0, 10).split('-').reverse().join('/') + ' ' + value.slice(11, 19);
function formatDuration(seconds: number | null) {
  if (seconds === null) return '—';
  const tenths = Math.round(seconds * 10);
  const hours = Math.floor(tenths / 36000);
  const minutes = Math.floor(tenths / 600) % 60;
  const rest = (tenths % 600) / 10;
  return [hours && hours + ' h', minutes && minutes + ' min', secondsLabel.format(rest) + ' s'].filter(Boolean).join(' ');
}
function initialFilter(): Filter {
  return { ...recentDates(1), aplicacao: '', ura: '', campo: '', valor: '' };
}

function recentDates(days: number) {
  const now = new Date();
  const fim = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(now);
  const start = new Date(fim + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { inicio: start.toISOString().slice(0, 10), fim, horaInicio: '', horaFim: '' };
}

function downloadPage(rows: Log[], fieldLabel: (field: string) => string) {
  const keys = [...columns, ...extraFields];
  function escape(value: string | null) {
    const text = value ?? '';
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const headings = [...labels, ...extraFields.map(fieldLabel)].map(escape).join(';');
  const csv = [headings, ...rows.map(row => keys.map(key => escape(row[key])).join(';'))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'applog-pagina.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Overview({ stats, filter, onDrill }: { stats: Dashboard; filter: Filter; onDrill: (filter: Partial<Filter>) => void }) {
  const peak = stats.dias.reduce<Dashboard['dias'][number] | undefined>(
    (largest, day) => !largest || day.total > largest.total ? day : largest, undefined);
  const step = Math.max(1, Math.ceil((peak?.total ?? 0) / 4));
  const ceiling = step * 4;
  const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
  const coverage = stats.total ? stats.duracao.amostra / stats.total : 0;
  return <div className="dashboard">
    <section className="metrics" aria-label="Indicadores do período">
      <article className="card metric metric-lead"><span>Registros de log</span><strong>{number.format(stats.total)}</strong>
        <small>{dayLabel(filter.inicio)} {filter.horaInicio || '00:00'} a {dayLabel(filter.fim)} {filter.horaFim || '23:59'}</small></article>
      <article className="card metric"><span>Aplicações no período</span><strong>{number.format(stats.aplicacoes)}</strong><small>{filter.aplicacao || 'Todas as aplicações'}</small></article>
      <article className="card metric"><span>URAs no período</span><strong>{number.format(stats.uras)}</strong><small>{filter.ura || 'Todas as URAs'}</small></article>
    </section>
    <section aria-labelledby="duration-title" className="card duration-panel">
      <div className="section-heading"><h2 id="duration-title">Tempo de atendimento</h2>
        <p>{stats.duracao.amostra > 0 ? `${number.format(stats.duracao.amostra)} de ${number.format(stats.total)} registros com duração válida (${percent.format(coverage)})`
          : 'Sem duração válida nos registros do período.'}</p>
      </div>
      <div className="duration-metrics">
        {([
          ['Tempo médio', stats.duracao.mediaSegundos], ['Tempo mínimo', stats.duracao.minimoSegundos], ['Tempo máximo', stats.duracao.maximoSegundos]
        ] as const).map(([label, value]) => <div key={label}><span>{label}</span><strong>{formatDuration(value)}</strong></div>)}
      </div>
    </section>
    <div className="charts">
      <section className="card chart"><div className="section-heading"><h2>Registros por dia</h2>
        {peak && peak.total > 0 && <p>Pico em {dayLabel(peak.data)} · {number.format(peak.total)} registros</p>}</div>
        {stats.total === 0 ? <p className="empty">Sem registros para o período selecionado.</p> :
          <><div className="daily-chart">
            <div className="chart-scale" aria-hidden="true">{[4, 3, 2, 1, 0].map(n => <span key={n}>{number.format(n * step)}</span>)}</div>
            <div className="bars" aria-label="Volume diário">{stats.dias.map(day =>
              <button type="button" key={day.data} className="bar-column" disabled={!day.total}
                title={dayLabel(day.data) + ' · ' + number.format(day.total) + ' registros'}
                aria-label={dayLabel(day.data) + ': ' + number.format(day.total) + ' registros. Abrir AppLog.'}
                onClick={() => onDrill({
                  inicio: day.data, fim: day.data,
                  horaInicio: day.data === filter.inicio ? filter.horaInicio : '',
                  horaFim: day.data === filter.fim ? filter.horaFim : '',
                })}>
                <span className="bar-area"><span style={{ height: day.total / ceiling * 100 + '%' }}/></span>
                <small>{dayLabel(day.data)}</small>
              </button>)}</div>
          </div><p className="chart-note">Selecione uma barra para abrir o dia no AppLog.</p></>}
      </section>
      <section className="card chart"><div className="section-heading"><h2>Volume por aplicação</h2><p>Participação no total do período</p></div>
        {stats.ranking.length === 0 ? <p className="empty">Sem aplicações no resultado.</p> : <ol className="ranking">{stats.ranking.map(row =>
          <li key={row.nome}><button className="ranking-button" type="button" onClick={() => onDrill({ aplicacao: row.nome })}>
            <span className="ranking-label"><span>{row.nome}</span><strong>{number.format(row.total)}</strong></span>
            <span className="track" aria-hidden="true"><span style={{ width: row.total / stats.total * 100 + '%' }}/></span>
            <small>{percent.format(row.total / stats.total)} · Abrir no AppLog</small>
          </button></li>)}</ol>}
      </section>
    </div>
  </div>;
}

function App({ user, onExit }: { user: PortalUser; onExit: () => void }) {
  const [screen, setScreen] = useState<Screen>('applog');
  const [showUsers, setShowUsers] = useState(false);
  const [filters, setFilters] = useState<FilterState>(() => {
    const filter = initialFilter();
    return { applog: { draft: filter, applied: filter }, dashboard: { draft: filter, applied: filter } };
  });
  const { draft, applied: filter } = filters[screen];
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [logs, setLogs] = useState<Logs>();
  const [stats, setStats] = useState<Dashboard>();
  const [details, setDetails] = useState<Log>();
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [options, setOptions] = useState<FilterOptions>();
  const [optionsError, setOptionsError] = useState(false);
  const [optionsRequest, setOptionsRequest] = useState(0);
  const [appVersion, setAppVersion] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/versao', { signal: controller.signal })
      .then(async response => {
        if (response.status === 401) { onExit(); return; }
        if (!response.ok) throw new Error('Falha ao consultar a versão.');
        const body: { versao: string } = await response.json();
        if (!controller.signal.aborted) setAppVersion(body.versao);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAppVersion('indisponível');
      });
    return () => controller.abort();
  }, [onExit]);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError(false);
    fetch('/api/filtros', { signal: controller.signal })
      .then(async response => {
        if (response.status === 401) { if (!controller.signal.aborted) onExit(); return; }
        if (!response.ok) throw new Error('Falha ao carregar os filtros.');
        const body: FilterOptions = await response.json();
        if (!controller.signal.aborted) setOptions(body);
      })
      .catch(() => { if (!controller.signal.aborted) setOptionsError(true); });
    return () => controller.abort();
  }, [optionsRequest, onExit]);

  useEffect(() => {
    if (showUsers) return;
    const controller = new AbortController();
    setStatus('loading');
    setError('');
    setDetails(undefined);
    const params = new URLSearchParams({
      inicio: filter.inicio, fim: filter.fim, horaInicio: filter.horaInicio, horaFim: filter.horaFim,
      aplicacao: filter.aplicacao, ura: filter.ura,
    });
    if (screen === 'applog') {
      params.set('campo', filter.campo);
      params.set('valor', filter.valor);
      params.set('pagina', String(page));
      params.set('tamanho', String(size));
    }
    fetch('/api/' + (screen === 'applog' ? 'logs' : 'dashboard') + '?' + params, { signal: controller.signal })
      .then(async response => {
        if (response.status === 401) { if (!controller.signal.aborted) onExit(); return; }
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || 'Falha na consulta.');
        if (controller.signal.aborted) return;
        if (screen === 'applog') setLogs(body); else setStats(body);
        setStatus('done');
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) { setError(cause.message); setStatus('error'); }
      });
    return () => controller.abort();
  }, [screen, filter, page, size, refresh, onExit, showUsers]);

  async function signOut() {
    try {
      const reply = await fetch('/api/sair', { method: 'POST' });
      if (!reply.ok && reply.status !== 401) throw new Error();
      onExit();
    } catch {
      setError('Não foi possível encerrar a sessão. Tente sair novamente.');
      setStatus('error');
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilter(draft);
  }

  function setDraft(next: Filter) {
    setFilters(previous => ({ ...previous, [screen]: { ...previous[screen], draft: next } }));
  }

  function applyFilter(next: Filter) {
    if (screen === 'applog') setPage(1);
    setFilters(previous => ({ ...previous, [screen]: { draft: next, applied: { ...next } } }));
  }

  function openLogs(next: Partial<Filter>) {
    const applied = { ...filter, ...next, campo: '', valor: '' };
    setFilters(previous => ({ ...previous, applog: { draft: applied, applied } }));
    setPage(1);
    setScreen('applog');
  }

  const fields = [...commonFields, ...(options?.campos.filter(item => item.aplicacao === draft.aplicacao) ?? [])];
  const appLabels = labelsByApplication(options?.campos ?? []);
  const resultApps = filter.aplicacao ? [filter.aplicacao] : options?.aplicacoes ?? [];
  const resultLabel = (field: string) => columnLabel(field, resultApps, appLabels);
  const extraColumns = extraFields.filter(key => resultApps.some(app => appLabels.get(app)?.has(key))
    || logs?.itens.some(row => Boolean(row[key]?.trim())));
  const detailLabels = appLabels.get(details?.APLICACAO?.trim() ?? '');
  function selectApplication(aplicacao: string) {
    const keepField = !draft.campo || commonFields.some(item => item.campo === draft.campo);
    setDraft({ ...draft, aplicacao, campo: keepField ? draft.campo : '', valor: keepField ? draft.valor : '' });
  }

  return <div className="shell">
    <aside><img src="/selbetti.webp" alt="Selbetti" /><nav aria-label="Módulos">
      <button aria-current={!showUsers && screen === 'applog' ? 'page' : undefined} onClick={() => { setShowUsers(false); setPage(1); setScreen('applog'); }}>AppLog</button>
      <button aria-current={!showUsers && screen === 'dashboard' ? 'page' : undefined} onClick={() => { setShowUsers(false); setScreen('dashboard'); }}>Dashboard</button>
      {user.perfil === 'administrador' && <button aria-current={showUsers ? 'page' : undefined} onClick={() => setShowUsers(true)}>Usuários</button>}
    </nav><div className="sidebar-footer">
      <div className="account"><span>{user.login}</span><button onClick={signOut}>Sair</button></div>
      <small className="app-version">Versão {appVersion || '…'}</small>
    </div></aside>
    <main>
      {showUsers ? <><UsersPanel onExit={onExit} />{status === 'error' && error && <p className="message login-error" role="alert">{error}</p>}</> : <>
      <header><h1>{screen === 'applog' ? 'AppLog' : 'Dashboard'}</h1><p>{screen === 'applog' ? 'Consulte e exporte os registros da URA.' : 'Acompanhe o volume e os tempos de atendimento por período.'}</p></header>
      <form className="card filters" onSubmit={submit}>
        <label>Data inicial<input required type="date" value={draft.inicio} onChange={e => setDraft({ ...draft, inicio: e.target.value })} /></label>
        <label>Hora inicial<input type="time" value={draft.horaInicio} onChange={e => setDraft({ ...draft, horaInicio: e.target.value })} /></label>
        <label>Data final<input required type="date" value={draft.fim} onChange={e => setDraft({ ...draft, fim: e.target.value })} /></label>
        <label>Hora final<input type="time" value={draft.horaFim} onChange={e => setDraft({ ...draft, horaFim: e.target.value })} /></label>
        <label>Aplicação<select disabled={!options} value={draft.aplicacao} onChange={e => selectApplication(e.target.value)}>
          <option value="">{options || optionsError ? 'Todas' : 'Carregando…'}</option>
          {options?.aplicacoes.map(value => <option key={value} value={value}>{value}</option>)}
        </select></label>
        <label>URA<select disabled={!options} value={draft.ura} onChange={e => setDraft({ ...draft, ura: e.target.value })}>
          <option value="">{options || optionsError ? 'Todas' : 'Carregando…'}</option>
          {options?.uras.map(value => <option key={value} value={value}>{value}</option>)}
        </select></label>
        {screen === 'applog' && <>
          <label>Localizar por<select value={draft.campo} onChange={e => setDraft({ ...draft, campo: e.target.value, valor: '' })}>
            <option value="">Selecione um campo</option>
            {fields.map(item => <option key={item.campo} value={item.campo}>{displayLabel(item.rotulo)}</option>)}
          </select></label>
          <label>Valor<input disabled={!draft.campo} required={Boolean(draft.campo)} maxLength={200} placeholder="Digite o valor a buscar" value={draft.valor} onChange={e => setDraft({ ...draft, valor: e.target.value })} /></label>
        </>}
        <button className="primary" type="submit">{screen === 'applog' ? 'Buscar' : 'Aplicar filtros'}</button>
        {screen === 'dashboard' && <div className="dashboard-quick" aria-label="Períodos rápidos">
          {[7, 30].map(days => {
            const dates = recentDates(days);
            const active = filter.inicio === dates.inicio && filter.fim === dates.fim && !filter.horaInicio && !filter.horaFim;
            return <button type="button" key={days} aria-pressed={active}
              onClick={() => applyFilter({ ...draft, ...dates })}>Últimos {days} dias</button>;
          })}
        </div>}
        {screen === 'applog' && !draft.aplicacao && <small className="filter-help">Selecione uma aplicação para ver os campos cadastrados nela.</small>}
      </form>
      {optionsError && <div className="card message" role="alert"><p>Não foi possível carregar as listas de aplicação e URA.</p><button onClick={() => setOptionsRequest(optionsRequest + 1)}>Recarregar listas</button></div>}
      {status === 'loading' && <p className="card message" role="status">Consultando registros…</p>}
      {status === 'error' && <div className="card message" role="alert"><p>{error}</p><button onClick={() => setRefresh(refresh + 1)}>Tentar novamente</button></div>}
      {status === 'done' && screen === 'dashboard' && stats && <Overview stats={stats} filter={filter} onDrill={openLogs} />}
      {status === 'done' && screen === 'applog' && logs && <section className="card results" aria-label="Resultados">
        <div className="table-heading"><div><h2>Registros</h2><p>{number.format(logs.total)} no período</p></div><button disabled={!logs.itens.length} onClick={() => downloadPage(logs.itens, resultLabel)}>Exportar página em CSV</button></div>
        {logs.itens.length === 0 ? <p className="empty">Nenhum registro encontrado para o filtro.</p> :
          <div className="scroll" tabIndex={0} role="region" aria-label="Tabela de registros com rolagem horizontal"><table><thead><tr>
          {labels.map(label => <th key={label} scope="col">{label}</th>)}
          {extraColumns.map(column => <th key={column} scope="col">{resultLabel(column)}</th>)}
          <th scope="col">Ações</th></tr></thead>
          <tbody>{logs.itens.map((row, index) => <tr key={row.ID + '-' + index}>
            {columns.map(column => <td key={column}>{(column === 'DATA_HORA' && row[column] ? dateLabel(row[column]) : row[column]) || '—'}</td>)}
            {extraColumns.map(column => <td className="log-field" key={column} title={row[column] ?? undefined}>{row[column]?.trim() || '—'}</td>)}
            <td><button onClick={() => setDetails(row)}>Detalhes</button></td></tr>)}</tbody></table></div>}
        <footer><label>Por página <select value={size} onChange={e => { setPage(1); setSize(Number(e.target.value)); }}><option>25</option><option>50</option><option>100</option></select></label>
          <div><button disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
          <span>Página {logs.pagina} de {Math.max(1, Math.ceil(logs.total / logs.tamanho))}</span>
          <button disabled={page * size >= logs.total} onClick={() => setPage(page + 1)}>Próxima</button></div></footer>
      </section>}
      {details && <dialog open aria-labelledby="detail-title"><div className="table-heading"><h2 id="detail-title">Detalhes do registro</h2><button onClick={() => setDetails(undefined)}>Fechar</button></div>
        <dl>{Object.entries(details).filter(([, value]) => value).map(([key, value]) => <div key={key}><dt>{detailLabels?.get(key) ?? labels[columns.indexOf(key)] ?? defaultFieldLabel(key)}</dt><dd>{value}</dd></div>)}</dl>
      </dialog>}
      </>}
    </main>
  </div>;
}

function Login({ onLogin }: { onLogin: (user: PortalUser) => void }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login, senha: password })
      });
      if (response.status === 401) { setError('Login ou senha inválidos.'); return; }
      if (response.status === 429) { setError('Muitas tentativas. Aguarde um minuto.'); return; }
      if (!response.ok) throw new Error();
      const session: PortalUser = await response.json();
      onLogin(session);
    } catch {
      setError('Não foi possível entrar. Verifique se o portal está disponível.');
    } finally {
      setPending(false);
    }
  }

  return <div className="login-screen">
    <div className="login-intro">
      <svg className="login-mark" viewBox="0 0 112 74" aria-hidden="true">
        <rect x="1" y="1" width="110" height="72" rx="14" />
        <path d="M17 33v8" />
        <path d="M31 29v16" />
        <path d="M45 25v24" />
        <path d="M59 21v32" />
        <path d="M73 25v24" />
        <path d="M87 29v16" />
        <path d="M101 33v8" />
      </svg>
      <h1>Gerenciador de Chamadas</h1>
      <p>Consulte registros de chamadas, acompanhe relatórios e acesse seus módulos em um só lugar.</p>
    </div>
    <main className="login-body"><form className="card login-card" onSubmit={submit}>
      <img src="/selbetti.webp" alt="Selbetti" />
      <h2>Bem-vindo de volta</h2>
      <p>Entre com seu login para acessar o Gerenciador de Chamadas.</p>
      <label>Login:<input autoComplete="username" required maxLength={80} placeholder="Digite seu login" value={login} onChange={e => setLogin(e.target.value)} /></label>
      <label>Senha:<input type="password" autoComplete="current-password" required maxLength={256} placeholder="Digite sua senha" value={password} onChange={e => setPassword(e.target.value)} /></label>
      {error && <p className="login-error" role="alert">{error}</p>}
      <button className="primary" disabled={pending} type="submit">{pending ? 'Entrando…' : 'Entrar'}</button>
    </form></main>
  </div>;
}

function Portal() {
  const [session, setSession] = useState<PortalUser | null | undefined>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/sessao', { signal: controller.signal })
      .then(async response => {
        const user: PortalUser | null = response.ok ? await response.json() : null;
        if (!controller.signal.aborted) setSession(user);
      }).catch(() => { if (!controller.signal.aborted) setSession(null); });
    return () => controller.abort();
  }, []);
  const onExit = useCallback(() => setSession(null), []);
  if (session === undefined) return <p className="message" role="status">Verificando sessão…</p>;
  return session ? <App user={session} onExit={onExit} /> : <Login onLogin={setSession} />;
}

createRoot(document.getElementById('root')!).render(<Portal />);
