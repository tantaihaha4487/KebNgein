/**
 * Builds a synthetic copy of the UBU REG roster export (RTF named .doc, Thai as
 * raw code page 874 bytes) for tests. Never commit a real REG download: it
 * holds real students' names and IDs.
 */
export type RegFixtureStudent = { studentId: string; fullName: string; statusCode?: string };

function cp874(text: string): number[] {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code < 0x80) bytes.push(code);
    else if (code >= 0x0e01 && code <= 0x0e5b) bytes.push(code - 0x0e01 + 0xa1);
    else throw new Error(`cp874 fixture cannot encode ${char}`);
  }
  return bytes;
}

const CELL = "\\hich\\af19\\dbch\\af15\\loch\\f19 ";
const row = (cells: string[]) =>
  `\\trowd \\trgaph108\\trleft142 ${cells.map((_, i) => `\\cellx${(i + 1) * 2000}`).join("")}\\pard \\intbl {\\fs22\\lang1033 ${cells
    .map((cell) => `${CELL}${cell}\\cell `)
    .join("")}}\\pard \\intbl {\\fs22 \\row }`;

export function buildRegRosterRtf(
  students: RegFixtureStudent[],
  options: { program?: string; entryYear?: string; header?: string[] } = {}
): Uint8Array {
  const program = options.program ?? "1145168  :  วิทยาการข้อมูลและนวัตกรรมซอฟต์แวร์";
  const entryYear = options.entryYear ?? "2569";
  const header = options.header ?? ["เลขที่ใบคำร้อง", "รหัสประจำตัว", "ชื่อ", "สถานภาพ"];
  const rtf = [
    "{\\rtf1\\ansi\\ansicpg874\\uc1 \\deff0\\deflang1054",
    "{\\fonttbl{\\f0\\froman\\fcharset0 Times New Roman;}{\\f19\\fswiss\\fcharset222 CordiaUPC;}}",
    "{\\stylesheet{\\fs28 \\snext0 Normal;}{\\s1 heading 1;}}",
    "{\\info{\\title รายชื่อนักศึกษา}{\\author fixture}}",
    "{\\header \\pard\\plain ",
    "{\\*\\shpinst\\shpleft0{\\sp{\\sn shapeType}{\\sv 75}}}",
    row([`สาขาวิชา   ${program}`, `ปีการศึกษาที่เข้า   ${entryYear}`]),
    row(["คณะ   คณะวิทยาศาสตร์", "ระดับการศึกษา   ปริญญาตรี ภาคปกติ"]),
    row(header),
    "\\pard\\plain {\\par }}",
    ...students.map((student, index) =>
      row([String(index + 1), student.studentId, student.fullName, student.statusCode ?? "10"])
    ),
    "\\pard\\plain {\\lang1033 \\par }",
    row(["หมายเหตุ", "สถานภาพ"]),
    row(["", "10 : กำลังศึกษา, 11 : รักษาสภาพนักศึกษา, 12 : ลาพักการศึกษา, 60 : ลาออก, 70 : ไม่มารายงานตัว"]),
    "\\pard\\plain {\\par \\par }}",
  ].join("\r\n");
  return Uint8Array.from(cp874(rtf));
}
