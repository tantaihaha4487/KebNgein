import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { TopNav } from "@/components/nav/top-nav";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status } = session.user;
  if (status !== "active") {
    redirect(
      status === "rejected" ? "/onboarding/rejected" : status === "pending" ? "/onboarding/pending" : "/onboarding"
    );
  }

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <TopNav title="KebNgein" user={session.user} />
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
