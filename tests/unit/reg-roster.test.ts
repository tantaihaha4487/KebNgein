import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseRegRoster, REG_ROSTER_MAX_BYTES } from "@/lib/validation/reg-roster";
import { buildRegRosterRtf } from "../helpers/reg-roster-fixture";

const A = { studentId: "69114540017", fullName: "นายทดสอบ หนึ่ง" };
const B = { studentId: "69114540020", fullName: "นางสาวทดสอบ สอง" };

describe("REG roster (.doc) parsing", () => {
  test("reads students, status labels, program and entry year from the export", () => {
    const result = parseRegRoster(
      buildRegRosterRtf([A, { ...B, statusCode: "60" }, { studentId: "69114540035", fullName: "นายทดสอบ สาม", statusCode: "12" }])
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.program, "1145168 : วิทยาการข้อมูลและนวัตกรรมซอฟต์แวร์");
    assert.equal(result.entryYear, "2569");
    assert.deepEqual(result.rows, [
      { row: 1, ...A, statusCode: "10", statusLabel: "กำลังศึกษา", enrolled: true },
      { row: 2, ...B, statusCode: "60", statusLabel: "ลาออก", enrolled: false },
      { row: 3, studentId: "69114540035", fullName: "นายทดสอบ สาม", statusCode: "12", statusLabel: "ลาพักการศึกษา", enrolled: true },
    ]);
  });

  test("a status code missing from the legend is kept without a label and not enrolled", () => {
    const result = parseRegRoster(buildRegRosterRtf([{ ...A, statusCode: "99" }]));
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.rows[0], { row: 1, ...A, statusCode: "99", statusLabel: null, enrolled: false });
  });

  test("Thai written as \\'xx hex escapes or \\u unicode decodes the same", () => {
    const base = new TextDecoder("latin1").decode(buildRegRosterRtf([{ studentId: A.studentId, fullName: "NAMEHERE" }]));
    const asHex = base.replace("NAMEHERE", "\\'b9\\'d2\\'c2 \\u3585\\'3f");
    const result = parseRegRoster(Uint8Array.from(asHex, (char) => char.charCodeAt(0)));
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.rows[0].fullName, "นาย ก");
  });

  test("rejects a file that is not RTF, such as a binary Word document", () => {
    const result = parseRegRoster(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.errors[0].row, 0);
  });

  test("rejects RTF without the roster table", () => {
    const result = parseRegRoster(buildRegRosterRtf([A], { header: ["ลำดับ", "รหัส", "ชื่อ", "สถานภาพ"] }));
    assert.equal(result.ok, false);
  });

  test("rejects an oversized file before parsing", () => {
    const result = parseRegRoster(new Uint8Array(REG_ROSTER_MAX_BYTES + 1));
    assert.equal(result.ok, false);
  });

  test("rejects the whole file on an invalid or duplicate student ID, reporting every bad row", () => {
    const result = parseRegRoster(buildRegRosterRtf([A, { studentId: "6911454", fullName: "นายสั้น ไป" }, B, { ...A, fullName: "นายซ้ำ ซ้อน" }]));
    assert.equal(result.ok, false);
    if (!result.ok) assert.deepEqual(result.errors.map((error) => error.row), [2, 4]);
  });

  test("rejects a roster with no students", () => {
    const result = parseRegRoster(buildRegRosterRtf([]));
    assert.equal(result.ok, false);
  });
});
