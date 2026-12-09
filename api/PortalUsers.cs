using System.Data;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Data.SqlClient;

sealed class PortalUsers(string connectionString)
{
    public static bool ValidLogin(string? login) => login is { Length: >= 1 and <= 80 } &&
        login.All(character => char.IsLetterOrDigit(character) || character is '.' or '_' or '-' or '@');

    public static bool ValidPassword(string? password) => password is { Length: >= 12 and <= 256 };

    public async Task<PortalUser?> Authenticate(string? login, string? password, CancellationToken ct)
    {
        login = login?.Trim();
        if (!ValidLogin(login) || !ValidPassword(password)) return null;
        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync(ct);
        await using var command = new SqlCommand("""
            SELECT Login, Perfil, Sal, SenhaHash FROM portal.Usuarios WHERE Login = @login
            """, connection) { CommandTimeout = 8 };
        command.Parameters.Add("@login", SqlDbType.NVarChar, 80).Value = login!;
        await using var rows = await command.ExecuteReaderAsync(ct);
        var found = await rows.ReadAsync(ct);
        var salt = found ? rows.GetFieldValue<byte[]>(2) : new byte[16];
        var hash = found ? rows.GetFieldValue<byte[]>(3) : new byte[32];
        var matches = CryptographicOperations.FixedTimeEquals(Digest(password!, salt), hash);
        return found && matches ? new(rows.GetString(0), rows.GetString(1)) : null;
    }

    public async Task<IReadOnlyList<PortalUser>> List(CancellationToken ct)
    {
        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync(ct);
        await using var command = new SqlCommand("SELECT Login, Perfil FROM portal.Usuarios ORDER BY Login", connection) { CommandTimeout = 8 };
        await using var rows = await command.ExecuteReaderAsync(ct);
        var users = new List<PortalUser>();
        while (await rows.ReadAsync(ct)) users.Add(new(rows.GetString(0), rows.GetString(1)));
        return users;
    }

    public async Task<bool> Create(string login, string password, string role, CancellationToken ct)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        try
        {
            await Insert(login, role, salt, Digest(password, salt), onlyWhenEmpty: false, ct);
            return true;
        }
        catch (SqlException exception) when (exception.Number is 2601 or 2627)
        {
            return false;
        }
    }

    public async Task<bool> Bootstrap(string path, CancellationToken ct)
    {
        var entry = JsonSerializer.Deserialize<CredentialFile>(await File.ReadAllTextAsync(path, ct), JsonSerializerOptions.Web);
        if (entry is null || !ValidLogin(entry.Login) || entry.Salt is null || entry.Hash is null)
            throw new InvalidOperationException("Arquivo de credencial inicial inválido.");
        var salt = Convert.FromBase64String(entry.Salt);
        var hash = Convert.FromBase64String(entry.Hash);
        if (salt.Length != 16 || hash.Length != 32) throw new InvalidOperationException("Arquivo de credencial inicial inválido.");
        return await Insert(entry.Login!, "administrador", salt, hash, onlyWhenEmpty: true, ct);
    }

    private async Task<bool> Insert(string login, string role, byte[] salt, byte[] hash, bool onlyWhenEmpty, CancellationToken ct)
    {
        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync(ct);
        const string insert = """
            INSERT INTO portal.Usuarios (Login, Perfil, Sal, SenhaHash)
            """;
        var statement = onlyWhenEmpty ? insert + """

             SELECT @login, @perfil, @sal, @hash
             WHERE NOT EXISTS (SELECT 1 FROM portal.Usuarios WITH (UPDLOCK, HOLDLOCK))
            """ : insert + " VALUES (@login, @perfil, @sal, @hash)";
        await using var command = new SqlCommand(statement, connection) { CommandTimeout = 8 };
        command.Parameters.Add("@login", SqlDbType.NVarChar, 80).Value = login;
        command.Parameters.Add("@perfil", SqlDbType.VarChar, 16).Value = role;
        command.Parameters.Add("@sal", SqlDbType.Binary, 16).Value = salt;
        command.Parameters.Add("@hash", SqlDbType.Binary, 32).Value = hash;
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }

    private static byte[] Digest(string password, byte[] salt) =>
        Rfc2898DeriveBytes.Pbkdf2(password, salt, 600_000, HashAlgorithmName.SHA256, 32);

    private sealed record CredentialFile(string? Login, string? Salt, string? Hash);
}

sealed record PortalUser(string Login, string Perfil);
