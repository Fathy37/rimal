using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Rimal.Server.Data;

/// <summary>
/// JSON-file account store. Passwords are salted SHA-256 hashes; the plain
/// password is never stored. One character per account in this slice.
/// </summary>
public sealed class SaveStore
{
    private sealed class ItemRecord
    {
        public string Id { get; set; } = "";
        public int Qty { get; set; }
    }

    private sealed class CharRecord
    {
        public string Name { get; set; } = "";
        public string Class { get; set; } = "Blade";
        public int Level { get; set; } = 1;
        public int Xp { get; set; } = 0;
        public int Coins { get; set; } = 0;
        public int ArenaPoints { get; set; } = 0;
        public int WeekPts { get; set; } = 0;
        public int WeekId { get; set; } = -1;
        public List<ItemRecord> Inv { get; set; } = new();
    }

    private sealed class AccountRecord
    {
        public string Salt { get; set; } = "";
        public string Hash { get; set; } = "";
        public CharRecord? Char { get; set; }
    }

    private sealed class Db
    {
        public Dictionary<string, AccountRecord> Users { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    }

    private readonly string _path;
    private readonly object _gate = new();
    private readonly Db _db;
    private readonly string? _neonUrl;
    private readonly string? _neonConn;
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(10) };

    public SaveStore(string path)
    {
        _path = path;
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        string? conn = Environment.GetEnvironmentVariable("RIMAL_DBURL");
        if (!string.IsNullOrWhiteSpace(conn))
        {
            try
            {
                string host = conn.Split('@')[1].Split('/')[0];
                _neonUrl = "https://" + host + "/sql";
                _neonConn = conn;
                NeonQuery("create table if not exists kvstore (k text primary key, v text)");
                Console.WriteLine("[save] Neon persistence enabled.");
            }
            catch (Exception e)
            {
                Console.WriteLine("[save] Neon unavailable, using file only: " + e.Message);
                _neonUrl = null; _neonConn = null;
            }
        }
        _db = Load();
    }

    private Db Load()
    {
        if (_neonUrl != null)
        {
            try
            {
                string json = NeonQuery("select v from kvstore where k = 'db'");
                using var doc = JsonDocument.Parse(json);
                var rows = doc.RootElement.GetProperty("rows");
                if (rows.GetArrayLength() > 0)
                    return JsonSerializer.Deserialize<Db>(rows[0].GetProperty("v").GetString()!) ?? new Db();
                return new Db();
            }
            catch (Exception e)
            {
                Console.WriteLine("[save] Neon load failed, using file: " + e.Message);
            }
        }
        if (File.Exists(_path))
        {
            try
            {
                return JsonSerializer.Deserialize<Db>(File.ReadAllText(_path)) ?? new Db();
            }
            catch
            {
                return new Db();
            }
        }
        return new Db();
    }

    private string NeonQuery(string query, params object[] prms)
    {
        string body = JsonSerializer.Serialize(new { query, @params = prms });
        using var req = new HttpRequestMessage(HttpMethod.Post, _neonUrl);
        req.Headers.TryAddWithoutValidation("Neon-Connection-String", _neonConn);
        req.Content = new StringContent(body, Encoding.UTF8, "application/json");
        using var resp = Http.Send(req);
        resp.EnsureSuccessStatusCode();
        return resp.Content.ReadAsStringAsync().GetAwaiter().GetResult();
    }

    private static string Hash(string salt, string password)
    {
        byte[] bytes = SHA256.HashData(Encoding.UTF8.GetBytes(salt + ":" + password));
        return Convert.ToHexString(bytes);
    }

    public bool TryRegister(string user, string password, out string error)
    {
        error = "";
        if (user.Length < 3 || user.Length > 20 || !user.All(char.IsLetterOrDigit))
        {
            error = "Username must be 3-20 letters or digits.";
            return false;
        }
        if (password.Length < 4 || password.Length > 64)
        {
            error = "Password must be 4-64 characters.";
            return false;
        }
        lock (_gate)
        {
            if (_db.Users.ContainsKey(user))
            {
                error = "That username is taken.";
                return false;
            }
            string salt = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
            _db.Users[user] = new AccountRecord { Salt = salt, Hash = Hash(salt, password) };
            Save();
            return true;
        }
    }

    public bool TryLogin(string user, string password)
    {
        lock (_gate)
        {
            if (!_db.Users.TryGetValue(user, out var rec)) return false;
            return rec.Hash == Hash(rec.Salt, password);
        }
    }

    /// <summary>Returns null when the account has no character yet.</summary>
    public static int CurrentWeek => (int)((DateTime.UtcNow - new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalDays / 7);

    public (string name, string cls, int level, int xp, int coins, int ap, int wpts, int wid, List<(string id, int qty)> inv)? GetChar(string user)
    {
        lock (_gate)
        {
            var c = _db.Users[user].Char;
            if (c == null) return null;
            return (c.Name, c.Class, c.Level, c.Xp, c.Coins, c.ArenaPoints, c.WeekPts, c.WeekId, c.Inv.Select(i => (i.Id, i.Qty)).ToList());
        }
    }

    public bool CreateChar(string user, string name, string cls, out string error)
    {
        error = "";
        name = name.Trim();
        if (name.Length < 3 || name.Length > 16 || !name.All(c => char.IsLetterOrDigit(c) || c == '_'))
        {
            error = "Character name must be 3-16 letters, digits or _.";
            return false;
        }
        lock (_gate)
        {
            if (_db.Users[user].Char != null)
            {
                error = "This account already has a character.";
                return false;
            }
            if (_db.Users.Values.Any(a => a.Char != null && string.Equals(a.Char.Name, name, StringComparison.OrdinalIgnoreCase)))
            {
                error = "That character name is taken.";
                return false;
            }
            _db.Users[user].Char = new CharRecord { Name = name, Class = cls };
            Save();
            return true;
        }
    }

    public void SaveChar(string user, int level, int xp, int coins, int ap, int wpts, int wid, List<(string id, int qty)> inv)
    {
        lock (_gate)
        {
            var c = _db.Users[user].Char;
            if (c == null) return;
            c.Level = level;
            c.Xp = xp;
            c.Coins = coins;
            c.ArenaPoints = ap;
            c.WeekPts = wpts;
            c.WeekId = wid;
            c.Inv = inv.Select(i => new ItemRecord { Id = i.id, Qty = i.qty }).ToList();
            Save();
        }
    }

    /// <summary>Top characters by this week's arena points (weekly leaderboard).</summary>
    public List<(string name, string cls, int ap)> GetTopArena(int n)
    {
        lock (_gate)
        {
            int wk = CurrentWeek;
            return _db.Users.Values
                .Where(u => u.Char != null)
                .Select(u => (u.Char!.Name, u.Char.Class, u.Char.WeekId == wk ? u.Char.WeekPts : (u.Char.WeekId == -1 ? u.Char.ArenaPoints : 0)))
                .Where(r => r.Item3 > 0)
                .OrderByDescending(r => r.Item3)
                .ThenBy(r => r.Name)
                .Take(n)
                .ToList();
        }
    }

    private void Save()
    {
        string payload = JsonSerializer.Serialize(_db);
        if (_neonUrl != null)
        {
            try
            {
                NeonQuery("insert into kvstore (k, v) values ('db', $1) on conflict (k) do update set v = excluded.v", payload);
                return;
            }
            catch (Exception e)
            {
                Console.WriteLine("[save] Neon write failed, writing file: " + e.Message);
            }
        }
        string tmp = _path + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(_db, new JsonSerializerOptions { WriteIndented = true }));
        File.Move(tmp, _path, overwrite: true);
    }
}
