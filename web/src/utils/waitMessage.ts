/** "Too many attempts. Try again in 3 minutes.", from the seconds of a 429's Retry-After header. */
export function waitMessage(start: string, seconds: number | undefined): string {
  if (seconds === undefined) return `${start} Try again in a few minutes.`;
  const minutes = Math.ceil(seconds / 60);
  return `${start} Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}
