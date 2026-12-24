# accounts module

- **Owner:** Backend 1
- **Does:** Create, deactivate and import accounts; record consent; each person's own name and picture.
- **Owns tables:** profiles, and the Storage bucket `avatars`
- **PBIs:** PBI-015, PBI-016, PBI-031, PBI-048

Add the layer folders `controllers/`, `services/`, `repositories/`, `models/`, `dtos/` and `validators/` when the first file for them exists (git keeps no empty folders). `interfaces/` (the public door) and `constants/` are here already. Copy the shape of `../health/`. This module writes only its own tables
and imports other modules only through their `index.ts`.
