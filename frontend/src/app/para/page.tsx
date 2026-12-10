import { ContentPageView, contentPageMetadata } from "@/components/content/ContentPageView";
import { getContentPage } from "@/lib/content/pages";

const page = getContentPage("/para");

export const metadata = contentPageMetadata(page);

export default function ParaQuemEPage() {
  return <ContentPageView page={page} />;
}
