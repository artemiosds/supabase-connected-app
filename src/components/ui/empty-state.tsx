import * as React from "react";
import { type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export interface EmptyStateProps extends React.HTMLAttributes<HTMLDivElement> {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: {
    label: string;
    onClick?: () => void;
    href?: string;
    icon?: LucideIcon;
  };
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  ...props
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-card/50 px-6 py-10 text-center transition-colors",
        className,
      )}
      {...props}
    >
      <div className="flex size-12 items-center justify-center rounded-2xl border border-primary/15 bg-primary/5 text-primary shadow-xs">
        <Icon className="size-6 text-primary" aria-hidden="true" />
      </div>
      <h3 className="mt-4 text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action && (
        <div className="mt-5">
          {action.href ? (
            <Button size="sm" variant="outline" asChild className="rounded-lg shadow-2xs">
              <a href={action.href}>
                {action.icon && <action.icon className="mr-1.5 size-3.5" aria-hidden="true" />}
                {action.label}
              </a>
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={action.onClick}
              className="rounded-lg shadow-2xs"
            >
              {action.icon && <action.icon className="mr-1.5 size-3.5" aria-hidden="true" />}
              {action.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
