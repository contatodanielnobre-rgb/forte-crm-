/** Chave usada para assinar sessões e tokens. Em produção, sem AUTH_SECRET o sistema se recusa a funcionar
 *  (antes caía numa chave padrão conhecida, o que permitiria forjar sessões). Sem imports de Node: roda também no middleware. */
export function authSecretString(): string {
  const s = process.env.AUTH_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET não configurado no servidor.");
  return "dev-secret-change-me";
}
export const authSecret = () => new TextEncoder().encode(authSecretString());
