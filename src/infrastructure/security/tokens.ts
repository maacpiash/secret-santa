// Random tokens for links (share links, invites) and hashing them for storage.
// Only hashes go in the database; the raw token only ever lives in the URL.

const base64url = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '')

/** 32 random bytes → 43 URL-safe characters. */
export const randomToken = (byteLength = 32) => base64url(crypto.getRandomValues(new Uint8Array(byteLength)))

export async function sha256Hex(value: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
