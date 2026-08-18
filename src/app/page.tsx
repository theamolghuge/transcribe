import { Studio } from "@/components/studio";
import { protectionRequired } from "@/lib/auth";

// Read at request time so adding APP_PASSWORD after a deploy takes effect immediately.
export const dynamic = "force-dynamic";

export default function Home() {
  return <Studio locked={protectionRequired()} />;
}
