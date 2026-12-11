import { handler } from "@/server/http";

export const GET = handler("public", async ({ session }) => ({ session }));
