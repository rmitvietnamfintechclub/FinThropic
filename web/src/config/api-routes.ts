// Every backend route the frontend calls, in one place.
export const API_ROUTES = {
  health: "/api/health",
  signIn: "/api/auth/sign-in", // #107
  signOut: "/api/auth/sign-out", // #107
  forgotPassword: "/api/auth/forgot-password", // #238
  setPassword: "/api/auth/set-password", // #238
  consent: "/api/consent", // proposed, mock only until #108
  account: "/api/account", // proposed, mock only
  accountPassword: "/api/account/password", // proposed, mock only
  accountAvatar: "/api/account/avatar", // proposed, mock only
  documents: "/api/documents", // mock only until built (#128 to #136)
  users: "/api/users", // POST is real; the rest is mock only (#105, #106, #246)
  audit: "/api/audit", // #134
  chat: "/api/chat",
  conversations: "/api/conversations", // mock only until PBI-029
  citations: "/api/citations",
  ratings: "/api/ratings", // proposed, mock only until PBI-029
} as const;
