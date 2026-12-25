import { ReviewLoader } from "@/components/review/ReviewLoader";

export const metadata = { title: "Diagram review · Survey to Process" };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ReviewLoader token={token} />;
}
