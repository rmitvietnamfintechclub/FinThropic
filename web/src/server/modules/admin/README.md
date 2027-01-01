# admin module

- **Owner:** Backend 2
- **Does:** Dashboard numbers, and the AI spend against the USD 30 budget (`GET /api/admin/ai-spend`, #559). Orchestration only: uses the interfaces of the other modules. The spend is the one exception: it is a sum the database adds up (`ai_spend`, a function over `messages`), read with the admin client; no row of `messages` is read here.
- **Owns tables:** none
- **PBIs:** PBI-036, PBI-053

Add the layer folders `controllers/`, `services/`, `repositories/`, `models/`, `dtos/` and `validators/` when the first file for them exists (git keeps no empty folders). `interfaces/` (the public door) and `constants/` are here already. Copy the shape of `../health/`. This module writes only its own tables
and imports other modules only through their `index.ts`.
