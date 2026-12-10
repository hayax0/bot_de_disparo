import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContentPageView, contentPageMetadata } from "@/components/content/ContentPageView";
import { CONTENT_PAGES, NICHES } from "@/lib/content/pages";

export const dynamicParams = false;

export function generateStaticParams() {
  return NICHES.map((niche) => ({ nicho: niche.slug }));
}

function findPage(nicho: string) {
  return CONTENT_PAGES.find((page) => page.path === `/para/${nicho}`);
}

export async function generateMetadata({ params }: { params: Promise<{ nicho: string }> }): Promise<Metadata> {
  const { nicho } = await params;
  const page = findPage(nicho);
  return page ? contentPageMetadata(page) : {};
}

export default async function NichoPage({ params }: { params: Promise<{ nicho: string }> }) {
  const { nicho } = await params;
  const page = findPage(nicho);
  if (!page) notFound();
  return <ContentPageView page={page} />;
}
