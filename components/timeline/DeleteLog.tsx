"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";

export function DeleteLog({ id, label, confirmLabel, cancelLabel }: { id: string; label: string; confirmLabel: string; cancelLabel: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    const res = await fetch(`/api/logs/${id}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok) router.refresh();
  }

  return asking ? (
    <span className="flex flex-wrap gap-2">
      <Button variant="danger" onClick={remove} disabled={busy}>{confirmLabel}</Button>
      <Button variant="secondary" onClick={() => setAsking(false)}>{cancelLabel}</Button>
    </span>
  ) : (
    <Button variant="ghost" onClick={() => setAsking(true)}>{label}</Button>
  );
}
