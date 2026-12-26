import "server-only";
import { auditService } from "@/server/modules/audit";
import { createConsentController } from "./controllers/consent.controller";
import { createOwnAccountController } from "./controllers/ownAccount.controller";
import { createRosterController } from "./controllers/roster.controller";
import { createUserListController } from "./controllers/userList.controller";
import { createUsersController } from "./controllers/users.controller";
import { SupabaseAccountListReader } from "./repositories/accountList.repository";
import { SupabaseAccountReader } from "./repositories/accountReader.repository";
import { SupabaseAuthUserRepository } from "./repositories/authUser.repository";
import { SupabaseAvatarRepository } from "./repositories/avatar.repository";
import { SupabaseConsentRepository } from "./repositories/consent.repository";
import { SupabaseOwnAccountRepository } from "./repositories/ownAccount.repository";
import { SupabaseProfileRepository } from "./repositories/profile.repository";
import { SupabaseProfileWriter } from "./repositories/profileWriter.repository";
import { DefaultAccountListService } from "./services/accountList.service";
import { DefaultAccountsService } from "./services/accounts.service";
import { DefaultConsentService } from "./services/consent.service";
import { DefaultOwnAccountService } from "./services/ownAccount.service";
import { DefaultRosterService } from "./services/roster.service";

// The only door into the accounts module. Other modules import from here, never from inner folders.
export type * from "./interfaces/accounts.interface";

// The caller's own profile, read with their token (Row Level Security applies). The auth module uses it.
export const profileReader = new SupabaseProfileRepository();

// POST /api/users and PATCH /api/users/:id. The repositories build their admin client on each call,
// so importing this door never needs the environment.
const accountsService = new DefaultAccountsService(
  new SupabaseAuthUserRepository(),
  new SupabaseProfileWriter(),
  auditService,
  new SupabaseAccountReader(),
);
export const usersController = createUsersController(accountsService);

// POST /api/users/import/preview and POST /api/users/import (#497). The local mock reads a file with the
// same function.
export const rosterController = createRosterController(
  new DefaultRosterService(accountsService, new SupabaseAccountReader()),
);
export { readRosterFile } from "./services/rosterFile";

// GET /api/users (#246): the account list on the Admin screen.
export const userListController = createUserListController(
  new DefaultAccountListService(new SupabaseAccountListReader()),
);

// POST /api/consent (#108): the signed-in person accepts the privacy notice.
export const consentController = createConsentController(
  new DefaultConsentService(new SupabaseConsentRepository()),
);

// GET and PATCH /api/account (#364) and /api/account/avatar (#365): the signed-in person's own account.
export const ownAccountController = createOwnAccountController(
  new DefaultOwnAccountService(new SupabaseOwnAccountRepository(), new SupabaseAvatarRepository()),
);
