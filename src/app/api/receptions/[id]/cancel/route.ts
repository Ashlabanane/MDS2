import { handler } from "@/server/http";
import { cancelReception } from "@/server/services/receptions";

export const POST = handler<{ id: string }>(["Patron"], async ({ db, actor, notify, params }) => cancelReception(db, actor, notify, params.id));
