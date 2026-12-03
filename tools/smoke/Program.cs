// Rimal smoke test: drives the real server over WebSocket like a client would.
// Usage: start the server with RIMAL_TEST=1 (enables hurtme/give test hooks),
// then: dotnet run --project tools/smoke
// Exits 0 and prints PASS lines when the whole flow works.

using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

string url = args.Length > 0 ? args[0] : "ws://localhost:8080/ws";
string user = "smoke" + Random.Shared.Next(10000, 99999);
const string pass = "test1234";

int passed = 0, failed = 0;
void Check(bool ok, string name)
{
    Console.WriteLine((ok ? "PASS " : "FAIL ") + name);
    if (ok) passed++; else failed++;
}

var ws = new ClientWebSocket(); // reassigned when the Mystic section reconnects
await ws.ConnectAsync(new Uri(url), CancellationToken.None);
Check(ws.State == WebSocketState.Open, "connect");

var inbox = new List<JsonDocument>();
var wanted = new List<(string type, TaskCompletionSource<JsonDocument> tcs)>();
var readCts = new CancellationTokenSource();

async Task ReadLoop()
{
    var buf = new byte[65536];
    while (ws.State == WebSocketState.Open && !readCts.IsCancellationRequested)
    {
        using var ms = new MemoryStream();
        WebSocketReceiveResult r;
        do
        {
            r = await ws.ReceiveAsync(buf, CancellationToken.None);
            if (r.MessageType == WebSocketMessageType.Close) return;
            ms.Write(buf, 0, r.Count);
        } while (!r.EndOfMessage);
        var doc = JsonDocument.Parse(ms.ToArray());
        string t = doc.RootElement.GetProperty("t").GetString() ?? "";
        lock (wanted)
        {
            var w = wanted.FirstOrDefault(x => x.type == t);
            if (w.tcs != null) { wanted.Remove(w); w.tcs.TrySetResult(doc); continue; }
        }
        lock (inbox) inbox.Add(doc);
    }
}

Task<JsonDocument> WaitFor(string type, int ms = 8000)
{
    lock (inbox)
    {
        for (int i = 0; i < inbox.Count; i++)
        {
            if (inbox[i].RootElement.GetProperty("t").GetString() == type)
            {
                var d = inbox[i];
                inbox.RemoveAt(i);
                return Task.FromResult(d);
            }
        }
    }
    var tcs = new TaskCompletionSource<JsonDocument>(TaskCreationOptions.RunContinuationsAsynchronously);
    lock (wanted) wanted.Add((type, tcs));
    return tcs.Task.WaitAsync(TimeSpan.FromMilliseconds(ms));
}

async Task Send(object o)
{
    byte[] b = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(o));
    await ws.SendAsync(b, WebSocketMessageType.Text, true, CancellationToken.None);
}

// Waits for an ev with a specific k. Non-matching evs are preserved in the inbox.
async Task<JsonDocument?> WaitEv(string kind, int ms = 10000)
{
    var skipped = new List<JsonDocument>();
    var until = DateTime.UtcNow.AddMilliseconds(ms);
    JsonDocument? found = null;
    while (DateTime.UtcNow < until)
    {
        try
        {
            var ev = await WaitFor("ev", (int)Math.Max(200, (until - DateTime.UtcNow).TotalMilliseconds));
            if (ev.RootElement.GetProperty("k").GetString() == kind) { found = ev; break; }
            skipped.Add(ev);
        }
        catch (TimeoutException) { break; }
    }
    lock (inbox) inbox.InsertRange(0, skipped);
    return found;
}

// Drops all queued messages of a type (use before asserting on a fresh one).
void Drain(string type)
{
    lock (inbox) inbox.RemoveAll(d => d.RootElement.GetProperty("t").GetString() == type);
}

JsonElement Me(JsonElement snap, int youId) =>
    snap.GetProperty("ps").EnumerateArray().First(p => p.GetProperty("id").GetInt32() == youId);

async Task<JsonElement> NextSnap()
{
    Drain("snap"); // always read a fresh snapshot, not a stale queued one
    var s = await WaitFor("snap");
    return s.RootElement;
}

var reader = ReadLoop();

// 1. register + login
await Send(new { t = "register", user, pass });
var m = await WaitFor("ok");
Check(m.RootElement.GetProperty("what").GetString() == "register", "register");

await Send(new { t = "login", user, pass });
m = await WaitFor("ok");
Check(m.RootElement.GetProperty("what").GetString() == "login" && m.RootElement.GetProperty("hasChar").GetBoolean() == false, "login (no char yet)");

// 2. character creation (Blade)
await Send(new { t = "create_char", name = "Hero" + Random.Shared.Next(100, 999), cls = "Blade" });
m = await WaitFor("ok");
Check(m.RootElement.GetProperty("what").GetString() == "create_char", "create character");

// 3. enter world: map + inventory + snapshots
m = await WaitFor("entered");
int you = m.RootElement.GetProperty("you").GetInt32();
var invMsg = await WaitFor("inv");
Check(invMsg.RootElement.GetProperty("coins").GetInt32() == 0, "inventory arrives on enter (0 coins)");
m = await WaitFor("map");
Check(m.RootElement.GetProperty("w").GetInt32() == 60, "map received (60x40)");
// Walkability grid from the map rows ('.' = walkable sand) for pathfinding.
var mapRows = m.RootElement.GetProperty("rows").EnumerateArray().Select(r => r.GetString() ?? "").ToArray();
bool WalkOk(int x, int y) => y >= 0 && y < mapRows.Length && x >= 0 && x < mapRows[y].Length && mapRows[y][x] == '.';

// BFS next-step toward a target tile; null when unreachable.
(int dx, int dy)? BfsStep(int fx, int fy, int tx, int ty)
{
    if (fx == tx && fy == ty) return (0, 0);
    int W = mapRows[0].Length, H = mapRows.Length;
    var prev = new int[W * H];
    Array.Fill(prev, -1);
    var q = new Queue<int>();
    int start = fy * W + fx, goal = ty * W + tx;
    prev[start] = start;
    q.Enqueue(start);
    int[] DX = { 1, -1, 0, 0 }, DY = { 0, 0, 1, -1 };
    while (q.Count > 0)
    {
        int cur = q.Dequeue();
        if (cur == goal) break;
        int cx = cur % W, cy = cur / W;
        for (int i = 0; i < 4; i++)
        {
            int nx = cx + DX[i], ny = cy + DY[i];
            if (!WalkOk(nx, ny)) continue;
            int ni = ny * W + nx;
            if (prev[ni] != -1) continue;
            prev[ni] = cur;
            q.Enqueue(ni);
        }
    }
    if (prev[goal] == -1) return null;
    int step = goal;
    while (prev[step] != start) step = prev[step];
    return (step % W - fx, step / W - fy);
}

var snap = await NextSnap();
var me = Me(snap, you);
int x0 = me.GetProperty("x").GetInt32(), y0 = me.GetProperty("y").GetInt32();
Check(true, $"entered + snapshot (spawn {x0},{y0})");
Check(me.GetProperty("mhp").GetInt32() == 150, "class stats: Blade starts with 150 hp");

// 4. movement
await Send(new { t = "move", dx = 1, dy = 0 });
await Task.Delay(250);
snap = await NextSnap();
me = Me(snap, you);
Check(me.GetProperty("x").GetInt32() == x0 + 1, "movement reflected in snapshot");

// helper: walk toward nearest alive mob until in range, then attack (basic or skill)
async Task<bool> FightOnce(string attackType)
{
    for (int step = 0; step < 120; step++)
    {
        snap = await NextSnap();
        me = Me(snap, you);
        int mx = me.GetProperty("x").GetInt32(), my = me.GetProperty("y").GetInt32();
        var mobs = snap.GetProperty("ms").EnumerateArray().Where(z => z.GetProperty("a").GetInt32() == 1).ToList();
        if (mobs.Count == 0) { await Task.Delay(200); continue; }
        var target = mobs.OrderBy(z => Math.Abs(z.GetProperty("x").GetInt32() - mx) + Math.Abs(z.GetProperty("y").GetInt32() - my)).First();
        int tx = target.GetProperty("x").GetInt32(), ty = target.GetProperty("y").GetInt32();
        double dist = Math.Sqrt((tx - mx) * (tx - mx) + (ty - my) * (ty - my));
        if (dist <= 1.8)
        {
            if (attackType == "skill") await Send(new { t = "skill" });
            else await Send(new { t = "attack" });
            return true;
        }
        int dx = Math.Sign(tx - mx), dy = Math.Sign(ty - my);
        if (dx != 0) await Send(new { t = "move", dx, dy = 0 });
        else await Send(new { t = "move", dx = 0, dy });
        await Task.Delay(190);
    }
    return false;
}

// 5. basic attack lands (retry: the mob can wander out of range mid-swing)
bool hitOk = false;
for (int i = 0; i < 6 && !hitOk; i++)
{
    var hitTask = WaitEv("hit", 15000);
    if (await FightOnce("attack") && await hitTask != null) hitOk = true;
}
Check(hitOk, "basic attack lands (hit event)");

// 6. skill lands (bigger damage event kind "skill")
await Task.Delay(4600); // skill cooldown is 5s from connect-time 0, safe to wait
var skillTask = WaitEv("skill", 15000);
Check(await FightOnce("skill") && await skillTask != null, "class skill lands (skill event)");

// 7. mob fights back: after aggro, expect a mob_hit on us
var mobHit = await WaitEv("mob_hit", 15000);
Check(mobHit != null && mobHit!.RootElement.GetProperty("dmg").GetInt32() > 0, "mob fights back (mob_hit event)");

// 8. kill a mob: xp + coins + possibly a drop
var progress = WaitFor("progress", 30000);
var mobDown = WaitEv("mob_down", 30000);
for (int i = 0; i < 50 && (!progress.IsCompleted || !mobDown.IsCompleted); i++)
{
    await FightOnce("attack");
    await Task.Delay(950);
}
Check(progress.IsCompleted && mobDown.IsCompleted, "mob killed (mob_down + progress)");

// 9. drops + pickup: kill mobs until one drops (90% per kill).
// A mob usually dies on our tile (mobs stack onto us when attacking), so the
// drop is collected on the next tick and the inv that follows already has the
// item; otherwise walk onto the ground drop.
async Task<bool> InvHasItems(int ms)
{
    var until = DateTime.UtcNow.AddMilliseconds(ms);
    while (DateTime.UtcNow < until)
    {
        JsonDocument invM;
        try { invM = await WaitFor("inv", (int)Math.Max(200, (until - DateTime.UtcNow).TotalMilliseconds)); }
        catch (TimeoutException) { return false; }
        if (invM.RootElement.GetProperty("items").EnumerateArray().Any()) return true;
    }
    return false;
}
Drain("inv");
bool pickupOk = await InvHasItems(1500); // the section-8 kill may already have dropped under us
for (int killTry = 0; killTry < 4 && !pickupOk; killTry++)
{
    if (killTry > 0)
    {
        // nothing picked up yet: kill another mob
        var p2 = WaitFor("progress", 30000);
        for (int i = 0; i < 50 && !p2.IsCompleted; i++) { await FightOnce("attack"); await Task.Delay(950); }
        if (await InvHasItems(2000)) { pickupOk = true; break; } // drop collected under us
    }
    for (int attempt = 0; attempt < 60 && !pickupOk; attempt++)
    {
        snap = await NextSnap();
        var ds = snap.GetProperty("ds").EnumerateArray().ToList();
        if (ds.Count == 0) break; // no ground drop from this kill; kill again
        var d = ds[0];
        int dx = d.GetProperty("x").GetInt32(), dy = d.GetProperty("y").GetInt32();
        me = Me(snap, you);
        int mx = me.GetProperty("x").GetInt32(), my = me.GetProperty("y").GetInt32();
        if (mx == dx && my == dy)
        {
            pickupOk = await InvHasItems(6000);
            break;
        }
        var step = BfsStep(mx, my, dx, dy);
        if (step == null) break; // unreachable drop; kill again
        var (sx, sy) = step.Value;
        if (sx == 0 && sy == 0) continue;
        await Send(new { t = "move", dx = sx, dy = sy });
        await Task.Delay(190);
    }
}
Check(pickupOk, "drop picked up (inventory has an item)");

// 10. test hooks: give herb, hurt, use herb to heal
Drain("inv");
await Send(new { t = "give", id = "herb" });
var inv3 = await WaitFor("inv");
bool hasHerb = inv3.RootElement.GetProperty("items").EnumerateArray().Any(i => i.GetProperty("id").GetString() == "herb");
Check(hasHerb, "test hook give herb (RIMAL_TEST on)");

await Send(new { t = "hurtme", dmg = 40 });
await Task.Delay(400);
await Send(new { t = "use", id = "herb" });
var useEv = await WaitEv("use", 5000);
Check(useEv != null && useEv!.RootElement.GetProperty("hp").GetInt32() > 0, "use herb heals");

// 11. death and respawn
await Send(new { t = "hurtme", dmg = 999 });
var died = await WaitEv("died", 5000);
Check(died != null, "player dies at 0 hp (died event)");
var revive = await WaitEv("revive", 8000);
Check(revive != null, "player respawns (revive event)");
await Task.Delay(400);
snap = await NextSnap();
me = Me(snap, you);
bool center = me.GetProperty("hp").GetInt32() == me.GetProperty("mhp").GetInt32()
   && me.GetProperty("x").GetInt32() == 30 && me.GetProperty("y").GetInt32() == 20;
if (!center) { snap = await NextSnap(); me = Me(snap, you);
    center = me.GetProperty("hp").GetInt32() == me.GetProperty("mhp").GetInt32()
   && me.GetProperty("x").GetInt32() == 30 && me.GetProperty("y").GetInt32() == 20; }
Check(center, "respawn at map center with full hp");

// 12. chat
await Send(new { t = "chat", msg = "hello rimal" });
var chat = await WaitFor("chat");
Check(chat.RootElement.GetProperty("msg").GetString() == "hello rimal", "chat broadcast");

// 13. Mystic class: low hp pool, skill heals the caster for damage dealt
await readCts.CancelAsync();
try { await reader; } catch { }
ws = new ClientWebSocket();
await ws.ConnectAsync(new Uri(url), CancellationToken.None);
readCts = new CancellationTokenSource();
reader = ReadLoop();
user = "smoke" + Random.Shared.Next(10000, 99999);
await Send(new { t = "register", user, pass });
await WaitFor("ok");
await Send(new { t = "login", user, pass });
await WaitFor("ok");
await Send(new { t = "create_char", name = "Sage" + Random.Shared.Next(100, 999), cls = "Mystic" });
m = await WaitFor("ok");
Check(m.RootElement.GetProperty("what").GetString() == "create_char", "create Mystic character");
m = await WaitFor("entered");
you = m.RootElement.GetProperty("you").GetInt32();
await WaitFor("map");
snap = await NextSnap();
me = Me(snap, you);
Check(me.GetProperty("mhp").GetInt32() == 85, "class stats: Mystic starts with 85 hp");
await Send(new { t = "hurtme", dmg = 60 });
await Task.Delay(300);
var healEv = WaitEv("heal", 20000);
for (int i = 0; i < 12 && !healEv.IsCompleted; i++) { await FightOnce("skill"); await Task.Delay(500); }
Check(healEv.IsCompleted && healEv.Result != null && healEv.Result.RootElement.GetProperty("amt").GetInt32() > 0, "Mystic skill heals caster (heal event)");

readCts.Cancel();
Console.WriteLine($"--- {passed} passed, {failed} failed ---");
return failed == 0 ? 0 : 1;
