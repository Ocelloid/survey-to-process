import { EditorLoader } from "@/components/editor/EditorLoader";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditorLoader processId={id} />;
}
