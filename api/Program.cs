using System.Data;
using System.Globalization;
using System.Net;
using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.SqlClient;

var builder = WebApplication.CreateBuilder(args);
var connectionString = builder.Configuration.GetConnectionString("Ura")
    ?? "Server=lpc:.\\DNKLOCAL;Database=SQL_URA;Integrated Security=true;Encrypt=true;TrustServerCertificate=true;";
var schema = builder.Configuration["Logs:Schema"] ?? "dbo";
if (schema is not ("dbo" or "db_owner" or "dbo_owner"))
    throw new InvalidOperationException("Logs:Schema deve ser dbo, db_owner ou dbo_owner.");
var table = $"[{schema}].[IBK_LOG_SERVER_GENERICO]";
const string fieldsTable = "[db_owner].[IBK_LOG_SERVER_GENERICO_CAMPOS]";
var textDates = builder.Configuration.GetValue("Logs:IsoTextDates", true);
const string textTimestamp = """
      CASE
          WHEN CONVERT(nvarchar(max), DATA_HORA) LIKE '[0-9][0-9][0-9][0-9]-%' THEN COALESCE(TRY_CONVERT(datetime2(7), CONVERT(nvarchar(max), DATA_HORA), 126), TRY_CONVERT(datetime2(7), CONVERT(nvarchar(max), DATA_HORA), 121))
          WHEN CONVERT(nvarchar(max), DATA_HORA) LIKE '[0-9][0-9]/[0-9][0-9]/%' THEN TRY_CONVERT(datetime2(7), CONVERT(nvarchar(max), DATA_HORA), 103)
      END
      """;
var users = new PortalUsers(builder.Configuration.GetConnectionString("Portal") ?? connectionString);
if (args is ["--bootstrap-admin", var initialFile])
{
    if (!await users.Bootstrap(initialFile, CancellationToken.None))
        throw new InvalidOperationException("Já existe uma conta no banco do portal.");
    Console.WriteLine("Conta inicial de administrador criada.");
    return;
}
builder.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
{
    options.Cookie.Name = "selbetti.portal";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Strict;
    options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
    options.ExpireTimeSpan = TimeSpan.FromHours(8);
    options.SlidingExpiration = false;
    options.Events.OnRedirectToLogin = context =>
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return Task.CompletedTask;
    };
    options.Events.OnRedirectToAccessDenied = context =>
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return Task.CompletedTask;
    };
});
builder.Services.AddAuthorization();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddFixedWindowLimiter("login", limit =>
    {
        limit.PermitLimit = 8;
        limit.Window = TimeSpan.FromMinutes(1);
        limit.QueueLimit = 0;
    });
});
var app = builder.Build();
app.Use(async (context, next) =>
{
    if (context.Connection.RemoteIpAddress is not { } ip || !IPAddress.IsLoopback(ip))
    {
        context.Response.StatusCode = 403;
        return;
    }
    context.Response.Headers.CacheControl = "no-store";
    await next();
});
app.UseExceptionHandler(error => error.Run(async context =>
{
    context.Response.StatusCode = 503;
    await context.Response.WriteAsJsonAsync(new { message = "Não foi possível consultar o banco local. Verifique a instância e a configuração da API." });
}));
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRouting();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapPost("/api/login", async (LoginRequest request, HttpContext context, CancellationToken ct) =>
{
    var user = await users.Authenticate(request.Login, request.Senha, ct);
    if (user is null) return Results.Unauthorized();
    var identity = new ClaimsIdentity([new Claim(ClaimTypes.Name, user.Login), new Claim(ClaimTypes.Role, user.Perfil)],
        CookieAuthenticationDefaults.AuthenticationScheme);
    await context.SignInAsync(new ClaimsPrincipal(identity));
    return Results.Ok(user);
}).RequireRateLimiting("login");
var api = app.MapGroup("/api").RequireAuthorization();
api.MapGet("/sessao", (ClaimsPrincipal user) => Results.Ok(new { login = user.Identity!.Name, perfil = user.FindFirstValue(ClaimTypes.Role) }));
api.MapGet("/versao", () => Results.Ok(new
{
    versao = typeof(Program).Assembly.GetName().Version?.ToString(3) ?? "desconhecida"
}));
api.MapPost("/sair", async (HttpContext context) =>
{
    await context.SignOutAsync();
    return Results.NoContent();
});
var userAdmin = api.MapGroup("/usuarios").RequireAuthorization(policy => policy.RequireRole("administrador"));
userAdmin.MapGet("", async (CancellationToken ct) => Results.Ok(await users.List(ct)));
userAdmin.MapPost("", async (CreateUserRequest request, CancellationToken ct) =>
{
    var login = request.Login?.Trim();
    if (!PortalUsers.ValidLogin(login) || !PortalUsers.ValidPassword(request.Senha) || request.Perfil is not ("administrador" or "operador"))
        return Results.BadRequest(new { message = "Use um login com até 80 caracteres, uma senha de 12 a 256 caracteres e um perfil válido." });
    if (!await users.Create(login!, request.Senha!, request.Perfil, ct))
        return Results.Conflict(new { message = "Esse login já está cadastrado." });
    return Results.Json(new PortalUser(login!, request.Perfil), statusCode: StatusCodes.Status201Created);
});
api.MapGet("/health", async (CancellationToken ct) =>
{
    await using var connection = await Open(ct);
    await using var cmd = new SqlCommand($"SELECT TOP (0) DATA_HORA FROM {table}", connection);
    await cmd.ExecuteNonQueryAsync(ct);
    return Results.Ok(new { status = "ok" });
});
api.MapGet("/filtros", async (CancellationToken ct) =>
{
    await using var connection = await Open(ct);
    await using var cmd = new SqlCommand($"""
        SELECT DISTINCT CONVERT(nvarchar(128), RTRIM(APLICACAO)) AS valor
        FROM {table} WHERE LEN(APLICACAO) BETWEEN 1 AND 128
        ORDER BY valor OPTION (MAX_GRANT_PERCENT = 5);
        SELECT DISTINCT CONVERT(nvarchar(128), RTRIM(URA)) AS valor
        FROM {table} WHERE LEN(URA) BETWEEN 1 AND 128
        ORDER BY valor OPTION (MAX_GRANT_PERCENT = 5);
        """, connection) { CommandTimeout = 25 };
    await using var rows = await cmd.ExecuteReaderAsync(ct);
    var applications = new List<string>();
    while (await rows.ReadAsync(ct)) applications.Add(rows.GetString(0));
    await rows.NextResultAsync(ct);
    var uras = new List<string>();
    while (await rows.ReadAsync(ct)) uras.Add(rows.GetString(0));
    await rows.DisposeAsync();
    await using var mappings = new SqlCommand($"""
        SELECT RTRIM(APLICACAO), UPPER(TRIM(ID)), TRIM(TEXTO)
        FROM {fieldsTable}
        WHERE NULLIF(TRIM(TEXTO), '') IS NOT NULL
        ORDER BY APLICACAO, ID1;
        """, connection) { CommandTimeout = 25 };
    await using var fieldRows = await mappings.ExecuteReaderAsync(ct);
    var fields = new List<object>();
    var seen = new HashSet<(string, string)>();
    var applicationNames = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    foreach (var name in applications) applicationNames.TryAdd(name, name);
    while (await fieldRows.ReadAsync(ct))
    {
        var field = fieldRows.GetString(1);
        if (Filter.CustomFields.Contains(field)
            && applicationNames.TryGetValue(fieldRows.GetString(0), out var application)
            && seen.Add((application, field)))
        {
            fields.Add(new { aplicacao = application, campo = field, rotulo = fieldRows.GetString(2) });
        }
    }
    return Results.Ok(new { aplicacoes = applications, uras, campos = fields });
});
api.MapGet("/logs", async (string? inicio, string? fim, string? horaInicio, string? horaFim, string? aplicacao, string? ura, string? campo, string? valor, int? pagina, int? tamanho, CancellationToken ct) =>
{
    if (!Filter.TryCreate(inicio, fim, horaInicio, horaFim, aplicacao, ura, campo, valor, out var filter) || pagina is < 1 or > 100000 || tamanho is < 1 or > 100)
        return Results.BadRequest(new { message = Filter.Error });
    var page = pagina ?? 1;
    var size = tamanho ?? 25;
    await using var connection = await Open(ct);
    var (timestamp, timestampType) = await ResolveTimestamp(connection, ct);
    var search = await ResolveSearch(connection, filter, ct);
    if (search is null) return Results.BadRequest(new { message = "O campo selecionado não está cadastrado para esta aplicação." });
    await using var cmd = Query(connection, filter, search, timestamp, timestampType, f => $"""
        SELECT COUNT_BIG(*) FROM {table} WHERE {f};
        SELECT ID, {timestamp} AS DATA_HORA, URA, APLICACAO, NUM_A, NUM_B, CAMPO1, CAMPO2, CAMPO3, CAMPO4, CAMPO5,
               CAMPO6, CAMPO7, CAMPO8, CAMPO9, CAMPO10, CAMPO11, CAMPO12, CAMPO13, CAMPO14,
               CAMPO15, CAMPO16, CAMPO17, CAMPO18, CAMPO19, CAMPO20
        FROM {table}
        WHERE {f}
        ORDER BY {timestamp} ASC, ID ASC
        OFFSET @offset ROWS FETCH NEXT @size ROWS ONLY
        OPTION (MAX_GRANT_PERCENT = 5);
        """);
    cmd.Parameters.Add("@offset", SqlDbType.Int).Value = (page - 1) * size;
    cmd.Parameters.Add("@size", SqlDbType.Int).Value = size;
    await using var rows = await cmd.ExecuteReaderAsync(ct);
    await rows.ReadAsync(ct);
    var total = rows.GetInt64(0);
    await rows.NextResultAsync(ct);
    var items = new List<Dictionary<string, string?>>();
    while (await rows.ReadAsync(ct))
    {
        var item = new Dictionary<string, string?>();
        for (var i = 0; i < rows.FieldCount; i++)
            item[rows.GetName(i)] = rows.IsDBNull(i) ? null : rows.GetValue(i) switch
            {
                DateTime date => date.ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture),
                var value => Convert.ToString(value, CultureInfo.InvariantCulture)
            };
        items.Add(item);
    }
    return Results.Ok(new { total, pagina = page, tamanho = size, itens = items });
});
api.MapGet("/dashboard", async (string? inicio, string? fim, string? horaInicio, string? horaFim, string? aplicacao, string? ura, string? campo, string? valor, CancellationToken ct) =>
{
    if (!Filter.TryCreate(inicio, fim, horaInicio, horaFim, aplicacao, ura, campo, valor, out var filter))
        return Results.BadRequest(new { message = Filter.Error });
    await using var connection = await Open(ct);
    var (timestamp, timestampType) = await ResolveTimestamp(connection, ct);
    var search = await ResolveSearch(connection, filter, ct);
    if (search is null) return Results.BadRequest(new { message = "O campo selecionado não está cadastrado para esta aplicação." });
    var day = $"CONVERT(char(10), {timestamp}, 23)";
    var durationCases = string.Join("\n", Enumerable.Range(1, 20).Select(i => $"WHEN 'CAMPO{i}' THEN CAMPO{i}"));
    await using var cmd = Query(connection, filter, search, timestamp, timestampType, f => $"""
        SELECT COUNT_BIG(*), COUNT(DISTINCT NULLIF(APLICACAO, '')), COUNT(DISTINCT NULLIF(URA, ''))
        FROM {table} WHERE {f} OPTION (MAX_GRANT_PERCENT = 5);
        SELECT {day}, COUNT_BIG(*) FROM {table} WHERE {f}
        GROUP BY {day} ORDER BY {day} OPTION (MAX_GRANT_PERCENT = 5);
        SELECT TOP (8) APLICACAO, COUNT_BIG(*) AS total FROM {table}
        WHERE {f} AND NULLIF(APLICACAO, '') IS NOT NULL
        GROUP BY APLICACAO ORDER BY total DESC, APLICACAO OPTION (MAX_GRANT_PERCENT = 5);
        WITH RegisteredDuration AS (
            SELECT RTRIM(APLICACAO) AS mappedApplication, UPPER(TRIM(ID)) AS mappedField,
                ROW_NUMBER() OVER (PARTITION BY APLICACAO ORDER BY ID1) AS priority
            FROM {fieldsTable}
            WHERE REPLACE(LOWER(TRIM(TEXTO)), ' ', '') = 'tempodachamada(s)'
              AND UPPER(TRIM(ID)) IN ({string.Join(", ", Enumerable.Range(1, 20).Select(i => $"'CAMPO{i}'"))})
        ), FilteredDuration AS (
            SELECT TRY_CONVERT(decimal(19,3), NULLIF(REPLACE(TRIM(CASE mappedField
                {durationCases}
            END), ',', '.'), '')) AS seconds
            FROM {table}
            INNER JOIN RegisteredDuration ON mappedApplication = APLICACAO AND priority = 1
            WHERE {f}
        )
        SELECT COUNT_BIG(*), AVG(seconds), MIN(seconds), MAX(seconds)
        FROM FilteredDuration
        WHERE seconds >= 0
        OPTION (MAX_GRANT_PERCENT = 5);
        """);
    await using var rows = await cmd.ExecuteReaderAsync(ct);
    await rows.ReadAsync(ct);
    var total = rows.GetInt64(0);
    var applications = rows.GetInt32(1);
    var uras = rows.GetInt32(2);
    var dates = new Dictionary<string, long>();
    await rows.NextResultAsync(ct);
    while (await rows.ReadAsync(ct)) dates[rows.GetString(0)] = rows.GetInt64(1);
    var firstDay = DateOnly.FromDateTime(filter.Start);
    var lastDay = DateOnly.FromDateTime(filter.End.AddTicks(-1));
    var days = Enumerable.Range(0, lastDay.DayNumber - firstDay.DayNumber + 1)
        .Select(i => firstDay.AddDays(i).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture))
        .Select(data => new { data, total = dates.GetValueOrDefault(data) });
    await rows.NextResultAsync(ct);
    var ranking = new List<object>();
    while (await rows.ReadAsync(ct)) ranking.Add(new { nome = rows.GetString(0).Trim(), total = rows.GetInt64(1) });
    await rows.NextResultAsync(ct);
    await rows.ReadAsync(ct);
    var duration = new
    {
        amostra = rows.GetInt64(0),
        mediaSegundos = rows.IsDBNull(1) ? (decimal?)null : rows.GetDecimal(1),
        minimoSegundos = rows.IsDBNull(2) ? (decimal?)null : rows.GetDecimal(2),
        maximoSegundos = rows.IsDBNull(3) ? (decimal?)null : rows.GetDecimal(3)
    };
    return Results.Ok(new { total, aplicacoes = applications, uras, dias = days, ranking, duracao = duration });
});
app.Run();

async Task<SqlConnection> Open(CancellationToken ct)
{
    var connection = new SqlConnection(connectionString);
    try { await connection.OpenAsync(ct); return connection; }
    catch { await connection.DisposeAsync(); throw; }
}

async Task<SearchCondition?> ResolveSearch(SqlConnection connection, Filter filter, CancellationToken ct)
{
    if (filter.Field is null) return new(null, null);
    var identifiers = filter.Field is "NUM_A" or "NUM_B";
    if (Filter.CustomFields.Contains(filter.Field))
    {
        await using var mapping = new SqlCommand($"""
            SELECT TOP (1) TRIM(TEXTO)
            FROM {fieldsTable}
            WHERE APLICACAO = @mappingApp AND UPPER(TRIM(ID)) = @field
              AND NULLIF(TRIM(TEXTO), '') IS NOT NULL
            ORDER BY ID1;
            """, connection);
        mapping.Parameters.Add("@mappingApp", SqlDbType.VarChar, 128).Value = filter.Application!;
        mapping.Parameters.Add("@field", SqlDbType.VarChar, 7).Value = filter.Field;
        if (await mapping.ExecuteScalarAsync(ct) is not string label) return null;
        var normalizedLabel = label.Replace("/", "").Replace("_", "").Replace(" ", "");
        identifiers = normalizedLabel.Equals("CPF", StringComparison.OrdinalIgnoreCase)
            || normalizedLabel.Equals("CNPJ", StringComparison.OrdinalIgnoreCase)
            || normalizedLabel.Equals("CPFCNPJ", StringComparison.OrdinalIgnoreCase);
    }

    var column = $"[{filter.Field}]";
    var value = filter.Value!;
    if (identifiers)
    {
        // Ignore common display punctuation without converting identifiers to numbers.
        foreach (var separator in new[] { " ", ".", "-", "/", "(", ")", "+" })
        {
            column = $"REPLACE({column}, '{separator}', '')";
            value = value.Replace(separator, "");
        }
    }
    if (value.Length == 0) return new("1 = 0", null);
    return identifiers ? new($"{column} = @value", value)
        : new($"CHARINDEX(@value, {column}) > 0", value);
}

async Task<(string Expression, SqlDbType ParameterType)> ResolveTimestamp(SqlConnection connection, CancellationToken ct)
{
    await using var command = new SqlCommand($"SELECT TOP (0) DATA_HORA FROM {table}", connection) { CommandTimeout = 25 };
    await using var reader = await command.ExecuteReaderAsync(CommandBehavior.SchemaOnly, ct);
    return reader.GetDataTypeName(0) switch
    {
        "datetime2" => ("DATA_HORA", SqlDbType.DateTime2),
        "datetime" or "smalldatetime" or "date" => ("DATA_HORA", SqlDbType.DateTime),
        "varchar" or "nvarchar" or "char" or "nchar" or "text" or "ntext" => (textTimestamp, SqlDbType.DateTime2),
        _ => throw new InvalidOperationException($"Tipo SQL de DATA_HORA incompatível: {reader.GetDataTypeName(0)}.")
    };
}

SqlCommand Query(SqlConnection connection, Filter filter, SearchCondition search, string timestamp, SqlDbType timestampType, Func<string, string> sql)
{
    var conditions = $"{timestamp} >= @start AND {timestamp} < @end";
    if (filter.Application is not null) conditions += " AND APLICACAO = @app";
    if (filter.Ura is not null) conditions += " AND URA = @ura";
    if (search.Sql is not null) conditions += " AND " + search.Sql;
    var command = new SqlCommand(sql(conditions), connection) { CommandTimeout = 25 };
    command.Parameters.Add("@start", timestampType).Value = filter.Start;
    command.Parameters.Add("@end", timestampType).Value = filter.End;
    var textType = textDates ? SqlDbType.NVarChar : SqlDbType.VarChar;
    if (filter.Application is not null) command.Parameters.Add("@app", textType, 128).Value = filter.Application;
    if (filter.Ura is not null) command.Parameters.Add("@ura", textType, 128).Value = filter.Ura;
    if (search.Value is not null) command.Parameters.Add("@value", SqlDbType.NVarChar, 200).Value = search.Value;
    return command;
}

record SearchCondition(string? Sql, string? Value);

record LoginRequest(string? Login, string? Senha);
record CreateUserRequest(string? Login, string? Senha, string? Perfil);

record Filter(DateTime Start, DateTime End, string? Application, string? Ura, string? Field, string? Value)
{
    public const string Error = "Informe um período válido de até 90 dias, com data e horário inicial anteriores ao limite final. Para localizar uma chamada, selecione um campo e informe um valor de até 200 caracteres.";
    public static readonly HashSet<string> CustomFields = Enumerable.Range(1, 20).Select(i => $"CAMPO{i}").ToHashSet();

    public static bool TryCreate(string? start, string? end, string? startTime, string? endTime, string? application, string? ura, string? field, string? value, out Filter filter)
    {
        filter = null!;
        var culture = CultureInfo.InvariantCulture;
        if (!DateOnly.TryParseExact(start, "yyyy-MM-dd", culture, DateTimeStyles.None, out var first)
            || !DateOnly.TryParseExact(end, "yyyy-MM-dd", culture, DateTimeStyles.None, out var last)
            || first.Year < 1753 || last == DateOnly.MaxValue
            || last.DayNumber - first.DayNumber is < 0 or >= 90
            || application?.Length > 128 || ura?.Length > 128) return false;
        var firstTime = TimeOnly.MinValue;
        var lastTime = new TimeOnly(23, 59);
        if (Normalize(startTime) is { } startValue
            && !TimeOnly.TryParseExact(startValue, "HH:mm", culture, DateTimeStyles.None, out firstTime)) return false;
        if (Normalize(endTime) is { } endValue
            && !TimeOnly.TryParseExact(endValue, "HH:mm", culture, DateTimeStyles.None, out lastTime)) return false;
        var startAt = first.ToDateTime(firstTime);
        var endBefore = last.ToDateTime(lastTime).AddMinutes(1);
        if (startAt >= endBefore) return false;

        application = Normalize(application);
        field = Normalize(field)?.ToUpperInvariant();
        value = Normalize(value);
        if ((field is null) != (value is null) || value?.Length > 200) return false;
        if (field is not null && field is not ("NUM_A" or "NUM_B")
            && (!CustomFields.Contains(field) || application is null)) return false;
        filter = new(startAt, endBefore, application, Normalize(ura), field, value);
        return true;
    }
    private static string? Normalize(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
