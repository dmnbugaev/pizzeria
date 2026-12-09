/**
 * Удаляет ключи со значением undefined.
 * Нужно для передачи частичных Zod-объектов в Prisma update
 * при включённом exactOptionalPropertyTypes.
 */
export function definedFields<T extends Record<string, unknown>>(
  input: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) result[key] = value;
  }
  return result as { [K in keyof T]?: Exclude<T[K], undefined> };
}
