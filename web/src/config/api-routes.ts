// Every backend route the frontend calls, in one place.
export const API_ROUTES = {
  health: "/api/health",
  signIn: "/api/auth/sign-in", // not built yet (PBI-015.3, #107)
  signOut: "/api/auth/sign-out", // proposed, not built yet (#107)
  consent: "/api/consent", // proposed, not built yet (PBI-016.1, #108)
} as const;
