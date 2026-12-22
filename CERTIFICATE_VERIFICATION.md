# Certificate Verification Architecture (`gdgvitb.in`)

## Verification URLs

- Manual entry page: `https://www.gdgvitb.in/certificates`
- Direct QR verification page: `https://www.gdgvitb.in/certificates/{certificateId}`
- Backend verification API: `GET https://gdg-admin-theta.vercel.app/api/certificates/verify/{certificateId}`

## Public Verification Data Contract

Request:
`GET /api/certificates/verify/A7F29C4D81E63B05`

Response (`200 OK` when found):
```json
{
  "valid": true,
  "status": "ACTIVE",
  "verificationUrl": "https://www.gdgvitb.in/certificates/A7F29C4D81E63B05",
  "certificate": {
    "certificateId": "A7F29C4D81E63B05",
    "recipientName": "Adiseshu Hanumanthu",
    "eventName": "Prompt Engineering 2.0",
    "eventId": "ISRArG8SKfe5TLvuTIJB",
    "eventDate": "29 September 2026",
    "position": "Winner",
    "category": "GOLD",
    "certificateType": "APPRECIATION",
    "issuedBy": "GDG on Campus VITB",
    "verificationStatus": "ACTIVE",
    "issuedAt": "2026-09-30T10:15:00.000Z",
    "revokedAt": null,
    "approvedPreviewReference": "https://res.cloudinary.com/.../image/upload/...png"
  }
}
```

Other status responses:
- `400` (`status: "INVALID_FORMAT"`): ID is not 16 uppercase hex characters.
- `404` (`status: "NOT_FOUND"`): No matching record in `publicCertificates`.
- `200` (`valid: false`, `status: "REVOKED"`): Certificate was revoked (`approvedPreviewReference` is `null`).
- `429` (`status: "RATE_LIMITED"`): Rate limit exceeded.

## Main Website Integration (`gdgvitb.in`)

Because `gdgvitb.in` lives in a separate repository, implement `/certificates` and `/certificates/[certificateId]` there:
1. Keep `/certificates` hidden from the public navbar.
2. Call `GET ${ADMIN_API_BASE}/api/certificates/verify/${certificateId}` (or read directly from shared Firestore `publicCertificates/{certificateId}` doc get).
3. Render: Verified / Revoked / Invalid badge, `recipientName`, `eventName`, `eventDate`, `position`, `category` (GOLD/SILVER/BRONZE), `certificateId`, `issuedAt`, `issuedBy`, Copy Verification Link button, and `approvedPreviewReference` preview image when active.
