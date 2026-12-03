# خطة القتال (رمل 3D) — الخطوة الجاية

الحالة: fx.js متسوّخ في client-web/fx.js لكنه **مش مستورد** في rimal3d.js لحد دلوقتي.
الحيوانات الحالية في rimal3d.js: buildMobs() (سبرايتات ضبع، مشي عشوائي بس، مفيش HP).
الشخصية: hero فيه clips من AnimationLibrary_Godot_Standard.gltf (idle/walk مستخدمين)،
والتبديل بـ playHero(which) — لازم نتأكد إن فيه clip هجوم قبل ما نستخدمه.

## الترتيب
1. import { init as fxInit, spawnDamage, arrow, glow, explode, sandPuff, update as fxUpdate } from './fx.js';
   fxInit(scene, cam) بعد إنشاء المشهد، و fxUpdate(dt) جوه loop().
2. لكل وحش: hp/maxHp/aggro/dead/respawnTimer + شريط HP بسيط (sprite أو div).
3. هجوم أساسي لكل كلاس (زر واحد + كيبورد 1 أو مسافة + زر على الموبايل):
   Blade: ضربة قريبة مداها 3.2 — Hunter: سهم (fx arrow) مداه 12 — Mystic: شعاع سحري (glow) مداه 9.
   cooldown من fx.js (Cooldown) + mana (ManaPool).
4. سكيل لكل كلاس: Blade دوران AoE، Hunter سهم خارق، Mystic كرة نار AoE (explode).
5. موت الوحش: sandPuff + fade + respawn بعد 6 ثواني في مكان جديد + XP.
6. شاشة HP/MP للاعب فوق + أرقام ضرر (spawnDamage).

## قواعد
- أي موديل/أصل جديد لازم يكون CC0/MIT/Apache/BSD ومكتوب في CREDITS.md.
- السكرين شوتس من اللينك الحي فقط: https://rimal-production-f3548ee3.up.railway.app/rimal3d.html
- الديبلوي: export RAILWAY_API_TOKEN=<من Account → Tokens، توكن rimal-deploy-2> ثم
  cd /downloads/rimal && /tmp/rw/node_modules/.bin/railway up --detach  ثم استنى ~80 ثانية.
