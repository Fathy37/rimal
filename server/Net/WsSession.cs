using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Rimal.Server.Data;
using Rimal.Server.Game;

namespace Rimal.Server.Net;

/// <summary>
/// One WebSocket connection. Handles auth messages directly (register, login,
/// character creation) and queues gameplay messages to the world loop.
/// </summary>
public sealed class WsSession
{
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    private readonly GameServer _server;
    private readonly World _world;
    private readonly SaveStore _store;
    private readonly WebSocket _ws;
    private readonly SemaphoreSlim _sendGate = new(1, 1);

    public string? Account { get; private set; }
    public Player? Player { get; private set; }

    public WsSession(GameServer server, World world, SaveStore store, WebSocket ws)
    {
        _server = server;
        _world = world;
        _store = store;
        _ws = ws;
    }

    /// <summary>Thread-safe send; swallows failures for dead sockets.</summary>
    public void Send(object msg)
    {
        string json = JsonSerializer.Serialize(msg, JsonOpts);
        _ = SendSafe(json);
    }

    private async Task SendSafe(string json)
    {
        try
        {
            byte[] bytes = Encoding.UTF8.GetBytes(json);
            await _sendGate.WaitAsync();
            try
            {
                if (_ws.State == WebSocketState.Open)
                    await _ws.SendAsync(bytes, WebSocketMessageType.Text, true, CancellationToken.None);
            }
            finally
            {
                _sendGate.Release();
            }
        }
        catch { }
    }

    public void NotifyProgress(int level, int xp, int xpNext, int coins)
    {
        Send(new { t = "progress", lv = level, xp, next = xpNext, coins, ap = Player?.ArenaPoints ?? 0 });
    }

    public void SendInv()
    {
        if (Player != null) Send(Player.InvWire(Player.Coins));
    }

    public void PersistProgress() => PersistChar();

    public async Task RunAsync()
    {
        var buffer = new byte[8192];
        try
        {
            while (_ws.State == WebSocketState.Open)
            {
                // Reassemble one text message (may arrive in fragments).
                using var ms = new MemoryStream();
                WebSocketReceiveResult res;
                do
                {
                    res = await _ws.ReceiveAsync(buffer, CancellationToken.None);
                    if (res.MessageType == WebSocketMessageType.Close)
                    {
                        await CloseQuietly();
                        return;
                    }
                    ms.Write(buffer, 0, res.Count);
                } while (!res.EndOfMessage);

                JsonDocument doc;
                try
                {
                    doc = JsonDocument.Parse(ms.ToArray());
                }
                catch
                {
                    Send(new { t = "error", msg = "Bad message." });
                    continue;
                }
                using (doc)
                    Handle(doc.RootElement);
            }
        }
        catch (WebSocketException) { }
        catch (OperationCanceledException) { }
        finally
        {
            PersistChar();
            await CloseQuietly();
        }
    }

    private void Handle(JsonElement msg)
    {
        if (!msg.TryGetProperty("t", out var tProp)) return;
        string type = tProp.GetString() ?? "";

        // Gameplay messages require an entered character; queue them to the world.
        if (Player != null && type is "move" or "attack" or "skill" or "use" or "chat" or "arena" or "hurtme" or "give")
        {
            _world.Enqueue(this, msg);
            return;
        }

        switch (type)
        {
            case "guest":
                {
                    if (Player != null) { Send(new { t = "ok", what = "guest" }); break; }
                    string gname = GetStr(msg, "name");
                    if (string.IsNullOrWhiteSpace(gname)) gname = "ضيف" + _server.AllocatePlayerId();
                    SpawnPlayer(gname, "Blade", 1, 0);
                    Send(new { t = "ok", what = "guest" });
                    EnterWorld();
                    break;
                }
            case "register":
                {
                    string user = GetStr(msg, "user"), pass = GetStr(msg, "pass");
                    if (_store.TryRegister(user, pass, out string error))
                        Send(new { t = "ok", what = "register" });
                    else
                        Send(new { t = "error", msg = error });
                    break;
                }
            case "login":
                {
                    string user = GetStr(msg, "user"), pass = GetStr(msg, "pass");
                    if (!_store.TryLogin(user, pass))
                    {
                        Send(new { t = "error", msg = "Wrong username or password." });
                        break;
                    }
                    Account = user;
                    var chr = _store.GetChar(user);
                    if (chr == null)
                    {
                        Send(new { t = "ok", what = "login", hasChar = false });
                    }
                    else
                    {
                        SpawnPlayer(chr.Value.name, chr.Value.cls, chr.Value.level, chr.Value.xp);
                        Player!.Coins = chr.Value.coins;
                        Player!.ArenaPoints = chr.Value.ap;
                        Player!.WeekPts = chr.Value.wpts;
                        Player!.WeekId = chr.Value.wid;
                        foreach (var (id, qty) in chr.Value.inv)
                            Player.Inventory.Add(new Rimal.Server.Game.ItemStack { Id = id, Qty = qty });
                        Send(new { t = "ok", what = "login", hasChar = true });
                        EnterWorld();
                    }
                    break;
                }
            case "create_char":
                {
                    if (Account == null)
                    {
                        Send(new { t = "error", msg = "Log in first." });
                        break;
                    }
                    string name = GetStr(msg, "name"), clsStr = GetStr(msg, "cls");
                    if (!CharClasses.TryParse(clsStr, out var cls))
                    {
                        Send(new { t = "error", msg = "Pick a class: Blade, Hunter or Mystic." });
                        break;
                    }
                    if (!_store.CreateChar(Account, name, CharClasses.Names[(int)cls], out string error))
                    {
                        Send(new { t = "error", msg = error });
                        break;
                    }
                    SpawnPlayer(name, CharClasses.Names[(int)cls], 1, 0);
                    Send(new { t = "ok", what = "create_char" });
                    EnterWorld();
                    break;
                }
            case "arena_top":
                {
                    if (Player == null)
                    {
                        Send(new { t = "error", msg = "Enter the game first." });
                        break;
                    }
                    var top = _store.GetTopArena(10);
                    Send(new { t = "arena_top", rows = top.Select(r => new { n = r.name, c = r.cls, pts = r.ap }).ToArray() });
                    break;
                }
        }
    }

    private void SpawnPlayer(string name, string cls, int level, int xp)
    {
        var map = _world.Map;
        CharClasses.TryParse(cls, out var clsEnum);
        Player = new Player
        {
            Id = _server.AllocatePlayerId(),
            Name = name,
            Class = clsEnum,
            X = map.Width / 2 + Random.Shared.Next(-3, 4),
            Y = map.Height / 2 + Random.Shared.Next(-3, 4),
            Level = level,
            Xp = xp,
            MaxHp = CharClasses.Of(clsEnum).MaxHp + (level - 1) * 20,
            Hp = CharClasses.Of(clsEnum).MaxHp + (level - 1) * 20,
        };
    }

    private void EnterWorld()
    {
        Send(new { t = "entered", you = Player!.Id, name = Player.Name, lv = Player.Level, xp = Player.Xp, next = Player.XpForNextLevel, ap = Player!.ArenaPoints });
        _world.Enter(this);
    }

    private void PersistChar()
    {
        if (Account != null && Player != null)
            _store.SaveChar(Account, Player.Level, Player.Xp, Player.Coins, Player.ArenaPoints, Player.WeekPts, Player.WeekId,
                Player.Inventory.Select(s => (s.Id, s.Qty)).ToList());
    }

    private static string GetStr(JsonElement msg, string name) =>
        msg.TryGetProperty(name, out var p) ? p.GetString() ?? "" : "";

    private async Task CloseQuietly()
    {
        try
        {
            if (_ws.State == WebSocketState.Open)
                await _ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None);
        }
        catch { }
    }
}
