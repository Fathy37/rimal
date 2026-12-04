using System.Collections.Concurrent;
using System.Text.Json;
using Rimal.Server.Net;

namespace Rimal.Server.Game;

/// <summary>
/// The game world: players, mobs, drops, the map, and the tick loop.
/// Network sessions push actions into a queue; the loop drains the queue,
/// runs mob AI, regen, deaths and respawns, and broadcasts snapshots.
/// All world state is only touched on the loop thread.
/// </summary>
public sealed class World
{
    public const int MoveCooldownMs = 160;
    public const int MobRespawnMs = 15000;
    public const int PlayerRespawnMs = 5000;
    public const int RegenDelayMs = 5000;   // ms without damage before regen starts
    public const int RegenPerSecond = 3;
    public const int SnapshotMs = 250;
    public const int DropCoinsMin = 5;
    public const int DropCoinsMax = 15;
    public const int ArenaMatchMs = 90000;   // draw if nobody falls within 90s
    public const int ArenaWinPoints = 3;
    private static readonly (int x, int y) ArenaA = (3, 34), ArenaB = (10, 34);

    /// <summary>Test-only hooks (hurtme/give), enabled with RIMAL_TEST=1. Never on in normal runs.</summary>
    public static readonly bool TestMode = Environment.GetEnvironmentVariable("RIMAL_TEST") == "1";

    private readonly GameMap _map = MapBuilder.BuildStarter();
    private readonly ConcurrentQueue<(WsSession session, JsonElement msg)> _queue = new();
    private readonly List<WsSession> _entered = new();
    private readonly List<Mob> _mobs = new();
    private readonly List<Drop> _drops = new();
    private readonly Random _rng = new();
    private long _lastSnapshotMs;
    private int _nextMobId = 1;
    private int _nextDropId = 1;
    private readonly List<WsSession> _arenaQueue = new();
    private (WsSession a, WsSession b, long endMs)? _match;

    public GameMap Map => _map;

    public World()
    {
        int cx = _map.Width / 2, cy = _map.Height / 2;
        var spots = new List<(int x, int y)>();
        for (int tries = 0; tries < 400 && spots.Count < 8; tries++)
        {
            int x = _rng.Next(2, _map.Width - 2), y = _rng.Next(2, _map.Height - 2);
            if (!_map.Walkable(x, y)) continue;
            if (Math.Abs(x - cx) < 8 && Math.Abs(y - cy) < 8) continue;
            if (spots.Any(s => Math.Abs(s.x - x) + Math.Abs(s.y - y) < 5)) continue;
            spots.Add((x, y));
        }
        foreach (var (x, y) in spots)
            _mobs.Add(new Mob { Id = _nextMobId++, Kind = "Sand Pup", SpawnX = x, SpawnY = y, X = x, Y = y });
    }

    public void Enqueue(WsSession session, JsonElement msg) => _queue.Enqueue((session, msg.Clone()));

    public void Enter(WsSession session)
    {
        _entered.Add(session);
        session.Send(new { t = "map", w = _map.Width, h = _map.Height, rows = _map.ToRows() });
        session.SendInv();
        Broadcast(new { t = "ev", k = "join", n = session.Player!.Name });
    }

    public void Leave(WsSession session)
    {
        _entered.Remove(session);
        _arenaQueue.Remove(session);
        if (_match != null && (_match.Value.a == session || _match.Value.b == session))
        {
            var other = _match.Value.a == session ? _match.Value.b : _match.Value.a;
            session.Player!.InArena = false;
            EndMatch(other, null, _lastSnapshotMs); // the one who stayed wins
        }
        if (session.Player != null)
        {
            foreach (var m in _mobs)
                if (m.TargetPlayerId == session.Player.Id) m.TargetPlayerId = null;
            session.PersistProgress();
            Broadcast(new { t = "ev", k = "leave", n = session.Player.Name });
        }
    }

    public async Task RunLoopAsync(CancellationToken ct)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        while (!ct.IsCancellationRequested)
        {
            long now = sw.ElapsedMilliseconds;

            while (_queue.TryDequeue(out var item))
                Process(item.session, item.msg, now);

            TickMobs(now);
            TickPlayers(now);
            TickDrops(now);
            TickArena(now);

            if (now - _lastSnapshotMs >= SnapshotMs)
            {
                _lastSnapshotMs = now;
                SendSnapshot();
            }

            try { await Task.Delay(40, ct); } catch (OperationCanceledException) { }
        }
    }

    private void Process(WsSession session, JsonElement msg, long now)
    {
        if (session.Player == null) return;
        var p = session.Player;
        string type = msg.GetProperty("t").GetString() ?? "";
        var cp = CharClasses.Of(p.Class);

        switch (type)
        {
            case "move":
                {
                    if (p.Dead) return;
                    int dx = Clamp(msg.GetProperty("dx").GetInt32());
                    int dy = Clamp(msg.GetProperty("dy").GetInt32());
                    if ((dx == 0) == (dy == 0)) return;
                    if (now - p.LastMoveMs < cp.MoveCdMs) return;
                    int nx = p.X + dx, ny = p.Y + dy;
                    if (!_map.Walkable(nx, ny)) return;
                    p.LastMoveMs = now;
                    p.X = nx;
                    p.Y = ny;
                    TryPickup(session, now);
                    break;
                }
            case "attack":
                {
                    if (p.Dead) return;
                    if (now - p.LastAttackMs < cp.AttackCdMs) return;
                    var opp = OpponentOf(session);
                    if (opp != null)
                    {
                        var op = opp.Player!;
                        if (Dist(p, op) > cp.Range) return;
                        p.LastAttackMs = now;
                        int dmg = _rng.Next(cp.DmgMin, cp.DmgMax + 1) + p.Level * 2;
                        HitPlayer(session, opp, dmg, "pvp_hit", now);
                        return;
                    }
                    var target = NearestMob(p, cp.Range);
                    if (target == null)
                    {
                        // مبارزة في العالم المفتوح: أقرب لاعب تاني في المدى
                        WsSession? victim = null;
                        double best = double.MaxValue;
                        foreach (var s2 in _entered.ToArray())
                        {
                            if (s2 == session || s2.Player == null || s2.Player.Dead) continue;
                            double d = Dist(p, s2.Player);
                            if (d <= cp.Range + 0.5 && d < best) { best = d; victim = s2; }
                        }
                        if (victim == null) return;
                        p.LastAttackMs = now;
                        int dmg3 = _rng.Next(cp.DmgMin, cp.DmgMax + 1) + p.Level * 2;
                        HitPlayerOpen(session, victim, dmg3, now);
                        return;
                    }
                    p.LastAttackMs = now;
                    int dmg2 = _rng.Next(cp.DmgMin, cp.DmgMax + 1) + p.Level * 2;
                    HitMob(session, target, dmg2, "hit");
                    break;
                }
            case "skill":
                {
                    if (p.Dead) return;
                    if (now - p.LastSkillMs < cp.SkillCdMs) return;
                    var opp = OpponentOf(session);
                    double range = cp.SkillRange;
                    Mob? target = null;
                    Player? op = null;
                    if (opp != null)
                    {
                        op = opp.Player!;
                        if (Dist(p, op) > range) return;
                    }
                    else
                    {
                        target = NearestMob(p, range);
                        if (target == null) return;
                    }
                    p.LastSkillMs = now;
                    int dmg = (int)((_rng.Next(cp.DmgMin, cp.DmgMax + 1) + p.Level * 2) * cp.SkillMult);
                    if (opp != null) HitPlayer(session, opp, dmg, "pvp_skill", now);
                    else HitMob(session, target!, dmg, "skill");
                    if (cp.SkillHeal && !p.Dead)
                    {
                        int healed = Math.Min(p.MaxHp - p.Hp, dmg);
                        if (healed > 0)
                        {
                            p.Hp += healed;
                            Broadcast(new { t = "ev", k = "heal", n = p.Name, amt = healed, hp = p.Hp });
                        }
                    }
                    break;
                }
            case "arena":
                {
                    if (p.Dead) return;
                    if (_match != null && (_match.Value.a == session || _match.Value.b == session)) return; // already fighting
                    if (_arenaQueue.Remove(session))
                    {
                        session.Send(new { t = "ev", k = "arena_leave" });
                        break;
                    }
                    _arenaQueue.Add(session);
                    session.Send(new { t = "ev", k = "arena_wait" });
                    if (_arenaQueue.Count >= 2)
                        StartMatch(_arenaQueue[0], _arenaQueue[1], now);
                    break;
                }
            case "use":
                {
                    if (p.Dead) return;
                    string id = msg.TryGetProperty("id", out var ip) ? ip.GetString() ?? "" : "";
                    var def = ItemDefs.Find(id);
                    if (def == null || !def.Usable) return;
                    if (p.Hp >= p.MaxHp) return;
                    if (!p.RemoveItem(id, 1)) return;
                    p.Hp = Math.Min(p.MaxHp, p.Hp + def.HealAmount);
                    session.SendInv();
                    Broadcast(new { t = "ev", k = "use", n = p.Name, ar = def.NameAr, hp = p.Hp });
                    break;
                }
            case "chat":
                {
                    string text = msg.TryGetProperty("msg", out var m) ? (m.GetString() ?? "") : "";
                    text = text.Trim();
                    if (text.Length == 0) return;
                    if (text.Length > 140) text = text[..140];
                    Broadcast(new { t = "chat", from = p.Name, msg = text });
                    break;
                }
            case "hurtme" when TestMode:
                {
                    DamagePlayer(session, msg.GetProperty("dmg").GetInt32(), now);
                    break;
                }
            case "give" when TestMode:
                {
                    string id = msg.GetProperty("id").GetString() ?? "";
                    if (ItemDefs.Find(id) != null)
                    {
                        p.AddItem(id, 1);
                        session.SendInv();
                    }
                    break;
                }
        }
    }

    // ---------- arena (1v1, non-lethal) ----------

    private static double Dist(Player a, Player b) =>
        Math.Sqrt((a.X - b.X) * (a.X - b.X) + (a.Y - b.Y) * (a.Y - b.Y));

    private WsSession? OpponentOf(WsSession session)
    {
        if (_match == null) return null;
        if (_match.Value.a == session) return _match.Value.b;
        if (_match.Value.b == session) return _match.Value.a;
        return null;
    }

    private void StartMatch(WsSession a, WsSession b, long now)
    {
        _arenaQueue.Remove(a);
        _arenaQueue.Remove(b);
        _match = (a, b, now + ArenaMatchMs);
        var pa = a.Player!;
        var pb = b.Player!;
        pa.InArena = pb.InArena = true;
        pa.X = ArenaA.x; pa.Y = ArenaA.y; pa.Hp = pa.MaxHp; pa.Dead = false;
        pb.X = ArenaB.x; pb.Y = ArenaB.y; pb.Hp = pb.MaxHp; pb.Dead = false;
        Broadcast(new { t = "ev", k = "arena_start", a = pa.Name, b = pb.Name });
    }

    /// <summary>ضربة لاعب للاعب في العالم المفتوح (مش محتاجة أرينا).</summary>
    private void HitPlayerOpen(WsSession from, WsSession target, int dmg, long now)
    {
        var p = target.Player!;
        if (p.Dead) return;
        p.Hp -= dmg;
        p.LastDamageMs = now;
        Broadcast(new { t = "ev", k = "pvp_hit", n = p.Name, dmg, hp = Math.Max(p.Hp, 0), by = from.Player!.Name });
        if (p.Hp <= 0)
        {
            p.Hp = 0;
            p.Dead = true;
            p.RespawnAtMs = now + PlayerRespawnMs;
            Broadcast(new { t = "ev", k = "down", n = p.Name, by = from.Player!.Name });
        }
    }

    private void HitPlayer(WsSession from, WsSession target, int dmg, string kind, long now)
    {
        var p = target.Player!;
        if (!p.InArena || p.Dead) return;
        p.Hp -= dmg;
        p.LastDamageMs = now;
        Broadcast(new { t = "ev", k = kind, n = p.Name, dmg, hp = Math.Max(p.Hp, 0), by = from.Player!.Name });
        if (p.Hp <= 0)
        {
            p.Hp = 0;
            EndMatch(from, target, now);
        }
    }

    /// <summary>Ends the match. winner==null means a draw; loser==null means the opponent left.</summary>
    private void EndMatch(WsSession? winner, WsSession? loser, long now)
    {
        if (_match == null) return;
        var a = _match.Value.a;
        var b = _match.Value.b;
        _match = null;
        if (winner != null)
        {
            winner.Player!.ArenaPoints += ArenaWinPoints;
            int wk = Rimal.Server.Data.SaveStore.CurrentWeek;
            if (winner.Player!.WeekId != wk) { winner.Player!.WeekId = wk; winner.Player!.WeekPts = 0; }
            winner.Player!.WeekPts += ArenaWinPoints;
            winner.PersistProgress();
            Broadcast(new { t = "ev", k = "arena_end", w = winner.Player!.Name, l = loser?.Player!.Name ?? "", pts = winner.Player!.ArenaPoints });
        }
        else
        {
            Broadcast(new { t = "ev", k = "arena_draw", a = a.Player!.Name, b = b.Player!.Name });
        }
        int cx = _map.Width / 2, cy = _map.Height / 2;
        foreach (var s in new[] { a, b })
        {
            var p = s.Player!;
            p.InArena = false;
            p.Dead = false;
            p.Hp = p.MaxHp;
            p.X = cx; p.Y = cy;
            s.NotifyProgress(p.Level, p.Xp, p.XpForNextLevel, p.Coins);
        }
    }

    private void TickArena(long now)
    {
        if (_match != null && now >= _match.Value.endMs)
            EndMatch(null, null, now); // time out: draw
    }

    private void HitMob(WsSession session, Mob target, int dmg, string kind)
    {
        var p = session.Player!;
        target.Hp -= dmg;
        target.TargetPlayerId = p.Id; // it fights back
        Broadcast(new { t = "ev", k = kind, id = target.Id, dmg, hp = Math.Max(target.Hp, 0), by = p.Name });
        if (target.Hp <= 0 && target.Alive)
            KillMob(session, target);
    }

    private void KillMob(WsSession session, Mob m)
    {
        long now = _lastSnapshotMs; // loop-time approximation is fine for respawn scheduling
        m.Alive = false;
        m.TargetPlayerId = null;
        m.RespawnAtMs = now + MobRespawnMs;

        var p = session.Player!;
        int coins = _rng.Next(DropCoinsMin, DropCoinsMax + 1);
        p.Coins += coins;
        AwardXp(session, 20);

        // Ground drops: pelt 65%, herb 25%, nothing 10%.
        double r = _rng.NextDouble();
        if (r < 0.65) SpawnDrop("pelt", 1, m.X, m.Y, now);
        else if (r < 0.90) SpawnDrop("herb", 1, m.X, m.Y, now);

        Broadcast(new { t = "ev", k = "mob_down", id = m.Id, by = p.Name, xp = 20, coins });
        session.SendInv();
    }

    private void SpawnDrop(string itemId, int qty, int x, int y, long now)
    {
        _drops.Add(new Drop { Id = _nextDropId++, ItemId = itemId, Qty = qty, X = x, Y = y, DespawnAtMs = now + Drop.DespawnMs });
    }

    private void TryPickup(WsSession session, long now)
    {
        var p = session.Player!;
        var drop = _drops.FirstOrDefault(d => d.X == p.X && d.Y == p.Y);
        if (drop == null) return;
        _drops.Remove(drop);
        p.AddItem(drop.ItemId, drop.Qty);
        var def = ItemDefs.Find(drop.ItemId);
        session.SendInv();
        Broadcast(new { t = "ev", k = "pickup", n = p.Name, ar = def?.NameAr ?? drop.ItemId, qty = drop.Qty });
    }

    private void DamagePlayer(WsSession session, int dmg, long now)
    {
        var p = session.Player!;
        if (p.Dead) return;
        p.Hp -= dmg;
        p.LastDamageMs = now;
        Broadcast(new { t = "ev", k = "mob_hit", n = p.Name, dmg, hp = Math.Max(p.Hp, 0) });
        if (p.Hp <= 0)
        {
            p.Hp = 0;
            p.Dead = true;
            p.RespawnAtMs = now + PlayerRespawnMs;
            foreach (var m in _mobs)
                if (m.TargetPlayerId == p.Id) m.TargetPlayerId = null;
            Broadcast(new { t = "ev", k = "died", n = p.Name });
        }
    }

    private void TickPlayers(long now)
    {
        foreach (var s in _entered)
        {
            var p = s.Player;
            if (p == null) continue;
            if (p.Dead)
            {
                if (now >= p.RespawnAtMs)
                {
                    p.Dead = false;
                    p.Hp = p.MaxHp;
                    p.X = _map.Width / 2;
                    p.Y = _map.Height / 2;
                    p.LastDamageMs = 0;
                    Broadcast(new { t = "ev", k = "revive", n = p.Name });
                }
                continue;
            }
            // Standing on a drop picks it up (also covers drops spawning under you).
            TryPickup(s, now);
            // Out-of-combat regen.
            if (p.Hp < p.MaxHp && p.LastDamageMs > 0 && now - p.LastDamageMs >= RegenDelayMs)
            {
                if (now - p.LastRegenMs >= 1000)
                {
                    p.LastRegenMs = now;
                    p.Hp = Math.Min(p.MaxHp, p.Hp + RegenPerSecond);
                }
            }
        }
    }

    private void TickMobs(long now)
    {
        foreach (var m in _mobs)
        {
            if (!m.Alive)
            {
                if (now >= m.RespawnAtMs)
                {
                    m.Alive = true;
                    m.Hp = m.MaxHp;
                    m.X = m.SpawnX;
                    m.Y = m.SpawnY;
                    m.TargetPlayerId = null;
                    Broadcast(new { t = "ev", k = "respawn", id = m.Id });
                }
                continue;
            }

            var target = m.TargetPlayerId != null
                ? _entered.Select(s => s.Player).FirstOrDefault(p => p != null && p.Id == m.TargetPlayerId && !p.Dead && !p.InArena)
                : null;
            if (target == null)
            {
                if (m.TargetPlayerId != null) m.TargetPlayerId = null;
                Wander(m, now);
                continue;
            }

            double distHome = Math.Sqrt((m.X - m.SpawnX) * (m.X - m.SpawnX) + (m.Y - m.SpawnY) * (m.Y - m.SpawnY));
            if (distHome > Mob.LeashRange)
            {
                // Leashed: walk home and heal.
                m.TargetPlayerId = null;
                StepToward(m, m.SpawnX, m.SpawnY);
                if (m.X == m.SpawnX && m.Y == m.SpawnY) m.Hp = m.MaxHp;
                continue;
            }

            double dist = Math.Sqrt((m.X - target.X) * (m.X - target.X) + (m.Y - target.Y) * (m.Y - target.Y));
            if (dist <= Mob.AttackRange)
            {
                if (now - m.LastAttackMs >= Mob.AttackCdMs)
                {
                    m.LastAttackMs = now;
                    var session = _entered.FirstOrDefault(s => s.Player != null && s.Player.Id == target.Id);
                    if (session != null)
                        DamagePlayer(session, m.RollDamage(_rng), now);
                }
            }
            else if (now - m.LastChaseMs >= Mob.ChaseStepMs)
            {
                m.LastChaseMs = now;
                StepToward(m, target.X, target.Y);
            }
        }
    }

    private void Wander(Mob m, long now)
    {
        if (now - m.LastWanderMs < 1500) return;
        m.LastWanderMs = now;
        if (_rng.NextDouble() < 0.5) return;
        int dx = _rng.Next(-1, 2), dy = dx == 0 ? _rng.Next(-1, 2) : 0;
        int nx = m.X + dx, ny = m.Y + dy;
        if (Math.Abs(nx - m.SpawnX) + Math.Abs(ny - m.SpawnY) > 4) return;
        if (!_map.Walkable(nx, ny)) return;
        m.X = nx;
        m.Y = ny;
    }

    private void StepToward(Mob m, int tx, int ty)
    {
        int dx = Math.Sign(tx - m.X), dy = Math.Sign(ty - m.Y);
        if (dx != 0 && _map.Walkable(m.X + dx, m.Y)) m.X += dx;
        else if (dy != 0 && _map.Walkable(m.X, m.Y + dy)) m.Y += dy;
    }

    private void TickDrops(long now)
    {
        _drops.RemoveAll(d => now >= d.DespawnAtMs);
    }

    private Mob? NearestMob(Player p, double range)
    {
        Mob? best = null;
        double bestD = range;
        foreach (var m in _mobs)
        {
            if (!m.Alive) continue;
            double d = Math.Sqrt((m.X - p.X) * (m.X - p.X) + (m.Y - p.Y) * (m.Y - p.Y));
            if (d <= bestD) { best = m; bestD = d; }
        }
        return best;
    }

    private void AwardXp(WsSession session, int xp)
    {
        var p = session.Player!;
        p.Xp += xp;
        while (p.Xp >= p.XpForNextLevel)
        {
            p.Level++;
            p.MaxHp += 20;
            p.Hp = p.MaxHp;
            Broadcast(new { t = "ev", k = "level_up", n = p.Name, lv = p.Level });
            session.PersistProgress();
        }
        session.NotifyProgress(p.Level, p.Xp, p.XpForNextLevel, p.Coins);
    }

    /// <summary>لقطة للاعبين المتصلين — بتُستخدم في /api/world كدليل من السيرفر.</summary>
    public object[] PlayersWire() => _entered.ToArray().Where(s => s.Player != null).Select(s => s.Player!.ToWire()).ToArray();

    private void SendSnapshot()
    {
        if (_entered.Count == 0) return;
        var players = _entered.Where(s => s.Player != null).Select(s => s.Player!.ToWire()).ToArray();
        var mobs = _mobs.Select(m => m.ToWire()).ToArray();
        var drops = _drops.Select(d => d.ToWire()).ToArray();
        Broadcast(new { t = "snap", ps = players, ms = mobs, ds = drops });
    }

    private void Broadcast(object msg)
    {
        foreach (var s in _entered.ToArray())
            s.Send(msg);
    }

    private static int Clamp(int v) => v < -1 ? -1 : v > 1 ? 1 : v;
}
