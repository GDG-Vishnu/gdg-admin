import QRCode from "qrcode";
import {
  CERTIFICATE_BASE_URL,
  isValidCertificateId,
} from "@/lib/certificates/constants";

export function buildVerificationUrl(certificateId: string): string {
  const cleanId = certificateId.trim().toUpperCase();
  if (!isValidCertificateId(cleanId)) {
    throw new Error(`Invalid certificateId for verification URL: ${certificateId}`);
  }
  return `${CERTIFICATE_BASE_URL}/${cleanId}`;
}

export interface GeneratedQrCode {
  certificateId: string;
  verificationUrl: string;
  pngBuffer: Buffer;
  dataUrl: string;
  base64Png: string;
}

/**
 * Generates a high-contrast, printable QR code pointing strictly to
 * https://www.gdgvitb.in/certificates/{certificateId}
 */
export async function generateCertificateQrCode(
  certificateId: string,
): Promise<GeneratedQrCode> {
  const cleanId = certificateId.trim().toUpperCase();
  const verificationUrl = buildVerificationUrl(cleanId);

  const options: QRCode.QRCodeToBufferOptions = {
    type: "png",
    errorCorrectionLevel: "H",
    margin: 4,
    width: 512,
    color: {
      dark: "#000000FF",
      light: "#FFFFFFFF",
    },
  };

  const pngBuffer = await QRCode.toBuffer(verificationUrl, options);
  const base64Png = pngBuffer.toString("base64");
  const dataUrl = `data:image/png;base64,${base64Png}`;

  return {
    certificateId: cleanId,
    verificationUrl,
    pngBuffer,
    dataUrl,
    base64Png,
  };
}
