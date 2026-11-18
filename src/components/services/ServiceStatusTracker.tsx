
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { motion } from "framer-motion";
import { Check, CheckCircle2, Clock, Package, Truck, Wrench, Settings, XCircle, Ban } from "lucide-react";
import { serviceStatusProgress, SERVICE_PROGRESS_STEP_COUNT } from "@/lib/serviceStatus";

export type ServiceStage =
  | "received"
  | "diagnosing"
  | "awaiting-approval"
  | "in-service"
  | "ready"
  | "delivered"
  | "denied"
  | "cancelled";

interface ServiceStatusTrackerProps {
  currentStage: ServiceStage;
  showLabels?: boolean;
}

interface StageInfo {
  id: ServiceStage;
  label: string;
  description: string;
  icon: React.ElementType;
}

const stages: StageInfo[] = [
  { id: "received", label: "Received", description: "Bike received at workshop", icon: Package },
  { id: "diagnosing", label: "Diagnosing", description: "Technicians assessing the issues", icon: Clock },
  { id: "awaiting-approval", label: "Awaiting Approval", description: "Estimate sent for approval", icon: CheckCircle2 },
  { id: "in-service", label: "In Service", description: "Service work in progress", icon: Wrench },
  { id: "ready", label: "Ready", description: "Service completed, ready for pickup", icon: Settings },
  { id: "delivered", label: "Delivered", description: "Bike delivered to customer", icon: Truck },
];

const ServiceStatusTracker = ({ currentStage, showLabels = true }: ServiceStatusTrackerProps) => {
  if (currentStage === "denied") {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center gap-3 text-red-700">
        <XCircle className="w-5 h-5 flex-shrink-0 text-red-600" />
        <div>
          <p className="font-heading font-bold text-sm">Service Request Denied</p>
          <p className="text-xs font-body text-red-600 mt-0.5">
            This service request was reviewed and denied by the workshop admin.
          </p>
        </div>
      </div>
    );
  }
  if (currentStage === "cancelled") {
    return (
      <div className="bg-gray-100 border border-gray-300 rounded-xl p-4 flex items-center gap-3 text-gray-700">
        <Ban className="w-5 h-5 flex-shrink-0 text-gray-500" />
        <div>
          <p className="font-heading font-bold text-sm">Service Request Cancelled</p>
          <p className="text-xs font-body text-gray-500 mt-0.5">This service request was cancelled.</p>
        </div>
      </div>
    );
  }
  // serviceStatusProgress returns null only for denied/cancelled, both already handled above, so this is always
  // a valid 0..(SERVICE_PROGRESS_STEP_COUNT - 1) index here -- never -1, so the width below is never negative.
  const currentStageIndex = serviceStatusProgress(currentStage) ?? 0;

  return (
    <Card className="w-full border-none shadow-none bg-transparent" style={{ backgroundColor: "transparent", color: "#000000" }}>
      <CardHeader className="px-0 pt-0">
        <CardTitle className="text-[#000000] text-base font-heading font-bold">Service Status</CardTitle>
      </CardHeader>
      <CardContent className="px-0 pb-0">
        {/* Desktop View - Horizontal */}
        <div className="hidden md:block">
          <div className="flex items-start justify-between relative">
            {/* Progress Line */}
            <div className="absolute top-6 left-0 right-0 h-1 bg-muted rounded-full">
              <motion.div
                className="h-full bg-primary rounded-full"
                initial={{ width: 0 }}
                animate={{ width: `${(currentStageIndex / (stages.length - 1)) * 100}%` }}
                transition={{ duration: 0.5, ease: "easeInOut" }}
              />
            </div>

            {/* Stages */}
            {stages.map((stage, index) => {
              const isCompleted = index <= currentStageIndex;
              const isCurrent = index === currentStageIndex;
              const Icon = stage.icon;

              return (
                <div key={stage.id} className="relative z-10 flex flex-col items-center">
                  <motion.div
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ delay: index * 0.1 }}
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-all ${isCompleted
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                      } ${isCurrent ? "ring-4 ring-primary/20" : ""}`}
                  >
                    {isCompleted ? (
                      <Check className="w-5 h-5" />
                    ) : (
                      <Icon className="w-5 h-5" />
                    )}
                  </motion.div>
                  {showLabels && (
                    <div className="mt-3 text-center">
                      <p className={`text-sm font-medium ${isCurrent ? "text-primary" : "text-[#000000]"}`}>
                        {stage.label}
                      </p>
                      <p className="text-xs text-[#000000] hidden lg:block">
                        {stage.description}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Mobile View - Vertical */}
        <div className="md:hidden space-y-4">
          {stages.map((stage, index) => {
            const isCompleted = index <= currentStageIndex;
            const isCurrent = index === currentStageIndex;
            const Icon = stage.icon;

            return (
              <motion.div
                key={stage.id}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.1 }}
                className={`flex items-center gap-4 p-3 rounded-lg ${isCurrent ? "bg-primary/10 border border-primary/20" : ""
                  }`}
              >
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${isCompleted
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground"
                    }`}
                >
                  {isCompleted ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Icon className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <p className={`font-medium ${isCurrent ? "text-primary" : "text-[#000000]"}`}>
                    {stage.label}
                  </p>
                  <p className="text-xs text-[#000000]">{stage.description}</p>
                </div>
              </motion.div>
            );
          })}
        </div>


      </CardContent>
    </Card>
  );
};

export default ServiceStatusTracker;

