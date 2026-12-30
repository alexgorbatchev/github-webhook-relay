/** Milliseconds since the Unix epoch. */
export type Milliseconds = number;

export function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}
