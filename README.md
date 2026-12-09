# Gerenciador de Chamadas | Selbetti

Primeira versão local do gerenciador moderno. A interface usa React e TypeScript e a API usa ASP.NET Core com SQL Server. O AppLog e o Dashboard compartilham o filtro de data, aplicação e URA. O sistema lê a mesma base local usada no piloto e não executa comandos na URA.

## O que está incluído

| Tela | Recursos |
| --- | --- |
| AppLog | Período de até 90 dias corridos, filtros exatos por aplicação e URA, contagem, paginação e detalhes dos campos CAMPO1 a CAMPO20. A exportação CSV inclui a página exibida. |
| Dashboard | Filtros de período, aplicação e URA, atalhos para os últimos 7 ou 30 dias, volume diário, participação por aplicação e tempos médio, mínimo e máximo de atendimento. |

O Dashboard conta registros de log. Um registro pode não corresponder a uma chamada única. Ocupação de portas, alarmes, gravações e retenção exigem fontes ou regras adicionais do sistema legado. O portal local exige login e senha, aceita somente conexões de loopback e usa a conta Windows do processo para se conectar ao SQL Server. Em **Usuários**, administradores podem listar e cadastrar contas. Operadores usam AppLog e Dashboard.

## Organização e configuração

- `web/src/main.tsx` contém as telas, filtros, detalhes e exportação. `web/src/style.css` concentra o tema Selbetti.
- `web/vite.config.ts` encaminha `/api` para a porta 5094 no modo de desenvolvimento. O build gera os arquivos em `api/wwwroot`.
- `api/Program.cs` valida filtros e executa consultas SQL parametrizadas. `api/appsettings.json` define a porta e o formato das datas.
- A configuração padrão usa a instância Windows local `lpc:.\DNKLOCAL`, o banco `SQL_URA` e a tabela `dbo.IBK_LOG_SERVER_GENERICO`. O portal identifica o tipo SQL de `DATA_HORA` automaticamente. Para colunas de data nativas, consulta a coluna diretamente. Para colunas de texto, interpreta datas nos formatos ISO (por exemplo, `2026-12-09 10:30:00`) e brasileiro (`09/12/2026 10:30:00`). Valores inválidos ficam fora da consulta.
- AppLog e Dashboard aceitam hora inicial e hora final no relógio do banco. Sem horários, a consulta cobre os dias inteiros selecionados. A hora final inclui todos os registros do minuto selecionado. O filtro inicial começa e termina no dia atual.
- Os registros do AppLog são exibidos do mais antigo para o mais recente, com desempate crescente por ID.
- Ajustes podem ser fornecidos como variáveis de ambiente. Use `ConnectionStrings__Ura` para a conexão, `Logs__Schema` para o esquema (`dbo`, `db_owner` ou `dbo_owner`) e `Logs__IsoTextDates` para compatibilidade com o tipo dos parâmetros de aplicação e URA. A instalação de produção usa `dbo_owner`, configurado no `appsettings.Production.json` do servidor. A identidade da API precisa de permissão de leitura na tabela. Para uso compartilhado, configure autenticação e autorização na aplicação antes de publicar.
- Use `ConnectionStrings__Portal` se as contas ficarem em outro banco. Sem essa configuração, o portal usa a conexão da URA para acessar a tabela separada `portal.Usuarios`. A identidade da API precisa de `SELECT` e `INSERT` nessa tabela. As consultas de logs continuam somente leitura.

### Executável para Windows

Com Node.js/npm e o SDK .NET 10 instalados na máquina de publicação, execute na raiz do projeto:

```powershell
.\gerar-executavel.ps1
```

O executável autocontido para Windows x64 será gerado em `dist\releases\<versão>\windows-x64\Gerenciador.Api.exe`, com um ZIP de atualização em `dist\GerenciadorSelbetti-<versão>-win-x64.zip`. A versão configurada em `api/Gerenciador.Api.csproj` aparece na barra lateral após entrar no portal. Mantenha a pasta `wwwroot` e os arquivos publicados junto ao `.exe`. O runtime .NET não precisa ser instalado na máquina que vai executar o pacote. O endereço padrão é `http://127.0.0.1:5094`.

Para configurar o banco, copie o modelo `appsettings.Production.json.example` para `appsettings.Production.json` na mesma pasta do executável e preencha a conexão da URA:

```json
{
  "ConnectionStrings": {
    "Ura": "Server=SERVIDOR\\INSTANCIA;Database=SQL_URA;User Id=USUARIO;Password=SENHA;Encrypt=True;TrustServerCertificate=True;"
  }
}
```

O arquivo `appsettings.Production.json` é local e está ignorado pelo Git; não o envie ao repositório. Preserve o arquivo existente no servidor, incluindo a conexão e `"Logs": { "Schema": "dbo_owner" }`. O ZIP de atualização não inclui `appsettings.Production.json`; extraia-o sobre a instalação existente sem apagar esse arquivo. Se usar autenticação integrada do Windows, substitua `User Id` e `Password` por `Integrated Security=True`; a conta Windows que executa o `.exe` precisa ter as permissões no SQL Server. Se o portal de usuários estiver em outro banco, adicione também `"Portal": "CONNECTION_STRING"`; caso contrário, ele reutiliza `Ura`. A conta usada pela API precisa ler `dbo_owner.IBK_LOG_SERVER_GENERICO` e `db_owner.IBK_LOG_SERVER_GENERICO_CAMPOS` para AppLog e Dashboard. No banco do portal, precisa de `SELECT` e `INSERT` em `portal.Usuarios`.

## Executar em desenvolvimento

Pré-requisitos no Windows: SDK .NET 10, Node.js 22, PowerShell 7 para configurar a senha e uma instância SQL Server acessível com a base de teste.

Na primeira instalação, aplique `database/001-usuarios.sql` no banco que vai guardar as contas. O script cria o esquema e a tabela do portal e pode ser executado novamente. Depois, crie o primeiro administrador em um PowerShell, na pasta do projeto. Use um caminho privado para o arquivo de credencial inicial:

```powershell
sqlcmd -S '.\DNKLOCAL' -E -d SQL_URA -b -i .\database\001-usuarios.sql
$credencial = Join-Path (Get-Location) 'portal-login.local.json'
.\configurar-login.ps1 -Login operador -Arquivo $credencial
dotnet run --project .\api\Gerenciador.Api.csproj -- --bootstrap-admin $credencial
dotnet watch --project .\api\Gerenciador.Api.csproj run --urls http://127.0.0.1:5094
```

O script pede uma senha de pelo menos 12 caracteres. Com `-GerarSenha`, ele copia uma senha aleatória para a área de transferência. O comando `--bootstrap-admin` só funciona quando a tabela de contas está vazia. O arquivo inicial contém o login e o hash PBKDF2 com salt e só é usado nessa importação. Depois, a API autentica pelo banco, e as demais contas são criadas na tela **Usuários**.

Para usar `http://gerenciador-chamadas-selbetti:5094` neste computador, adicione a linha `127.0.0.1 gerenciador-chamadas-selbetti` ao arquivo `C:\Windows\System32\drivers\etc\hosts` (é necessário abrir o editor como administrador). A API aceita apenas conexões locais; esse nome não libera acesso de outros computadores. Para uso na rede, configure DNS, HTTPS e as proteções de acesso antes de alterar essa restrição.

### Instalação no cliente

1. Configure `ConnectionStrings__Ura` para o banco de dados da URA no cliente, com acesso de leitura às tabelas do AppLog.
2. Escolha o banco que armazenará as contas e execute o script de migração nele. Se for separado, configure `ConnectionStrings__Portal` antes de criar o administrador. O portal também funciona com os dois esquemas no mesmo banco.
3. Crie um administrador para aquele ambiente. Os usuários são próprios da instalação e não precisam ser copiados do piloto. Use HTTPS e configure o acesso à rede e o gerenciamento de sessões antes de publicar para outros computadores. O piloto continua aceitando conexões apenas locais.

Em outro PowerShell:

```powershell
Set-Location .\web
npm ci
npm run dev
```

Abra o endereço local exibido pelo Vite. Alterações em React e CSS são recarregadas durante o desenvolvimento. Use `npm run build` para gerar o site estático e `dotnet run --project .\api\Gerenciador.Api.csproj` para servir site e API juntos em [127.0.0.1:5094](http://127.0.0.1:5094/). Para acessar pelo nome `gerenciador-chamadas-selbetti`, configure o mapeamento local no arquivo `hosts` descrito acima.

## Contratos da API

| Rota | Parâmetros | Resposta |
| --- | --- | --- |
| `POST /api/login` | JSON com `login` e `senha` | Abre uma sessão quando a credencial confere. |
| `GET /api/sessao` | Cookie de sessão | Retorna o login ativo ou HTTP 401. |
| `GET /api/versao` | Sessão autenticada | Retorna a versão do executável em execução. |
| `POST /api/sair` | Cookie de sessão | Encerra a sessão no navegador. |
| `GET /api/usuarios` | Sessão de administrador | Lista login e perfil das contas. |
| `POST /api/usuarios` | Sessão de administrador e JSON com `login`, `senha` e `perfil` | Cria uma conta. Logins duplicados retornam HTTP 409. |
| `GET /api/health` | Nenhum | Valida a conexão e a presença da tabela. |
| `GET /api/filtros` | Nenhum | Lista as aplicações e URAs distintas registradas na tabela. O período afeta os resultados da busca. |
| `GET /api/logs` | `inicio`, `fim`, `horaInicio`, `horaFim`, `aplicacao`, `ura`, `pagina`, `tamanho` | Contagem e página, da data mais antiga para a mais recente, com desempate crescente por ID. |
| `GET /api/dashboard` | `inicio`, `fim`, `horaInicio`, `horaFim`, `aplicacao`, `ura`, `campo`, `valor` | Totais, série diária, classificação por aplicação e `duracao` com tamanho da amostra e média, mínimo e máximo em segundos. |

`inicio` e `fim` são obrigatórios no formato `AAAA-MM-DD`. A data final é inclusiva. O banco usa a hora gravada na origem. Datas inválidas ou intervalos acima de 90 dias retornam HTTP 400. Uma indisponibilidade do banco retorna HTTP 503. A exportação usa UTF-8, ponto e vírgula e proteção contra a interpretação de texto como fórmula.

As rotas de consulta exigem sessão e devolvem HTTP 401 sem autenticação. Operadores recebem HTTP 403 nas rotas de usuários. O cookie tem duração de oito horas e a sessão expira ao reiniciar a API. O login limita novas tentativas.

### Localizar uma chamada

No filtro **Localizar por**, escolha Número de A ou Número de B. Para buscar pelos campos personalizados, primeiro selecione uma aplicação. Os rótulos vêm de `db_owner.IBK_LOG_SERVER_GENERICO_CAMPOS`. A conta da API precisa de permissão de leitura nessa tabela também.

Digite o número completo para telefone, CPF ou CNPJ. Espaços e pontuação de formatação são ignorados e os zeros à esquerda são preservados. Nos demais campos, a busca procura um trecho literal do valor. A API recebe `campo` e `valor` como parâmetros opcionais em `/api/logs` e `/api/dashboard` e verifica se o campo personalizado pertence à aplicação. `/api/filtros` expõe a lista `campos`, com aplicação, código e rótulo. O log HTTP padrão da aplicação não registra a URL das buscas.

O AppLog usa o cadastro por aplicação para nomear colunas, filtros, detalhes e cabeçalhos do CSV. Os rótulos são formatados para leitura, como **CPF/CNPJ**, **Evento final** e **Tempo da chamada (s)**. O valor gravado no banco permanece intacto.

Em **Todas**, um rótulo comum aparece quando é igual nas aplicações disponíveis. Se todas têm o campo cadastrado e há dois nomes diferentes, o cabeçalho apresenta os dois. Campos sem mapeamento suficiente usam **Campo 1**, **Campo 2** etc. A tabela permite rolagem horizontal. **Detalhes** exibe o valor completo dos textos longos com os rótulos da aplicação do registro.

### Tempo de atendimento

O Dashboard usa o campo cadastrado como **Tempo da chamada(s)** em cada aplicação. Os três indicadores consideram os registros que atendem aos filtros e têm uma duração numérica igual ou superior a zero. Valores vazios, negativos ou inválidos e aplicações sem esse mapeamento ficam fora do cálculo. Zero cadastrado entra na amostra. O portal informa quantos registros do filtro tinham duração válida e exibe um traço quando a amostra está vazia.

No Dashboard, clique em uma barra para abrir o dia no AppLog, ou em uma aplicação para abrir os registros dela no mesmo período. As duas telas mantêm filtros separados. A busca por telefone, CPF e campos cadastrados fica no AppLog.

O botão de 7 ou 30 dias fica verde quando corresponde ao período aplicado. Para um intervalo personalizado, nenhum dos dois fica destacado.

## Validar com o banco local

1. Abra o AppLog, informe **BRADESCO**, de **01/10/2026** a **02/11/2026**, e execute a busca.
2. No banco usado para desenvolver o projeto, o total de referência é **126.237**. Se a carga local mudou, compare com a consulta abaixo. A interface nova ordena do registro mais recente ao mais antigo.
3. Abra a segunda página, inspecione um registro e exporte a página. Abra o Dashboard com os mesmos filtros e confira se o total bate com o AppLog.
4. Teste um dia sem registros e um intervalo acima de 90 dias para conferir os estados de vazio e de validação.

```sql
SELECT COUNT_BIG(*) AS total
FROM [SQL_URA].[dbo].[IBK_LOG_SERVER_GENERICO]
WHERE [APLICACAO] = N'BRADESCO'
  AND [DATA_HORA] >= N'2026-10-01'
  AND [DATA_HORA] <  N'2026-11-03';
```
