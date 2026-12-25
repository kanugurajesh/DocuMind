import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface AlertProps {
  message: string;
  onDismiss: () => void;
}

export function Alert({ message, onDismiss }: AlertProps) {
  return (
    <div
      role="alert"
      className="enter flex items-center gap-3 rounded-lg bg-destructive-tint py-2 pl-4 pr-2 text-destructive"
    >
      <p className="min-w-0 flex-1 break-words font-medium">{message}</p>
      <Button
        variant="ghost"
        size="icon"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="text-destructive hover:bg-destructive/10"
      >
        <X />
      </Button>
    </div>
  );
}
