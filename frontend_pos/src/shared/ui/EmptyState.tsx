interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export const EmptyState = ({ title, description, action }: EmptyStateProps) => {
  return (
    <Card as="div">
      <CardBody className="flex flex-col items-center justify-center gap-2 text-center">
        <h4 className="font-medium">{title}</h4>
        {description && <p className="text-sm text-muted-foreground max-w-sm">{description}</p>}
        {action}
      </CardBody>
    </Card>
  );
};
import { Card, CardBody } from "./Card";
