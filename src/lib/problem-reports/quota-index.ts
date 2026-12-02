import {
  ProblemReportModel,
  PROBLEM_REPORT_QUOTA_INDEX,
  PROBLEM_REPORT_QUOTA_KEYS,
} from "@/lib/db/models/problem-report.model";

export async function provisionProblemReportQuotaIndex() {
  await ProblemReportModel.collection.createIndex(PROBLEM_REPORT_QUOTA_KEYS, PROBLEM_REPORT_QUOTA_INDEX);
}

export async function verifyProblemReportQuotaIndex() {
  const indexes = await ProblemReportModel.collection.listIndexes().toArray();
  const index = indexes.find((row) => row.name === PROBLEM_REPORT_QUOTA_INDEX.name);
  const key = index?.key;
  const filter = index?.partialFilterExpression;
  if (!index?.unique || !key || Object.keys(key).join(",") !== "userId,creationQuota.reportCount" ||
      key.userId !== 1 || key["creationQuota.reportCount"] !== 1 ||
      !filter || Object.keys(filter).length !== 1 ||
      JSON.stringify(filter["creationQuota.reportCount"]) !== '{"$exists":true}') {
    throw new Error("Required report quota index is missing or incompatible");
  }
}
