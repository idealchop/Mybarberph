import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HomeSample } from "@/features/home/home-sample";

export const metadata: Metadata = { title: "Home sample" };

/** Local picture of a busy owner home. Not a shop, and not available in production. */
export default function HomePreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <HomeSample />;
}
