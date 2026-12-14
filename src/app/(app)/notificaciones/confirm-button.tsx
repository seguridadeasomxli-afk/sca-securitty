"use client";
import { useState, useTransition } from "react";
import { UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmArrivalAction } from "./actions";

export function ConfirmArrivalButton({ recordId }: { recordId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <Button
        size="sm"
        variant="success"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await confirmArrivalAction(recordId);
            if (r.error) setError(r.error);
          })
        }
      >
        <UserCheck /> Confirmar que la recibo
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
