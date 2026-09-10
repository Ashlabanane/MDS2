
"use client";

import type { UserRole, Client } from "@/lib/types";
import { createContext, useState, ReactNode, Dispatch, SetStateAction, useEffect } from "react";

type AuthContextType = {
  userRole: UserRole;
  setUserRole: Dispatch<SetStateAction<UserRole>>;
  isAuthenticated: boolean;
  setIsAuthenticated: Dispatch<SetStateAction<boolean>>;
  client: Client | null;
  setClient: Dispatch<SetStateAction<Client | null>>;
};

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [userRole, setUserRole] = useState<UserRole>('Magasin');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [client, setClient] = useState<Client | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        const storedAuth = localStorage.getItem('auth');
        if (storedAuth) {
          const { userRole, isAuthenticated, client } = JSON.parse(storedAuth);
          setUserRole(userRole);
          setIsAuthenticated(isAuthenticated);
          setClient(client);
        }
      }
    } catch (error) {
      console.error("Failed to parse auth from localStorage", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && typeof window !== 'undefined') {
      try {
        const authState = JSON.stringify({ userRole, isAuthenticated, client });
        localStorage.setItem('auth', authState);
      } catch (error) {
        console.error("Failed to save auth to localStorage", error);
      }
    }
  }, [userRole, isAuthenticated, client, isLoading]);

  if (isLoading) {
    return null; // or a loading spinner
  }

  return (
    <AuthContext.Provider value={{ userRole, setUserRole, isAuthenticated, setIsAuthenticated, client, setClient }}>
      {children}
    </AuthContext.Provider>
  );
}

    