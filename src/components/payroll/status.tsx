import type { PayrollPeriodStatus } from "@prisma/client";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { PERIOD_STATUS_LABELS, currentStep } from "@/lib/payroll/labels";

export const PERIOD_STATUS_TONE: Record<PayrollPeriodStatus, BadgeTone> = {
  PREPARATION: "neutral",
  CONTROLE_RH: "info",
  VERIFICATION_DAF: "warning",
  VALIDATION_DG: "violet",
  VALIDEE: "success",
  CLOTUREE: "brand",
};

export function PeriodStatusBadge({ status }: { status: PayrollPeriodStatus }) {
  const step = currentStep(status);
  return (
    <Badge tone={PERIOD_STATUS_TONE[step]} dot>
      {PERIOD_STATUS_LABELS[step]}
    </Badge>
  );
}
