import { ContentPageView, contentPageMetadata } from "@/components/content/ContentPageView";
import { getContentPage } from "@/lib/content/pages";

const page = getContentPage("/prospeccao-whatsapp");

export const metadata = contentPageMetadata(page);

export default function GuiaProspeccaoPage() {
  return <ContentPageView page={page} />;
}
