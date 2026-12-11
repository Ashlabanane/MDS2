import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { NotificationEvent, SessionInfo, StaffRole } from "@/lib/types";
import type { Db, Executor } from "../db";
import { clients, notifications, pushSubscriptions, secrets, users } from "../db/schema";
import { getSettings } from "./settings";

export type NotificationRequest = {
  event: NotificationEvent;
  title: string;
  body: string;
  link?: string;
  roles?: StaffRole[];
  userIds?: string[];
  clientId?: string;
};

/** Accumule les notifications d'une requête et les envoie après l'écriture. */
export class NotificationBuffer {
  private items: NotificationRequest[] = [];

  emit(request: NotificationRequest) {
    this.items.push(request);
  }

  async flush(db: Db) {
    const items = this.items;
    this.items = [];
    for (const item of items) await deliver(db, item);
  }
}

async function deliver(db: Db, request: NotificationRequest) {
  const appSettings = await getSettings(db);
  if (!appSettings.notifications.events[request.event]) return;

  const conditions = [];
  if (request.roles?.length) conditions.push(inArray(users.role, request.roles));
  if (request.userIds?.length) conditions.push(inArray(users.id, request.userIds));
  const recipients = conditions.length
    ? await db.select({ id: users.id }).from(users).where(and(eq(users.active, true), or(...conditions)))
    : [];

  const base = { title: request.title, body: request.body, link: request.link };
  const rows: (typeof notifications.$inferInsert)[] = recipients.map((u) => ({ ...base, userId: u.id }));
  if (request.clientId) rows.push({ ...base, clientId: request.clientId });
  if (rows.length) await db.insert(notifications).values(rows);

  await Promise.allSettled([
    sendPush(db, request, recipients.map((r) => r.id)),
    sendEmail(db, request, recipients.length > 0),
  ]);
}

// ---------------------------------------------------------------- push web

let vapidCache: { publicKey: string; privateKey: string } | undefined;

export async function getVapidKeys(db: Executor) {
  if (vapidCache) return vapidCache;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return (vapidCache = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY });
  }
  const rows = await db.select().from(secrets).where(inArray(secrets.key, ["vapid_public", "vapid_private"]));
  const pub = rows.find((r) => r.key === "vapid_public")?.value;
  const priv = rows.find((r) => r.key === "vapid_private")?.value;
  if (pub && priv) return (vapidCache = { publicKey: pub, privateKey: priv });
  const webpush = (await import("web-push")).default;
  const keys = webpush.generateVAPIDKeys();
  await db
    .insert(secrets)
    .values([
      { key: "vapid_public", value: keys.publicKey },
      { key: "vapid_private", value: keys.privateKey },
    ])
    .onConflictDoNothing();
  return getVapidKeys(db);
}

async function sendPush(db: Db, request: NotificationRequest, userIds: string[]) {
  const targets = [];
  if (userIds.length) targets.push(inArray(pushSubscriptions.userId, userIds));
  if (request.clientId) targets.push(eq(pushSubscriptions.clientId, request.clientId));
  if (!targets.length) return;
  const subs = await db.select().from(pushSubscriptions).where(or(...targets));
  if (!subs.length) return;

  const webpush = (await import("web-push")).default;
  const keys = await getVapidKeys(db);
  const { company } = await getSettings(db);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? `mailto:${company.email || "contact@example.com"}`, keys.publicKey, keys.privateKey);
  const payload = JSON.stringify({ title: request.title, body: request.body, link: request.link ?? "/" });

  await Promise.allSettled(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload);
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
      }
    }),
  );
}

// ---------------------------------------------------------------- e-mail

export function isEmailConfigured() {
  return Boolean(process.env.SMTP_URL || process.env.SMTP_HOST);
}

async function sendEmail(db: Db, request: NotificationRequest, toStaff: boolean) {
  if (!isEmailConfigured()) return;
  const appSettings = await getSettings(db);
  if (!appSettings.notifications.emailEnabled) return;

  const to: string[] = [];
  if (toStaff && appSettings.notifications.emailRecipients) {
    to.push(...appSettings.notifications.emailRecipients.split(/[,;\s]+/).filter(Boolean));
  }
  if (request.clientId) {
    const [client] = await db.select({ email: clients.email }).from(clients).where(eq(clients.id, request.clientId));
    if (client?.email) to.push(client.email);
  }
  if (!to.length) return;

  const nodemailer = (await import("nodemailer")).default;
  const transport = process.env.SMTP_URL
    ? nodemailer.createTransport(process.env.SMTP_URL)
    : nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? 587),
        secure: process.env.SMTP_SECURE === "true",
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      });
  const baseUrl = process.env.APP_URL ?? "";
  const link = request.link && baseUrl ? `\n\n${baseUrl}${request.link}` : "";
  await transport.sendMail({
    from: process.env.SMTP_FROM ?? appSettings.company.email ?? undefined,
    to: to.join(", "),
    subject: `[${appSettings.company.name}] ${request.title}`,
    text: `${request.body}${link}`,
  });
}

// ---------------------------------------------------------------- lecture

function recipientFilter(session: SessionInfo) {
  return session.role === "Pro"
    ? eq(notifications.clientId, session.clientId ?? "")
    : eq(notifications.userId, session.userId ?? "");
}

export async function listNotifications(db: Executor, session: SessionInfo) {
  return db.select().from(notifications).where(recipientFilter(session)).orderBy(desc(notifications.createdAt)).limit(50);
}

/** Version de la liste (ETag) : un count/max indexé, bien plus léger que les notifications elles-mêmes. */
export async function notificationsVersion(db: Executor, session: SessionInfo) {
  const [row] = await db
    .select({
      n: sql<number>`count(*)::int`,
      last: sql<string>`coalesce(extract(epoch from max(${notifications.createdAt})), 0)`,
      unread: sql<number>`count(*) filter (where ${notifications.readAt} is null)::int`,
    })
    .from(notifications)
    .where(recipientFilter(session));
  return `${session.userId ?? session.clientId ?? session.role}-${row?.n ?? 0}-${row?.last ?? 0}-${row?.unread ?? 0}`;
}

export async function markNotificationsRead(db: Executor, session: SessionInfo, ids?: string[]) {
  const filters = [recipientFilter(session), isNull(notifications.readAt)];
  if (ids?.length) filters.push(inArray(notifications.id, ids));
  await db.update(notifications).set({ readAt: new Date() }).where(and(...filters));
}

export async function savePushSubscription(
  db: Executor,
  session: SessionInfo,
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
) {
  const owner = session.role === "Pro" ? { clientId: session.clientId, userId: null } : { userId: session.userId, clientId: null };
  await db
    .insert(pushSubscriptions)
    .values({ endpoint: sub.endpoint, keys: sub.keys, ...owner })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { keys: sub.keys, ...owner } });
}

export async function deletePushSubscription(db: Executor, endpoint: string) {
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
}
