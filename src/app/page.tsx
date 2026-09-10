
"use client";

import { useState, useEffect } from "react";
import { collection, onSnapshot, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Client } from "@/lib/types";
import Dashboard from "@/components/dashboard/Dashboard";
import Login from "@/components/auth/Login";
import { Loader2 } from "lucide-react";

export default function Home() {
  const [clients, setClients] = useState<Client[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const clientQuery = query(collection(db, "clients"));
    const unsubscribe = onSnapshot(clientQuery, (snapshot) => {
        const fetchedClients: Client[] = [];
        snapshot.forEach(doc => fetchedClients.push({ id: doc.id, ...doc.data() } as Client));
        setClients(fetchedClients);
        setIsLoading(false);
    }, (error) => {
        console.error("Error fetching clients:", error);
        setIsLoading(false);
    });

    return () => unsubscribe();
  }, []);

  if (isLoading) {
    return (
        <div className="flex items-center justify-center min-h-screen bg-background">
            <Loader2 className="h-16 w-16 animate-spin text-primary" />
        </div>
    );
  }

  return (
    <Login clients={clients}>
      <Dashboard clientsFromLogin={clients} />
    </Login>
  );
}
