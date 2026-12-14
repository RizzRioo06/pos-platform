interface StatusPillProps {
  label: string;
  tone?: "success" | "warning" | "info" | "neutral" | "danger";
}

const toneClasses: Record<NonNullable<StatusPillProps["tone"]>, string> = {
  success: "bg-success/20 text-success",
  warning: "bg-warning/20 text-warning",
  info: "bg-primary/20 text-primary",
  neutral: "bg-muted text-muted-foreground",
  danger: "bg-destructive/20 text-destructive",
};

export const StatusPill = ({ label, tone = "neutral" }: StatusPillProps) => {
  return <span className={`ui-status-pill ${toneClasses[tone]}`}>{label}</span>;
};
