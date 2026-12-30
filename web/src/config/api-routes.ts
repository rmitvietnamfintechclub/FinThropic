// Every backend route the frontend calls, in one place.
export const API_ROUTES = {
  health: "/api/health",
  signIn: "/api/auth/sign-in", // #107
  signOut: "/api/auth/sign-out", // #107
  forgotPassword: "/api/auth/forgot-password", // #238
  setPassword: "/api/auth/set-password", // #238
  consent: "/api/consent", // #108
  account: "/api/account", // #364
  accountPassword: "/api/account/password", // #363
  accountAvatar: "/api/account/avatar", // #365
  documents: "/api/documents", // #128 to #136, #494
  users: "/api/users", // #105, #106, #246, #497
  audit: "/api/audit", // #134
  chat: "/api/chat",
  conversations: "/api/conversations", // #401
  citations: "/api/citations",
  ratings: "/api/ratings", // #495
} as const;
