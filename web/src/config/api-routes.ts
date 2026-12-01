// Every backend route the frontend calls, in one place.
export const API_ROUTES = {
  health: "/api/health",
  signIn: "/api/auth/sign-in", // not built yet (PBI-015.3, #107)
  signOut: "/api/auth/sign-out", // proposed, not built yet (#107)
  consent: "/api/consent", // proposed, not built yet (PBI-016.1, #108)
  account: "/api/account", // proposed, not built yet
  accountPassword: "/api/account/password", // proposed, not built yet
  accountAvatar: "/api/account/avatar", // proposed, not built yet
  documents: "/api/documents", // planned, not built yet (#128 to #136)
  users: "/api/users", // planned, not built yet (#105, #106, #246)
  audit: "/api/audit", // planned, not built yet (#134)
  unanswered: "/api/unanswered", // proposed, not decided
  chat: "/api/chat",
  conversations: "/api/conversations", // planned, not built yet (PBI-029)
  citations: "/api/citations", // planned, not built yet (#112)
  ratings: "/api/ratings", // proposed, not built yet (PBI-029)
} as const;
