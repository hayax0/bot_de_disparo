import { ContentPageView, contentPageMetadata } from "@/components/content/ContentPageView";
import { getContentPage } from "@/lib/content/pages";

const page = getContentPage("/planos");

export const metadata = contentPageMetadata(page);

export default function PlanosPage() {
  return <ContentPageView page={page} />;
}
