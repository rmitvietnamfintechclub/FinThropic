// Every backend route the frontend calls, in one place.
export const API_ROUTES = {
  health: "/api/health",
  signIn: "/api/auth/sign-in", // not built yet (PBI-015.3, #107)
} as const;
