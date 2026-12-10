import { buildTermosMarkdown, markdownResponse } from "@/lib/publicMarkdown";

export const dynamic = "force-static";

export function GET() {
  return markdownResponse(buildTermosMarkdown(), "/termos");
}
