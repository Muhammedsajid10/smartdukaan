export type OptionalTextTransform = (value: string) => string

function trimmedOptionalText(value: string | null | undefined, transform?: OptionalTextTransform) {
  if (value === undefined || value === null) return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return transform ? transform(trimmed) : trimmed
}

export function normalizeOptionalTextForCreate(
  value: string | null | undefined,
  transform?: OptionalTextTransform
): string | undefined {
  return trimmedOptionalText(value, transform)
}

export function normalizeOptionalTextForUpdate(
  value: string | null | undefined,
  transform?: OptionalTextTransform
): string | null | undefined {
  if (value === undefined) return undefined
  return trimmedOptionalText(value, transform) ?? null
}
