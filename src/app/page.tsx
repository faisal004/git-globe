import { Globe } from "@/components/globe";
import { sampleYear } from "@/lib/sample";

export const revalidate = 86400;

export default function Home() {
  return <Globe data={sampleYear(new Date().getUTCFullYear())} />;
}
