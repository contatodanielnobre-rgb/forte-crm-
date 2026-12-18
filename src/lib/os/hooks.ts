/** Ponte entre as ações do CRM e os fluxos do escritório: usa o banco do app e nunca derruba a ação do usuário. */
import { db } from "@/db";
import type { OsDb } from "./service";
import { runFlowSafe, type FlowActor, type FlowEvent } from "./flows";

export function emitFlow(ev: FlowEvent, actor?: FlowActor) {
  return runFlowSafe(db as unknown as OsDb, ev, actor);
}
