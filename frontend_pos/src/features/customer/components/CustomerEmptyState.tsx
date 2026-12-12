import type { LucideIcon } from "lucide-react";
import { ShoppingBag } from "lucide-react";
import type { ReactNode } from "react";

interface CustomerEmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}

export function CustomerEmptyState({
  icon: Icon = ShoppingBag,
  title,
  description,
  action,
}: CustomerEmptyStateProps) {
  return (
    <div className="flex min-h-[320px] flex-col items-center justify-center px-6 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="h-8 w-8" />
      </div>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
