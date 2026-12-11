/** Regra única de senha forte para equipe e afiliados. */
export const PASSWORD_MIN = 8;
export const PASSWORD_HINT = "A senha precisa ter no mínimo 8 caracteres, com letras e números.";
export function passwordError(pw: string | null | undefined): string | null {
  const v = pw ?? "";
  if (v.length < PASSWORD_MIN || !/[A-Za-zÀ-ÿ]/.test(v) || !/\d/.test(v)) return PASSWORD_HINT;
  return null;
}
export function assertStrongPassword(pw: string | null | undefined) {
  const e = passwordError(pw);
  if (e) throw new Error(e);
}
/** Só aceita caminhos internos ("/dashboard"), nunca "//site.com" ou "/\site.com". */
export function safeNext(next: string | null | undefined, fallback: string): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}
