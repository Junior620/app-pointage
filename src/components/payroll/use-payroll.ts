"use client";

import { useEffect, useState } from "react";
import type { PayrollRole, Structure } from "@prisma/client";
import type { PayrollAccessMap } from "@/lib/payroll/rights";

export type PayrollMe = {
  enabled: boolean;
  access: PayrollAccessMap;
  employers: { id: string; structure: Structure; legalName: string; matriculePrefix: string }[];
  isAdmin: boolean;
  role: string;
  structures: Structure[];
};

let cached: Promise<PayrollMe | null> | null = null;

/** Profils paie de l'utilisateur (chargés une fois par page). */
export function usePayrollMe(): { me: PayrollMe | null; loading: boolean } {
  const [me, setMe] = useState<PayrollMe | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!cached) {
      cached = fetch("/api/payroll/me", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    }
    let alive = true;
    cached.then((v) => {
      if (!alive) return;
      setMe(v);
      setLoading(false);
      if (!v) cached = null;
    });
    return () => {
      alive = false;
    };
  }, []);
  return { me, loading };
}

/** Recharge les profils paie après un changement d'accès. */
export function resetPayrollMe() {
  cached = null;
}

/** fetch JSON : lève une erreur portant le message de l'API. */
export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    cache: "no-store",
    ...rest,
    ...(json !== undefined && { body: JSON.stringify(json), headers: { "Content-Type": "application/json", ...(rest.headers ?? {}) } }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Erreur ${res.status}`);
  return data as T;
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Erreur inattendue");

export function roleOf(me: PayrollMe | null, structure: string | null | undefined): PayrollRole | undefined {
  return me && structure ? me.access[structure as Structure] : undefined;
}
