namespace Rimal.Server.Game;

public enum CharClass
{
    Blade = 0,
    Hunter = 1,
    Mystic = 2,
}

public sealed class ClassParams
{
    public required string Name { get; init; }
    public required string SkillName { get; init; }      // Arabic, shown in the client
    public required double Range { get; init; }          // basic attack range, tiles
    public required int AttackCdMs { get; init; }
    public required int DmgMin { get; init; }
    public required int DmgMax { get; init; }
    public required int SkillCdMs { get; init; }
    public required double SkillRange { get; init; }
    public required double SkillMult { get; init; }      // skill damage = basic roll * mult
    public required int MaxHp { get; init; }             // level-1 hit points; +20 per level for every class
    public required int MoveCdMs { get; init; }          // lower = faster movement
    public bool SkillHeal { get; init; }                 // skill also heals the caster for the damage dealt
}

public static class CharClasses
{
    public static readonly ClassParams[] All =
    {
        new() { Name = "Blade",  SkillName = "ضربة قوية", MaxHp = 150, MoveCdMs = 190, Range = 1.8, AttackCdMs = 900,  DmgMin = 10, DmgMax = 16, SkillCdMs = 5000, SkillRange = 2.2, SkillMult = 2.5 },
        new() { Name = "Hunter", SkillName = "سهم نافذ",  MaxHp = 110, MoveCdMs = 135, Range = 5.5, AttackCdMs = 800,  DmgMin = 6,  DmgMax = 9,  SkillCdMs = 4000, SkillRange = 7.0, SkillMult = 2.0 },
        new() { Name = "Mystic", SkillName = "جمرة",      MaxHp = 85,  MoveCdMs = 170, Range = 4.5, AttackCdMs = 1100, DmgMin = 7,  DmgMax = 11, SkillCdMs = 4500, SkillRange = 6.0, SkillMult = 2.2, SkillHeal = true },
    };

    public static readonly string[] Names = { "Blade", "Hunter", "Mystic" };

    public static ClassParams Of(CharClass c) => All[(int)c];

    public static bool TryParse(string? s, out CharClass cls)
    {
        cls = CharClass.Blade;
        if (string.IsNullOrWhiteSpace(s)) return false;
        for (int i = 0; i < Names.Length; i++)
            if (string.Equals(Names[i], s.Trim(), StringComparison.OrdinalIgnoreCase))
            {
                cls = (CharClass)i;
                return true;
            }
        return false;
    }
}

/// <summary>Item definitions. All original. Keys are stable ids used on the wire and in saves.</summary>
public static class ItemDefs
{
    public sealed class Def
    {
        public required string Id { get; init; }
        public required string NameAr { get; init; }
        public required bool Usable { get; init; }
        public required int HealAmount { get; init; }
    }

    public static readonly Def Pelt = new() { Id = "pelt", NameAr = "جلد جرو الرمل", Usable = false, HealAmount = 0 };
    public static readonly Def Herb = new() { Id = "herb", NameAr = "عشبة الواحة", Usable = true, HealAmount = 35 };

    public static readonly Def[] All = { Pelt, Herb };

    public static Def? Find(string id) => All.FirstOrDefault(d => d.Id == id);
}

public sealed class ItemStack
{
    public required string Id { get; set; }
    public required int Qty { get; set; }

    public object ToWire()
    {
        var def = ItemDefs.Find(Id);
        return new { id = Id, ar = def?.NameAr ?? Id, qty = Qty, use = def?.Usable == true ? 1 : 0 };
    }
}

public sealed class Player
{
    public required int Id { get; init; }
    public required string Name { get; init; }
    public required CharClass Class { get; set; }
    public int X { get; set; }
    public int Y { get; set; }
    public int Level { get; set; } = 1;
    public int Xp { get; set; } = 0;
    public int MaxHp { get; set; } = 100;
    public int Hp { get; set; } = 100;
    public int Coins { get; set; } = 0;
    public int ArenaPoints { get; set; } = 0;
    public int WeekPts { get; set; } = 0;
    public int WeekId { get; set; } = -1;
    public bool InArena { get; set; }
    public List<ItemStack> Inventory { get; } = new();
    public bool Dead { get; set; }
    public long RespawnAtMs { get; set; }
    public long LastMoveMs { get; set; }
    public long LastAttackMs { get; set; }
    public long LastSkillMs { get; set; }
    public long LastDamageMs { get; set; }
    public long LastRegenMs { get; set; }

    public int XpForNextLevel => Level * 100;

    public void AddItem(string id, int qty)
    {
        var stack = Inventory.FirstOrDefault(s => s.Id == id);
        if (stack != null) stack.Qty += qty;
        else Inventory.Add(new ItemStack { Id = id, Qty = qty });
    }

    public bool RemoveItem(string id, int qty)
    {
        var stack = Inventory.FirstOrDefault(s => s.Id == id);
        if (stack == null || stack.Qty < qty) return false;
        stack.Qty -= qty;
        if (stack.Qty == 0) Inventory.Remove(stack);
        return true;
    }

    public object ToWire() => new
    {
        id = Id,
        n = Name,
        c = CharClasses.Names[(int)Class],
        x = X,
        y = Y,
        hp = Hp,
        mhp = MaxHp,
        lv = Level,
        dead = Dead ? 1 : 0,
        ar = InArena ? 1 : 0,
    };

    public object InvWire(int coins) => new
    {
        t = "inv",
        coins,
        items = Inventory.Select(s => s.ToWire()).ToArray(),
    };
}

public sealed class Mob
{
    public const int AttackCdMs = 1200;
    public const double AttackRange = 1.3;
    public const double LeashRange = 7.0;   // max distance from spawn before it walks home
    public const int ChaseStepMs = 450;

    public required int Id { get; init; }
    public required string Kind { get; init; }
    public required int SpawnX { get; init; }
    public required int SpawnY { get; init; }
    public int X { get; set; }
    public int Y { get; set; }
    public int MaxHp { get; } = 30;
    public int Hp { get; set; } = 30;
    public bool Alive { get; set; } = true;
    public long RespawnAtMs { get; set; }
    public long LastWanderMs { get; set; }
    public long LastAttackMs { get; set; }
    public long LastChaseMs { get; set; }
    public int? TargetPlayerId { get; set; }

    public int RollDamage(Random rng) => rng.Next(4, 9);

    public object ToWire() => new
    {
        id = Id,
        k = Kind,
        x = X,
        y = Y,
        hp = Hp,
        mhp = MaxHp,
        a = Alive ? 1 : 0,
        aggro = TargetPlayerId != null ? 1 : 0,
    };
}

/// <summary>An item lying on the ground, picked up by walking onto its tile.</summary>
public sealed class Drop
{
    public const int DespawnMs = 60000;

    public required int Id { get; init; }
    public required string ItemId { get; init; }
    public required int Qty { get; init; }
    public required int X { get; init; }
    public required int Y { get; init; }
    public long DespawnAtMs { get; set; }

    public object ToWire() => new { id = Id, k = ItemId, x = X, y = Y };
}
