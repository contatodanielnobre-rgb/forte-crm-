/** Converte as linhas de resultado dos Phantoms (Instagram, Google Maps, LinkedIn e outros) num formato único de prospect.
 *  Puro (sem banco nem rede) para ser testado em tests/phantombuster.test.ts. */

export type PhantomRow = Record<string, unknown>;

export type NormalizedProspect = {
  externalId: string;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  profileUrl: string | null;
  city: string | null;
  category: string | null;
  platform: "Instagram" | "Google Maps" | "LinkedIn" | "Outro";
  notes: string | null;
};

const str = (v: unknown, max = 300): string | null => {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
};

/** primeiro campo preenchido entre as chaves (sem diferenciar maiúsculas) */
function pick(row: PhantomRow, ...keys: string[]): string | null {
  const lower = new Map(Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]));
  for (const k of keys) { const v = str(lower.get(k.toLowerCase()), 2000); if (v) return v; }
  return null;
}

/** URL de perfil comparável: sem protocolo, www, query, hash e barra final; minúscula */
export function canonicalUrl(u: string | null): string | null {
  if (!u) return null;
  const s = u.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  return s || null;
}

function platformOf(row: PhantomRow, url: string | null): NormalizedProspect["platform"] {
  const u = (url ?? "").toLowerCase();
  if (u.includes("instagram.com") || pick(row, "instagramUrl", "instagramProfileUrl")) return "Instagram";
  if (u.includes("google.") && u.includes("maps") || pick(row, "placeUrl", "placeId", "googleMapsUrl")) return "Google Maps";
  if (u.includes("linkedin.com") || pick(row, "linkedinProfileUrl", "linkedInProfileUrl")) return "LinkedIn";
  return "Outro";
}

const cleanPhone = (p: string | null) => {
  if (!p) return null;
  const digits = p.replace(/\D/g, "");
  return digits.length >= 8 ? p.replace(/[^\d+()\-\s]/g, "").trim().slice(0, 40) : null;
};

const cleanWebsite = (w: string | null) => {
  if (!w) return null;
  const s = w.trim();
  if (/instagram\.com|linkedin\.com|facebook\.com|wa\.me|linktr\.ee/i.test(s)) return null; // link de rede social não é site próprio
  return /^https?:\/\//i.test(s) || /^[\w-]+(\.[\w-]+)+/.test(s) ? s.slice(0, 300) : null;
};

export function normalizePhantomRow(row: PhantomRow): NormalizedProspect | null {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  if (pick(row, "error")) return null; // linhas de erro do Phantom (perfil privado, limite etc.)

  const username = pick(row, "username", "instagramUsername", "handle")?.replace(/^@/, "") ?? null;
  let profileUrl = pick(row, "profileUrl", "instagramUrl", "instagramProfileUrl", "linkedinProfileUrl", "linkedInProfileUrl", "placeUrl", "googleMapsUrl", "url", "profileLink");
  if (!profileUrl && username) profileUrl = `https://www.instagram.com/${username}/`;
  const platform = platformOf(row, profileUrl);

  const first = pick(row, "firstName", "first_name"), last = pick(row, "lastName", "last_name");
  const company = pick(row, "companyName", "company", "businessName");
  const name = str(
    pick(row, "fullName", "full_name", "name", "title", "businessName") ?? ([first, last].filter(Boolean).join(" ") || null) ?? company ?? username,
    120,
  );
  if (!name || name.length < 2) return null;

  const phone = cleanPhone(pick(row, "publicPhoneNumber", "contactPhoneNumber", "businessPhoneNumber", "phoneNumber", "phone", "telefone", "whatsapp"));
  const email = pick(row, "publicEmail", "businessEmail", "email", "mail", "professionalEmail")?.toLowerCase().slice(0, 200) ?? null;
  const website = cleanWebsite(pick(row, "website", "externalUrl", "external_url", "companyWebsite", "site"));
  const city = str(pick(row, "city", "cityName", "location", "cidade"), 120);
  const category = str(pick(row, "businessCategory", "category", "categoryName", "industry", "companyIndustry"), 120);

  const externalId = canonicalUrl(profileUrl) ?? (username ? `instagram.com/${username.toLowerCase()}` : null)
    ?? `${name.toLowerCase()}|${(phone ?? email ?? "").replace(/\D/g, "") || email || ""}`;

  const followers = pick(row, "followersCount", "followerCount", "followers");
  const rating = pick(row, "rating", "totalScore");
  const reviews = pick(row, "reviewCount", "reviewsCount");
  const bio = pick(row, "biography", "bio", "description", "headline", "job");
  const notes = [
    `Importado do Phantombuster (${platform})${pick(row, "query") ? ` · busca: ${pick(row, "query")}` : ""}`,
    username ? `@${username}` : null,
    followers ? `Seguidores: ${followers}` : null,
    rating ? `Nota Google: ${rating}${reviews ? ` (${reviews} avaliações)` : ""}` : null,
    pick(row, "address", "fullAddress", "endereco") ? `Endereço: ${pick(row, "address", "fullAddress", "endereco")}` : null,
    email ? `E-mail: ${email}` : null,
    website ? `Site: ${website}` : null,
    profileUrl ? `Perfil: ${profileUrl}` : null,
    bio ? `Bio: ${bio.slice(0, 400)}` : null,
  ].filter(Boolean).join("\n");

  return {
    externalId: externalId.slice(0, 500), name, company: company ? company.slice(0, 160) : null, phone, email, website,
    profileUrl: profileUrl ? profileUrl.slice(0, 500) : null, city, category, platform, notes: notes || null,
  };
}

/** O resultObject do Phantombuster chega como texto JSON (webhook) ou já como objeto; pode ser lista ou objeto com lista dentro. */
export function rowsFromResultObject(raw: unknown): PhantomRow[] {
  let v = raw;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return []; } }
  if (Array.isArray(v)) return v.filter((x): x is PhantomRow => !!x && typeof x === "object" && !Array.isArray(x));
  if (v && typeof v === "object") {
    for (const val of Object.values(v as Record<string, unknown>)) {
      if (Array.isArray(val) && val.some((x) => x && typeof x === "object")) return rowsFromResultObject(val);
    }
    return [v as PhantomRow];
  }
  return [];
}

/** links de arquivo de resultado que o resultObject às vezes traz no lugar dos dados (saídas muito grandes) */
export function fileUrlsFromResultObject(raw: unknown): string[] {
  let v = raw;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return []; } }
  if (!v || typeof v !== "object" || Array.isArray(v)) return [];
  return Object.entries(v as Record<string, unknown>)
    .filter(([k, val]) => /json/i.test(k) && /url/i.test(k) && typeof val === "string" && /^https:\/\//.test(val))
    .map(([, val]) => val as string);
}
