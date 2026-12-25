import { Shell } from "@/components/Shell";
import { SurveyDetail } from "@/components/SurveyDetail";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Shell>
      <SurveyDetail surveyId={id} />
    </Shell>
  );
}
