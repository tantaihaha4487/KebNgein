import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";

export type OnboardingUserFields = {
  pdpaConsentAt: Date | null;
  submittedStudentId: string | null;
  rejectionReason: string | null;
};

/** Fields the onboarding pages need that aren't carried on the JWT session claims. */
export async function getOnboardingUserFields(userId: string): Promise<OnboardingUserFields | null> {
  await dbConnect();
  const user = await UserModel.findById(userId, {
    pdpaConsentAt: 1,
    submittedStudentId: 1,
    rejectionReason: 1,
  }).lean();
  if (!user) return null;
  return {
    pdpaConsentAt: user.pdpaConsentAt ?? null,
    submittedStudentId: user.submittedStudentId ?? null,
    rejectionReason: user.rejectionReason ?? null,
  };
}
