import type { Metadata } from "next";
import { Suspense } from "react";
import { QueueBoard } from "@/features/queue";

export const metadata: Metadata = { title: "Seats" };

export default function QueuePage() {
  return (
    <Suspense fallback={null}>
      <QueueBoard />
    </Suspense>
  );
}
