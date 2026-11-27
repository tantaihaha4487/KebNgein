/** Thai is the only shipped locale. Keep inputs and markup separate from message copy. */
type Slots<S extends string> = S extends `${string}{{${infer Name}}}${infer Rest}`
  ? Name | Slots<Rest>
  : never;

export function formatMessage<const S extends string>(
  message: S,
  values: NoInfer<Record<Slots<S>, string>>,
): string {
  const replacements: Readonly<Record<string, string>> = values;
  return message.replace(/\{\{([a-zA-Z_$][\w$]*)\}\}/g, (token, name: string) =>
    Object.hasOwn(replacements, name) ? replacements[name] : token,
  );
}
