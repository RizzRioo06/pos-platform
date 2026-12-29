import { Card, CardBody } from "./Card";

interface EmptyStateProps {
  role?: "status" | "alert";
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export const EmptyState = ({ title, description, action, role = "status" }: EmptyStateProps) => {
  return (
    <Card as="div" role={role}>
      <CardBody className="flex flex-col items-center justify-center gap-2 py-8 text-center">
        <h4 className="font-medium">{title}</h4>
        {description && <p className="text-sm text-muted-foreground max-w-sm">{description}</p>}
        {action}
      </CardBody>
    </Card>
  );
};
