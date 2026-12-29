import type { Metadata } from "next";
import { RiverPartnerScreen } from "@/features/settings/river-partner-screen";

export const metadata: Metadata = { title: "River Partner" };

export default function RiverPartnerPage() {
  return <RiverPartnerScreen />;
}
