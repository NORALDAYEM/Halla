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
