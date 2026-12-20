"use server";

import { db } from "@/db";
import { prospects, leads, pipelineStages, leadSources } from "@/db/schema";
import { eq, desc, and, isNull } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { createId } from "@/lib/id";

export type ProspectStatus = "ENCONTRADA" | "ABORDADA" | "INTERESSADA" | "CONVERTIDA";

export interface Prospect {
  id: string;
  name: string;
  segment: string;
  city: string | null;
  phone: string | null;
  hasWebsite: boolean;
  status: ProspectStatus;
  notes: string | null;
  convertedLeadId: string | null;
  ownerId: string | null;
  source?: string | null;
  profileUrl?: string | null;
  email?: string | null;
  website?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export async function listProspects(): Promise<Prospect[]> {
  const user = await requireUser();
  const rows = await db
    .select()
    .from(prospects)
    .where(eq(prospects.ownerId, user.id))
    .orderBy(desc(prospects.createdAt));
  return rows as Prospect[];
}

export async function createProspect(data: {
  name: string;
  segment: string;
  city?: string;
  phone?: string;
  hasWebsite: boolean;
  notes?: string;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  try {
    const user = await requireUser();
    const id = createId();
    await db.insert(prospects).values({
      id,
      name: data.name,
      segment: data.segment,
      city: data.city ?? null,
      phone: data.phone ?? null,
      hasWebsite: data.hasWebsite,
      notes: data.notes ?? null,
      status: "ENCONTRADA",
      ownerId: user.id,
    });
    revalidatePath("/prospeccao");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

export async function updateProspectStatus(
  prospectId: string,
  status: ProspectStatus
): Promise<{ ok: boolean }> {
  const user = await requireUser();
  await db
    .update(prospects)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(prospects.id, prospectId), eq(prospects.ownerId, user.id)));
  revalidatePath("/prospeccao");
  return { ok: true };
}

export async function updateProspect(
  prospectId: string,
  data: {
    name?: string;
    segment?: string;
    city?: string | null;
    phone?: string | null;
    hasWebsite?: boolean;
    notes?: string | null;
  }
): Promise<{ ok: boolean }> {
  const user = await requireUser();
  await db
    .update(prospects)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(prospects.id, prospectId), eq(prospects.ownerId, user.id)));
  revalidatePath("/prospeccao");
  return { ok: true };
}

export async function deleteProspect(prospectId: string): Promise<{ ok: boolean }> {
  const user = await requireUser();
  await db
    .delete(prospects)
    .where(and(eq(prospects.id, prospectId), eq(prospects.ownerId, user.id)));
  revalidatePath("/prospeccao");
  return { ok: true };
}

export async function convertToLead(
  prospectId: string
): Promise<{ ok: boolean; leadId?: string; error?: string }> {
  try {
    const user = await requireUser();

    // Busca o prospect
    const [prospect] = await db
      .select()
      .from(prospects)
      .where(and(eq(prospects.id, prospectId), eq(prospects.ownerId, user.id)))
      .limit(1);

    if (!prospect) return { ok: false, error: "Prospect não encontrado" };
    if (prospect.convertedLeadId) return { ok: false, error: "Já foi convertido" };

    // Busca o estágio padrão do pipeline
    const [defaultStage] = await db
      .select()
      .from(pipelineStages)
      .where(eq(pipelineStages.isDefault, true))
      .limit(1);

    if (!defaultStage) return { ok: false, error: "Nenhum estágio padrão no pipeline" };

    // Busca ou cria a fonte "Prospecção"
    let sourceId: string | null = null;
    const [existingSource] = await db
      .select()
      .from(leadSources)
      .where(eq(leadSources.name, "Prospecção"))
      .limit(1);

    if (existingSource) {
      sourceId = existingSource.id;
    } else {
      const newSourceId = createId();
      await db.insert(leadSources).values({ id: newSourceId, name: "Prospecção" });
      sourceId = newSourceId;
    }

    // Cria o lead
    const leadId = createId();
    await db.insert(leads).values({
      id: leadId,
      name: prospect.name,
      company: prospect.name,
      phone: prospect.phone ?? undefined,
      email: prospect.email ?? undefined,
      segment: prospect.segment,
      notes: prospect.notes ?? undefined,
      stageId: defaultStage.id,
      sourceId,
      ownerId: user.id,
    });

    // Marca prospect como convertido
    await db
      .update(prospects)
      .set({
        status: "CONVERTIDA",
        convertedLeadId: leadId,
        updatedAt: new Date(),
      })
      .where(eq(prospects.id, prospectId));

    revalidatePath("/prospeccao");
    revalidatePath("/pipeline");
    return { ok: true, leadId };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}
