const PLACEHOLDER = /\{([a-zA-Z0-9_]+)\}/g;

/** Replaces every `{key}` with `vars[key]`; unknown placeholders are left intact. */
export function fillTemplate(
  template: string,
  vars: Readonly<Record<string, string | number>>,
): string {
  return template.replace(PLACEHOLDER, (match, key: string) => {
    const value = Object.hasOwn(vars, key) ? vars[key] : undefined;
    return value === undefined ? match : String(value);
  });
}
