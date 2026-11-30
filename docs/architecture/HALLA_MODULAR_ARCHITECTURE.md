# Halla Modular Architecture & Domain-Driven Design Blueprint

## 1. Executive Architecture Summary
Halla is re-architected from coupled modules into a **Modular Monolith (Microservices-Ready)** organized around **7 Bounded Domains** and **72 Logical Modules** while preserving 100% of existing UI designs, Glassmorphism voice room themes, ZEGOCLOUD integrations, user data, and locked production files (`server/app.mjs`, `zego-room.html`, `halaa_rooms_showcase_tab.dart`).

## 2. Bounded Domains & 72 Logical Modules
1. **Core (9):** Core, Authentication, User, Profile, Security, Permission, Session, Settings, Update.
2. **Voice Rooms (11):** Room, Voice, Seat, Room Chat, Room Permission, Room Moderation, Room Theme, Room Effect, Room Ranking, Room Event, Room Music.
3. **Finance & Commerce (11):** Wallet, Currency, Transaction, Recharge, Payment, Gift, Store, Inventory, Commission, Reward, Settlement.
4. **Design & Appearance (10):** Theme Engine, Background, Frame, Badge, Animation, Entrance Effect, Avatar, Chat Bubble, Asset, Seasonal Content.
5. **Social (8):** Friend, Follow, Private Chat, Group Chat, Family, Agency, Social Feed, Blocking.
6. **Games & Levels (9):** Game Engine, Game Catalog, Game Session, Level, Experience, VIP, Achievement, Ranking, Competition.
7. **Admin & Operations (14):** Admin, Server Management, Database Management, Backup, Recovery, Monitoring, Audit, Report, Analytics, Notification, Support, Complaint, Maintenance, Feature Flag.

## 3. Database Schema Isolation (PostgreSQL)
Each domain owns a dedicated schema (`core`, `authentication`, `users`, `rooms`, `voice`, `wallet`, `transactions`, `gifts`, `themes`, `social`, `games`, `administration`, `security`, `notifications`). Direct cross-schema writes are prohibited; cross-domain linking uses unified entity IDs (`user_id`, `room_id`, `transaction_id`, `asset_id`). See `server/migrations/002_halla_modular_schemas.sql`.

## 4. Inter-Module Platform Services (`server/src/platform/`)
- **Halla Central Communication Engine (`communication-engine.mjs`):** Contract-based routing, permission checks, semver compatibility checks, idempotency deduplication, and telemetry.
- **Halla Event Bus (`event-bus.mjs`):** Documented domain events with idempotent Dead-Letter Queue (DLQ) replay. Async events never replace atomic financial transactions.
- **Halla Fault Isolation System (`fault-isolation.mjs`):** Circuit Breaker, Bulkhead concurrency limits, Timeouts, Retry Policies, and Health Checks. Financial/security-critical contracts never silently fall back.
- **Halla Module Registry (`module-registry.mjs`):** Independent per-module versioning, compatibility matrix, rollback support, and critical-module disablement protection.
- **Halla Module Control Center (`module-control-router.mjs`):** Admin API Gateway endpoints (`/api/v1/admin/modules*`, `/api/v1/admin/events/dlq*`, `/api/v1/admin/games*`).

## 5. Decoupled Subsystems
- **Voice Provider Adapter:** Encapsulates ZEGOCLOUD operations without replacing ZEGOCLOUD.
- **Decoupled Game Engine:** Independent per-game sub-modules isolated from voice rooms.
- **IDrive e2 Storage Namespaces:** Strict prefixes (`users/`, `rooms/`, `themes/`, `backgrounds/`, `gifts/`, `frames/`, `badges/`, `animations/`, `games/`, `audio/`, `notifications/`, `backups/`, `releases/`) with access policies and cross-module deletion protection.
