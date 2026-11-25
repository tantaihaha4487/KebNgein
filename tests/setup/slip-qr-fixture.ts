import QRCode from "qrcode";

export function makeSlipQrPayload(bankCode: string, referenceId: string): string {
  const field = (tag: string, value: string) => tag + String(value.length).padStart(2, "0") + value;
  const transaction = field("00", "000001") + field("01", bankCode) + field("02", referenceId);
  const checkInput = field("00", transaction) + "5102TH9104";
  let crc = 0xffff;
  for (const byte of Buffer.from(checkInput)) {
    for (let bit = 7; bit >= 0; bit--) {
      const differs = (crc >> 15) ^ ((byte >> bit) & 1);
      crc = ((crc << 1) & 0xffff) ^ (differs ? 0x1021 : 0);
    }
  }
  return checkInput + crc.toString(16).padStart(4, "0").toUpperCase();
}

export function makeSlipQrImage(bankCode: string, referenceId: string): Promise<Buffer> {
  return QRCode.toBuffer(makeSlipQrPayload(bankCode, referenceId), { width: 400, margin: 4 });
}
