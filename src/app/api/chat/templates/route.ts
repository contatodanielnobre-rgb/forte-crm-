import { chatRoute } from "@/lib/chat/api";
import { cloudTemplates } from "@/lib/chat/cloud-api";
import { whatsappProvider } from "@/lib/chat/provider";
import { zernioTemplates } from "@/lib/chat/zernio";

export const dynamic = "force-dynamic";
export const GET = chatRoute(async () => ({ templates: whatsappProvider() === "zernio" ? await zernioTemplates() : await cloudTemplates() }));
