import { PageSkeleton } from "@/components/ui/page-skeleton";

export default function MemberLoading() {
  return <PageSkeleton cards={3} maxWidth="max-w-3xl" />;
}
