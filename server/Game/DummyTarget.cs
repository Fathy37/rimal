using System.Text.Json;

namespace Rimal.Server.Game;

/// <summary>
/// Server-side training dummy. The hit is rolled here, the HP lives here, and
/// the client only displays what this class returns.
/// </summary>
public sealed class DummyTarget
{
    private readonly object _gate = new();
    private readonly string _path;
    private int _hp = MaxHp;
    private int _hits;
    private int _lastDamage;

    public const int MaxHp = 120;

    public DummyTarget(string dataDir)
    {
        _path = Path.Combine(dataDir, "dummy.json");
        Load();
    }

    private void Load()
    {
        try
        {
            if (!File.Exists(_path)) return;
            var state = JsonSerializer.Deserialize<DummyState>(File.ReadAllText(_path));
            if (state != null && state.Hp > 0 && state.Hp <= MaxHp)
            {
                _hp = state.Hp;
                _hits = state.Hits;
                _lastDamage = state.LastDamage;
            }
        }
        catch { /* a broken file must not stop the server */ }
    }

    private void Save()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
            File.WriteAllText(_path, JsonSerializer.Serialize(new DummyState
            {
                Hp = _hp,
                Hits = _hits,
                LastDamage = _lastDamage
            }));
        }
        catch { }
    }

    public DummyState Hit()
    {
        lock (_gate)
        {
            int dmg = Random.Shared.Next(14, 26);
            _hits++;
            _lastDamage = dmg;
            _hp -= dmg;
            bool reset = false;
            if (_hp <= 0)
            {
                _hp = MaxHp;
                reset = true;
            }
            Save();
            return new DummyState
            {
                Hp = _hp,
                MaxHp = MaxHp,
                Hits = _hits,
                LastDamage = dmg,
                Reset = reset,
                ServerTime = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            };
        }
    }

    public DummyState State()
    {
        lock (_gate)
        {
            return new DummyState
            {
                Hp = _hp,
                MaxHp = MaxHp,
                Hits = _hits,
                LastDamage = _lastDamage,
                ServerTime = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            };
        }
    }
}

public sealed class DummyState
{
    public int Hp { get; set; }
    public int MaxHp { get; set; } = DummyTarget.MaxHp;
    public int Hits { get; set; }
    public int LastDamage { get; set; }
    public bool Reset { get; set; }
    public long ServerTime { get; set; }
}
