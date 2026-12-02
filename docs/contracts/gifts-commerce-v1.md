# Halla commerce HTTP contract v1

Contract for the server integration branch. Pin this document's commit when implementing the client. A breaking change needs a numbered proposal and consumer tests before promotion.

## Send, purchase and activate

| Intent | HTTP | Required input and authorization | Result |
|---|---|---|---|
| Send from a room | POST /api/gifts | Verified account, roomId, recipientId, giftId, retry key. A guest can send a cosmetic room interaction when guest gifts are enabled. | Committed send or guest_preview |
| Send from store | POST /api/v1/gifts/send | Verified account, recipientId, giftId, retry key. Optional roomId applies the same room checks. | Same send receipt |
| Buy for own inventory | POST /api/v1/gifts/purchase | Verified account, giftId, quantity, retry key. No recipient or room. | purchased; inventory owner is the actor; no recipient payout or gift XP |
| Equip or remove | POST /api/v1/gifts/activate | Verified owner, giftId, active (boolean), retry key. Uses the item's slot. | activated or deactivated; no financial debit |
| Catalogue | GET /api/v1/gifts/catalog | Public | gifts array with id, name, price, currency, xpValue, effect and assetVersion |
| Inventory | GET /api/v1/gifts/inventory | Verified owner | items and equipped |
| Room history | GET /api/gifts?room=r1 | Allowed room visitor | gifts ordered oldest to newest (up to 50); deduplicate transactionGroup |
| Wallet | GET /api/wallet or /api/v1/wallet/balance | Verified owner | coins and diamonds (room); wallet.balance in COINS (store) |
| History | GET /api/v1/wallet/transactions | Verified owner | transactions |
| Gift progress | GET /api/v1/levels/progress | Verified owner | progress.xp, level and progressPercent |

Account calls use the user's verified Bearer access token. Sending never uses an ID header to identify the payer. Conflicting sender claims are rejected. The selected recipient must resolve to a server-verified account; in a room the participants must have a server-issued room admission, and bans and gift settings apply. A room guest is identified by x-guest-id, is not a financial account, and may only generate a cosmetic room preview. Guest previews award zero coins, diamonds, inventory and XP. The server assigns all values and applies the feature controls.

Canonical field recipientId also accepts receiverId and toUserId. Canonical roomId also accepts room. Aliases supplied together must match. giftId accepts rose/gift_rose, crown/gift_crown or falcon/gift_falcon. Client compatibility: catalog IDs retain gift_ prefixes; top-level effect and giftId use the unprefixed effect code for built-in gifts. quantity defaults to 1 and must be an integer 1–99. COINS is the charge currency (legacy HALLA_COIN alias). Do not translate GOLD into COINS. Unit costs are 10/100/500 COINS respectively, recipient payouts are 5/50/250 DIAMONDS, and sender XP is 20/250/1500 per unit. Direct store sends use roomId null.

Send Idempotency-Key or body.idempotencyKey (same value when both present). Persist it before submitting and reuse it across transport retries for the same user action, even across room/store routes. Keys are 6–128 ASCII letters, digits or :._-. A new intentional operation gets a new key. An old store client that omits identity or key must be updated; it gets 401 or 400 and no debit. An omitted recipient never selects a default user.

Synthetic request with Bearer session for alice and Idempotency-Key demo-send-0001:

    {"giftId":"gift_rose","receiverId":"bob","toUserId":"bob","room":"r1","quantity":1}

HTTP 200 example (selected fields, sample identifiers):

    {"ok":true,"status":"sent","senderId":"alice","recipientId":"bob","giftId":"rose","roomId":"r1","currency":"COINS","quantity":1,"transactionId":"tx-example","transactionGroup":"tx-example","eventId":"evt-example","effect":"rose","assetVersion":1,"idempotentReplay":false,"giftRecord":{"recipientId":"bob","giftId":"gift_rose","totalCost":10,"xpEarned":20},"wallet":{"userId":"alice","balance":90,"currency":"COINS"},"levelProgress":{"xp":20,"level":1}}

Use transactionGroup for room animation deduplication (also present on guest previews); use eventId for subscriber deduplication. A committed operation includes a durable v1 event with type GiftSent, EffectPurchased or EffectActivated, sourceModule gifts_store, eventId, correlationId equal to transactionId and payload containing the receipt identifiers. guest_preview is room history only. Built-in effects render locally. Downloadable assets are exposed only after read-back verification; assetVersion identifies the immutable version.

Errors use ok:false, error and code for commerce failures. 400 INVALID_RECIPIENT / CONFLICTING_ALIASES / INVALID_QUANTITY / INVALID_IDEMPOTENCY_KEY / INVALID_CURRENCY; 401 for missing user session; 403 for room policy or ownership; 404 for unknown gift, room or recipient; 409 IDEMPOTENCY_CONFLICT / INSUFFICIENT_BALANCE / ITEM_NOT_OWNED; 503 for a disabled feature or unavailable dependency. An insufficient balance example is HTTP 409 {"ok":false,"error":"INSUFFICIENT_BALANCE","code":"INSUFFICIENT_BALANCE"}. Rejected sends do not grant inventory, points or diamonds.

Lost response example: submit demo-send-0001, lose the response after commit, then send again with the same normalized data and key. Expect the stored receipt, the original transactionId/eventId and idempotentReplay:true. Reusing that key with recipientId carol must return 409. Reconciliation of historical pre-v1 sends does not recreate awards or emit a second event.

## Integration notes for the client team (v1, additive)

Both HTTP send routes call GiftCommerce.execute. POST /api/v1/gifts/purchase and /activate use the same operation key namespace. A price or rule update cannot change a committed replay. Store balance reads include top-level balance, coins and diamonds for the published Flutter decoder, plus wallet. The financial room feed omits private wallet details. GET /api/v1/gifts/events reads the authenticated user's persistent inbox; delivery is asynchronous. Wallet reads and inventory are immediately consistent at commit.

Room admission is written when the server issues a ZEGOCLOUD or LiveKit token. Clients with tokens issued before the upgrade must renew them. Every room guest needs a stable x-guest-id across admission and send; every cosmetic send needs a key. The old member marker alone is insufficient for paid delivery. Store recipients must have been observed using a verified account session. Guests cannot spend from an authenticated user's wallet. The pre-v1 room ledger supports replay of an older committed receipt without issuing a new event (eventId null). Imported old store history keeps the recorded recipient; the original intended recipient cannot be reconstructed retrospectively.

### Reads and administrative actions

Administrative commerce paths have prefix /api/v1/admin/commerce/. Use a validated central admin Bearer token. Configuration writes require config.update, MFA and X-Admin-Reason. Financial replay requires finance.outbox.manage, MFA and X-Admin-Reason. Reads below use dashboard.read. Unauthorized callers receive 401/403; no mutation occurs.

| Operation | Request | Success |
|---|---|---|
| Versioned item | POST catalog with code, name, slot, price, diamonds, xpValue, previousVersion, enabled; optional assetId, minLevel, minVipTier, requiredPlan, requiredBadge | 200 data.assetVersion; stale revision or unverified asset gives 409 |
| List immutable versions | GET versions?code=rose | 200 data array newest first |
| Level reward | POST rules with id, minLevel, rewardCode, enabled; GET rules | Rules are durable. Each qualifying account receives each rule once, within the originating send transaction |
| Stage, verify and resume | POST assets with filename, contentType, dataBase64; POST assets/resume with assetId | 200 verified or 202 pending with retryable:true. A failed read-back never publishes an asset. GET /api/v1/gifts/assets/{id} streams verified bytes |
| Observe or redeliver | GET health, stats, dead-letters, audit; POST replay with eventId and consumer | Source and timestamp for worker health; replay returns requeued 0/1 |
| Wallet transfer | POST /api/v1/wallet/transfer with toUserId, amount and retry key, verified session | One COINS transfer and event. Direct target must be a verified account. No receipt exposes the target's balance |

Stored event consumers are account_inbox and usage_stats. Each has its own receipt, lease, attempts, due time and terminal state. An interrupted lease becomes eligible after 30 seconds. Projection and acknowledgement commit together. Six consecutive failures move that consumer's delivery to the durable dead-letter queue. /api/v1/admin/events/dlq is the separate in-memory general module bus. GET /api/v1/admin/commerce/dead-letters is the durable financial view.

### مسارات الأقسام التي تحتاجها شاشة الواجهة

| الإجراء | المسار الفعلي ومصدر البيانات | الصلاحية وحالة التحقق |
|---|---|---|
| تسجيل الدخول وربط هوية خارجية | /api/auth/unified-login و /api/auth/session/sync و /auth/link-account؛ بيانات الجلسة الموثقة وسجل الحسابات | بيانات اعتماد الحساب أو إثبات المزوّد. اختُبرت خدمة الهوية محليًا؛ تسجيل الدخول لدى مزوّد خارجي غير مختبر |
| لوحة الدخول والأدوار والموافقات والتدقيق | /api/v1/auth/admin/login، /api/v1/admin/roles، /api/v1/admin/approvals، /api/v1/admin/audit/logs | جلسة إدارة وصلاحية الإجراء. اختُبرت جلسة الإدارة ورفض حساب المستخدم عبر HTTP. تدقيق التجارة الدائم في commerce/audit |
| الحساب والمحفظة والهدايا | مسارات العقد أعلاه و /api/v1/badges/my؛ SQLite | قراءة المالك والخصم من جلسة المرسل. اختبار HTTP وإعادة تشغيل. الحقل GOLD في واجهة أخرى له دفتر مستقل |
| المستويات والوسام والاشتراك | /api/v1/levels/progress، /api/v1/levels/leaderboard، commerce/rules | XP وقاعدة المستوى ومنحة الوسام من SQLite. قيود VIP والخطة من app_metadata الموثوق halla_vip_tier و halla_plan و halla_plan_expires_at. إصدار اشتراك مدفوع والتحقق من متجر الهاتف غير مختبرين |
| المركبة وتأثير الدخول وإطار الصورة والمايك والدردشة والثيم | purchase ثم activate ثم inventory. الخانات vehicle، entrance، frame، mic، chat، theme | الملكية والتجهيز من SQLite. عرض الرسوم في Flutter والصوت على الهاتف من اختبار التكامل المشترك |
| الدخول إلى الغرفة والمقاعد وإدارة الأعضاء | /api/zego-token، /api/voice، /api/seat، /api/v1/voice-rooms/{room}/settings و /moderators و /requests/resolve | جلسة غرفة؛ صلاحية المالك أو المشرف المخوّل. اختُبرت الرموز محليًا والصلاحيات بحسابات اصطناعية. جودة الصوت الفعلية غير مختبرة |
| الإشعارات وقائمة الداعمين | /api/v1/gifts/events، /api/v1/voice-rooms/{room}/leaderboard | صندوق شخصي دائم. إحصاءات الداعمين والمستلمين من عمليات الإرسال في الفترة المطلوبة. إشعارات نظام الهاتف خارج الاختبار |
| اللحظات والدردشة والحظر والأصدقاء | /api/v1/social/moments، /api/v1/social/chats/{id}/messages، /api/v1/voice-rooms/private-messages و /block | هوية كاتب الرسالة من الجلسة. الرسائل الخاصة في ملف حالة الغرف. تغذية اللحظات والمحادثات العامة في ذاكرة العملية. مزامنة قائمة الأصدقاء بين الأجهزة غير مختبرة |
| الألعاب والمكافآت | GET /api/v1/games/catalog؛ عقد GameEngine الداخلي للمكافآت | كتالوج معلن، ووحدة اللعبة مختبرة منفصلة. المكافأة المالية لجولة لعب حقيقية واشتراك VIP حقيقي غير مثبتين عبر HTTP |
| الثيمات وأعلام الميزات وسجل الواجهات | /api/v1/themes/catalog، /api/v1/feature-flags/evaluate، /api/v1/ui/manifest؛ PATCH /api/v1/admin/ui/manifest | قراءة الكتالوج العام؛ تعديل سجل الواجهات يتطلب config.update. حالة manifest محفوظة في SQLite. النشر إلى نسخة هاتف غير مختبر |
| المراقبة والنسخ والاسترجاع | /api/v1/admin/modules/health، /api/v1/admin/commerce/health، /api/v1/admin/backup/snapshots | جلسة إدارة. مراقب التجارة يقرأ جدول التسليم ويعيد توقيت الرصد. قائمة اللقطات العامة لا تثبت وجود نسخة خارجية |
| الروبوت | /api/v1/admin/robot/* | جلسة إدارة؛ 503 ROBOT_GATEWAY_UNCONFIGURED على الخادم الحالي. اختبارات وحدة الروبوت تستخدم بوابة غرف في الذاكرة. لا تعرضه كخدمة صوت حية |
| الموسيقى وPK والتصويت والفعاليات والمهام والكنز والجوائز الترويجية | تعريفات أزرار في voice-rooms؛ توجد بيانات إعدادات لبعضها | لا يوجد اختبار دفع وتسليم عبر HTTP لهذه الأزرار. رد واجهة الكنز القديم ليس إيصالًا من دفتر التجارة. اعرض الحالة مستقلة حتى توثيق المسار الخاص بكل إجراء |

### Storage, migration and rollback

* The application opens node:sqlite DatabaseSync at HALAA_DB (default halaa.sqlite). The schema automatically applied to this connection is server/migrations/sqlite/007_gift_commerce.sql. Existing PostgreSQL migrations 005_halaa_dynamic_gifts_effects.sql and 006_halaa_robot_orchestrator.sql retain their identifiers and SQL dialect. They are not invoked by app.mjs. No PostgreSQL backfill or production mount was observed.
* settings['finance:ledger'] remains the authoritative COINS/DIAMONDS double-entry journal with historical receipts. BEGIN IMMEDIATE protects all read/check/write steps and the actor/key uniqueness constraint. gift_operations stores normalized request identity and result; gift_events, gift_delivery, gift_inbox and gift_audit hold independent event and delivery state. gift_catalog_versions, gift_assets, gift_inventory, gift_equipped, gift_rules, gift_rule_grants, gift_badges, gift_progress and gift_usage hold the catalogue and user effects. gift_admissions expires with the voice token; commerce_accounts records verified session IDs. The old GOLD tables and old guest history retain their original data.
* The previous UI store's demo Maps are process-local. Historical non-demo holdings can only be recovered from a reviewed closing export made before the old process disappears. The optional snapshot contains archiveId, accounts [{userId,currency:"HALLA_COIN",balance,xp,badges,reviewed:true}], transactions and gifts. Supply only reconciled balances independent of the room ledger; demo defaults are never issued automatically. Historical receiver IDs and source records are kept in gift_store_archive. A repeated archive digest cannot add a second opening balance.
* From server, run `node scripts/rehearse-gift-migration.mjs old-copy.sqlite candidate.sqlite [reviewed-store.json]` (omit the optional argument when absent). The source is opened read-only and the target must be new. The script uses SQLite VACUUM INTO and validates integrity and foreign keys. Set HALAA_DB to the new copy for rehearsal; set HALAA_DATA_DIR separately for room JSON. Compare balances by account/currency, operations, owned/equipped rows, XP, historical receipts and delivery backlog. A database file surviving a process restart gives no evidence about a Render volume surviving deployment.
* To revert a rehearsal, stop both the writer and worker, select the original copy and restart the previous version. The automated restore check reopens that unmodified source. For a shared cutover, freeze writes before taking the snapshot. If the candidate accepted live writes, retain it, drain/reconcile its operations, delivery receipts and new balances before resuming any older writer. Simply restoring the old snapshot after accepting payments would lose transactions.
* Run `node --run test` on Node 22.13+ after installing the locked server dependencies. On a Windows machine with TCP loopback restricted, run `node --run test:ipc`; the two pre-existing TCP-oriented tests use local HTTP over named pipes. The new HTTP fixtures use temporary SQLite files, local sockets and synthetic upstream identities. Run only the end-to-end slice with `node --test src/modules/gifts-store/commerce-http.test.mjs`.
* The local object test writes actual bytes to a test file, injects a mismatched read, reopens SQLite and verifies a retry. The live IDrive check is separate: `node scripts/verify-idrive-test-asset.mjs` requires a dedicated IDRIVE_BUCKET matching HALLA_TEST_IDRIVE_BUCKET, the test endpoint and test credentials from the secret manager. It writes, reads, compares and removes only its randomly named fixture. No external test bucket was available in this handoff.
