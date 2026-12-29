import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { ContextGraphFrame } from "@/components/context-graph/context-graph-frame";

export const metadata: Metadata = {
  title: "Knowledge Graph | WealthWise",
  description: "Explore a user-scoped graph of your financial data.",
};

export default function ContextGraphPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[calc(100vh-12rem)] min-h-[480px] w-full" />}>
      <ContextGraphFrame />
    </Suspense>
  );
}
