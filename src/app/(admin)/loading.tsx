import { PageSkeleton } from "@/components/ui/page-skeleton";

export default function AdminLoading() {
  return <PageSkeleton cards={2} maxWidth="max-w-6xl" />;
}
