import { AVATAR_SIZE } from "@/contracts/accounts.dto";

/**
 * The centre square of a picture, made small, as a JPEG data URL. Drawing it again also drops what
 * the file carried besides the picture, such as where a photo was taken. Throws when the browser
 * cannot read the file as a picture.
 */
export async function resizeAvatar(file: File): Promise<string> {
  // "from-image" keeps a phone photo the right way up.
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No drawing surface");
    // JPEG has no transparency: without this, clear areas would turn black.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    const side = Math.min(picture.width, picture.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(
      picture,
      (picture.width - side) / 2,
      (picture.height - side) / 2,
      side,
      side,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    picture.close();
  }
}
