/** Pix "copia e cola" (BR Code estático, padrão EMV do Banco Central) a partir da chave Pix da empresa.
 *  Não depende de banco ou gateway: o cliente cola no app do banco e o valor já vem preenchido.
 *  A baixa do pagamento continua manual (lançar o pagamento no Financeiro). */

const f = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

function crc16(payload: string) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
    crc &= 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Remove acentos e caracteres fora do padrão; o BR Code aceita só ASCII simples. */
const ascii = (s: string, max: number) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 .\-]/g, "").trim().slice(0, max);

export function normalizePixKey(key: string) {
  const k = key.trim();
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(k)) return k.toLowerCase(); // e-mail
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) return k.toLowerCase(); // chave aleatória
  const digits = k.replace(/\D/g, "");
  if (k.startsWith("+")) return `+${digits}`; // telefone já com +55
  if (digits.length === 11 && /^\d{2}9/.test(digits) && !/^\d{3}\.\d{3}/.test(k)) return `+55${digits}`; // celular com DDD
  return digits; // CPF / CNPJ
}

export function pixCopiaECola(opts: { key: string; name: string; city: string; amount?: number; txid?: string; description?: string }) {
  const key = normalizePixKey(opts.key);
  const account = f("00", "br.gov.bcb.pix") + f("01", key) + (opts.description ? f("02", ascii(opts.description, 40)) : "");
  const txid = (opts.txid ?? "***").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";
  const payload =
    f("00", "01") +
    f("26", account) +
    f("52", "0000") +
    f("53", "986") +
    (opts.amount && opts.amount > 0 ? f("54", opts.amount.toFixed(2)) : "") +
    f("58", "BR") +
    f("59", ascii(opts.name, 25) || "FORTE COMPANY") +
    f("60", ascii(opts.city, 15) || "FORTALEZA") +
    f("62", f("05", txid)) +
    "6304";
  return payload + crc16(payload);
}
