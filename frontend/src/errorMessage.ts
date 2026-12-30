/** What a failed request says to the reader: the server words its errors for people. */
export function errorMessage(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}
