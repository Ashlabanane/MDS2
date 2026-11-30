"use client";

import { useRouter } from "next/navigation";
import useSWR from "swr";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { Bell, CheckCheck } from "lucide-react";
import { api, fetcher } from "@/lib/api";
import type { AppNotification } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

export default function NotificationBell() {
  const router = useRouter();
  const { data, mutate } = useSWR<AppNotification[]>("/api/notifications", fetcher, { refreshInterval: 30_000 });
  const items = data ?? [];
  const unread = items.filter((n) => !n.readAt).length;

  const markRead = async (ids?: string[]) => {
    await api.post("/api/notifications", { ids }).catch(() => undefined);
    void mutate();
  };

  const open = (n: AppNotification) => {
    if (!n.readAt) void markRead([n.id]);
    if (n.link) router.push(n.link);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon" className="relative" aria-label={`Notifications${unread ? ` (${unread} non lues)` : ""}`}>
          <Bell className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-bold text-destructive-foreground">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="font-semibold">Notifications</span>
          {unread > 0 && (
            <Button variant="ghost" size="sm" onClick={() => void markRead()}>
              <CheckCheck className="mr-1 h-4 w-4" /> Tout lire
            </Button>
          )}
        </div>
        <ScrollArea className="max-h-96">
          {items.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">Aucune notification.</p>
          ) : (
            <ul>
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => open(n)}
                    className={cn("w-full border-b px-3 py-2 text-left text-sm hover:bg-muted", !n.readAt && "bg-primary/5")}
                  >
                    <span className="flex items-center gap-2 font-medium">
                      {!n.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Non lue" />}
                      {n.title}
                    </span>
                    <span className="block text-muted-foreground">{n.body}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(n.createdAt), { addSuffix: true, locale: fr })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
