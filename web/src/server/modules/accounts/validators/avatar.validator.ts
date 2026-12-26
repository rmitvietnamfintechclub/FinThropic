import { z } from "zod";
import { avatarRequestDtoSchema } from "@/contracts/accounts.dto";
import type { Avatar, AvatarType } from "../interfaces/accounts.interface";

/**
 * What kind of picture these bytes are, from the first bytes of the file; null for anything else, SVG
 * included. The name a sender gives a file proves nothing: a script can be called image/png.
 */
export function avatarTypeOf(bytes: Uint8Array): AvatarType | null {
  const startsWith = (...values: number[]) => values.every((value, i) => bytes[i] === value);
  const textAt = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (startsWith(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (textAt(0, 4) === "RIFF" && textAt(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** The contract's data URL, decoded. Refused when the bytes are not the kind of picture it names. */
const avatarSchema = avatarRequestDtoSchema.transform(({ image }, context): Avatar => {
  const [head, data] = image.split(",");
  const bytes = new Uint8Array(Buffer.from(data, "base64"));
  const type = avatarTypeOf(bytes);
  if (!type || head !== `data:${type};base64`) {
    context.addIssue({ code: "custom", path: ["image"], message: "not the picture it says it is" });
    return z.NEVER;
  }
  return { type, bytes };
});

/**
 * Reads and checks the body of POST /api/account/avatar (#365). A body that is not JSON, a picture
 * that is too long, of another kind or not a picture is a ZodError, so 400 invalid_request.
 */
export async function readAvatarRequest(request: Request): Promise<Avatar> {
  const body: unknown = await request.json().catch(() => undefined);
  return avatarSchema.parse(body);
}

/** The last part of /api/account/avatar/:id as sent. Only ever compared with the session's user id. */
export function readAvatarId(request: Request): string {
  return new URL(request.url).pathname.split("/").pop() ?? "";
}
